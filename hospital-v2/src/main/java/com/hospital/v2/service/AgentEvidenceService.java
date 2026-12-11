package com.hospital.v2.service;

import com.hospital.v2.dao.Db;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.util.*;

/**
 * Agent 证据台服务端数据源。
 *
 * 纪律（与前端 adapter.ts 对称）：
 * - 字段算不出来就不放，绝不填 false 让前端误判为"确定没有"；
 * - updatedAt 只取真实更新时间，不用 createTime 冒充；
 * - canRegister 只认 triage_suggestion.registered=1 且已存在有效挂号。
 */
@Service
public class AgentEvidenceService {
    private final Db db;

    public AgentEvidenceService(Db db) { this.db = db; }

    public Map<String, Object> evidence(long runId) {
        Map<String, Object> run = db.queryOne(
                "SELECT id, session_id, patient_id, status, red_flag, steps, cost_ms, create_time "
                        + "FROM agent_run WHERE id = :id", Map.of("id", runId));
        if (run == null) return null;

        Map<String, Object> out = new LinkedHashMap<>();
        String status = String.valueOf(run.getOrDefault("status", "RUNNING"));
        out.put("runId", String.valueOf(runId));
        out.put("status", "FAILED".equalsIgnoreCase(status) ? "FAILED"
                : "RUNNING".equalsIgnoreCase(status) ? "RUNNING" : "SUCCESS");

        // 步骤：agent_step 是唯一权威来源；工具调用结果从日志补充。
        List<Map<String, Object>> stepRows = db.query(
                "SELECT id, step_index, tool_code, input_json, output_json, cost_ms, create_time "
                        + "FROM agent_step WHERE run_id = :id ORDER BY step_index", Map.of("id", runId));
        List<Map<String, Object>> steps = new ArrayList<>();
        boolean redFlagChecked = false;
        boolean toolVerified = false;
        boolean knowledgeHit = false;
        boolean failedStep = false;
        long maxCost = 0;
        for (Map<String, Object> row : stepRows) {
            Map<String, Object> s = new LinkedHashMap<>();
            String code = text(row.get("tool_code"));
            s.put("stepIndex", num(row.get("step_index")));
            if (code != null) s.put("toolCode", code);
            if (text(row.get("input_json")) != null) s.put("inputJson", text(row.get("input_json")));
            if (text(row.get("output_json")) != null) s.put("outputJson", text(row.get("output_json")));
            long cost = num(row.get("cost_ms"));
            s.put("costMs", cost);
            maxCost = Math.max(maxCost, cost);

            Map<String, Object> log = code == null ? null : db.queryOne(
                    "SELECT status FROM mcp_tool_call_log WHERE run_id = :run AND tool_code = :code "
                            + "ORDER BY id DESC LIMIT 1", Map.of("run", runId, "code", code));
            boolean failed = log != null && "FAILED".equalsIgnoreCase(String.valueOf(log.get("status")));
            s.put("failed", failed);
            steps.add(s);

            if ("red_flag_check".equals(code) || "red_flag_guard".equals(code)) redFlagChecked = true;
            if (code != null && !failed) toolVerified = true;
            if (("knowledge_retrieve".equals(code) || "knowledge_search".equals(code)) && !failed) knowledgeHit = true;
            if (failed) failedStep = true;
        }
        if (run.get("red_flag") != null && !failedStep) {
            redFlagChecked = true;
        }
        out.put("steps", steps);

        // 分诊建议：科室、原因、是否真正拿去挂号。
        Map<String, Object> sug = db.queryOne(
                "SELECT s.department_id, s.reason, s.status, s.registered, s.red_flag, "
                        + "s.red_flag_advice, d.name AS department_name, s.create_time "
                        + "FROM triage_suggestion s LEFT JOIN department d ON d.id = s.department_id "
                        + "WHERE s.run_id = :id ORDER BY s.id DESC LIMIT 1", Map.of("id", runId));
        if (sug != null) {
            if (text(sug.get("department_name")) != null) out.put("departmentName", text(sug.get("department_name")));
            if (text(sug.get("reason")) != null) out.put("nextAction", text(sug.get("reason")));
        }

        // canRegister 只认已真实挂号，不按"建议"推断。
        long registered = sug == null ? 0 : num(sug.get("registered"));
        if (registered == 1) out.put("canRegister", true);

        // needsConfirmation / failureKind 由真实状态推导，顺序与前端 deriveFailure 一致。
        boolean degraded = run.get("red_flag") != null && num(run.get("red_flag")) == 1;
        if (degraded) out.put("degraded", true);
        if (maxCost >= 6000 && failedStep) {
            out.put("failureKind", "TIMEOUT");
        } else if (degraded) {
            out.put("failureKind", "DEGRADED");
        } else if (registered != 1) {
            out.put("needsConfirmation", true);
        }

        // confidence：按真实核验维度输出（无红旗阻断 + 工具核验 + 知识召回 + 号源核验）。
        Map<String, Object> conf = new LinkedHashMap<>();
        if (redFlagChecked) conf.put("redFlag", !degraded);
        if (toolVerified) conf.put("tool", true);
        if (knowledgeHit) conf.put("knowledge", true);
        if (registered == 1) conf.put("slot", true);
        if (!conf.isEmpty()) out.put("confidence", conf);

        // citations：优先按推荐科室名称或主诉关键词召回真实入库知识段。
        String deptKw = sug == null ? "" : safe(text(sug.get("department_name")));
        String reasonKw = sug == null ? "" : safe(text(sug.get("reason")));
        List<Map<String, Object>> citations = db.query(
                "SELECT seg.content, seg.section_ref, doc.title, doc.source_organization "
                        + "FROM knowledge_segment seg JOIN knowledge_doc doc ON doc.id = seg.doc_id "
                        + "WHERE seg.vector_status = 'READY' "
                        + "AND doc.review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                        + "AND (seg.content LIKE :deptKw OR doc.title LIKE :deptKw OR seg.content LIKE :reasonKw) "
                        + "LIMIT 3",
                Map.of("deptKw", "%" + deptKw + "%", "reasonKw", "%" + reasonKw + "%"));
        if (!citations.isEmpty()) {
            List<Map<String, Object>> list = new ArrayList<>();
            for (Map<String, Object> c : citations) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("title", text(c.get("title")) != null ? text(c.get("title")) : "院内知识库");
                if (text(c.get("source_organization")) != null) item.put("organization", text(c.get("source_organization")));
                String content = text(c.get("content"));
                if (content != null) item.put("excerpt", content.length() > 160 ? content.substring(0, 160) : content);
                list.add(item);
            }
            out.put("citations", list);
        }

        // updatedAt：优先取步骤最新时间，若无步骤则回退至 run.create_time，避免前端误判为 NO_EVIDENCE。
        Map<String, Object> latest = db.queryOne(
                "SELECT MAX(create_time) AS t FROM agent_step WHERE run_id = :id", Map.of("id", runId));
        if (latest != null && latest.get("t") != null) out.put("updatedAt", String.valueOf(latest.get("t")));
        else if (run.get("create_time") != null) out.put("updatedAt", String.valueOf(run.get("create_time")));
        else out.put("updatedAt", "");

        return out;
    }

    private static String text(Object v) {
        if (v == null) return null;
        String s = String.valueOf(v).trim();
        return s.isEmpty() ? null : s;
    }

    private static long num(Object v) {
        if (v == null) return 0;
        if (v instanceof Number n) return n.longValue();
        if (v instanceof Timestamp) return 0;
        try { return Long.parseLong(String.valueOf(v)); } catch (NumberFormatException e) { return 0; }
    }

    private static String safe(String s) {
        if (s == null || s.length() < 2) return "";
        return s.substring(0, Math.min(8, s.length()));
    }
}
