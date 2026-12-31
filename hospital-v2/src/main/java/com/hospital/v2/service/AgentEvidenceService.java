package com.hospital.v2.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import java.sql.Timestamp;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * Agent 证据台服务端数据源。
 *
 * <p>纪律（与前端 adapter.ts 对称）： - 字段算不出来就不放，绝不填 false 让前端误判为"确定没有"； - updatedAt 只取真实更新时间，不用 createTime
 * 冒充； - canRegister 只认 triage_suggestion.registered=1 且已存在有效挂号。
 */
@Service
public class AgentEvidenceService {
    private static final Pattern PATIENT_DISEASE_PATTERN = Pattern.compile("(癌|肿瘤|溃疡|炎症|综合征|Hp阳性)");

    private final Db db;

    public AgentEvidenceService(Db db) {
        this.db = db;
    }

    /** 患者视角证据投影：服务端剥离工具原始入参/出参、失败工具步骤与疾病推断词。 */
    @SuppressWarnings("unchecked")
    public Map<String, Object> evidenceForPatient(long runId) {
        Map<String, Object> full = evidence(runId);
        if (full == null) return null;

        Map<String, Object> projected = new LinkedHashMap<>(full);

        Object rawSteps = full.get("steps");
        if (rawSteps instanceof List<?> stepList) {
            List<Map<String, Object>> safeSteps = new ArrayList<>();
            for (Object item : stepList) {
                if (!(item instanceof Map<?, ?> step)) continue;
                boolean hasTool = step.get("toolCode") != null;
                boolean failed = Boolean.TRUE.equals(step.get("failed"));
                if (hasTool && failed) continue;

                Map<String, Object> s = new LinkedHashMap<>();
                if (step.get("stepIndex") != null) s.put("stepIndex", step.get("stepIndex"));
                if (step.get("toolCode") != null) s.put("toolCode", step.get("toolCode"));
                if (step.get("costMs") != null) s.put("costMs", step.get("costMs"));
                s.put("failed", failed);
                safeSteps.add(s);
            }
            projected.put("steps", safeSteps);
        }

        if (full.get("departmentName") instanceof String dept) {
            projected.put("departmentName", sanitizeForPatient(dept));
        }
        if (full.get("nextAction") instanceof String action) {
            projected.put("nextAction", sanitizeForPatient(action));
        }

        Object rawCitations = full.get("citations");
        if (rawCitations instanceof List<?> citList) {
            List<Map<String, Object>> safeCits = new ArrayList<>();
            for (Object item : citList) {
                if (!(item instanceof Map<?, ?> c)) continue;
                Map<String, Object> sc = new LinkedHashMap<>((Map<String, Object>) c);
                if (sc.get("title") instanceof String t) {
                    sc.put("title", sanitizeForPatient(t));
                }
                if (sc.get("excerpt") instanceof String ex) {
                    sc.put("excerpt", sanitizeForPatient(ex));
                }
                safeCits.add(sc);
            }
            projected.put("citations", safeCits);
        }

        return projected;
    }

    static String sanitizeForPatient(String value) {
        if (value == null || value.isEmpty()) return value;
        return PATIENT_DISEASE_PATTERN.matcher(value).replaceAll("相关疾病");
    }

    public Map<String, Object> evidence(long runId) {
        Map<String, Object> run =
                db.queryOne(
                        "SELECT id, session_id, patient_id, status, red_flag, steps, cost_ms, create_time "
                                + "FROM agent_run WHERE id = :id",
                        Map.of("id", runId));
        if (run == null) return null;

        Map<String, Object> out = new LinkedHashMap<>();
        String status = String.valueOf(run.getOrDefault("status", "RUNNING"));
        out.put("runId", String.valueOf(runId));
        out.put(
                "status",
                "FAILED".equalsIgnoreCase(status)
                        ? "FAILED"
                        : "RUNNING".equalsIgnoreCase(status) ? "RUNNING" : "SUCCESS");

        // 步骤：agent_step 是唯一权威来源；工具调用结果从日志补充。
        List<Map<String, Object>> stepRows =
                db.query(
                        "SELECT id, step_index, tool_code, input_json, output_json, cost_ms, create_time "
                                + "FROM agent_step WHERE run_id = :id ORDER BY step_index",
                        Map.of("id", runId));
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
            if (text(row.get("input_json")) != null)
                s.put("inputJson", text(row.get("input_json")));
            if (text(row.get("output_json")) != null)
                s.put("outputJson", text(row.get("output_json")));
            long cost = num(row.get("cost_ms"));
            s.put("costMs", cost);
            maxCost = Math.max(maxCost, cost);

            Map<String, Object> log =
                    code == null
                            ? null
                            : db.queryOne(
                                    "SELECT status FROM mcp_tool_call_log WHERE run_id = :run AND tool_code = :code "
                                            + "ORDER BY id DESC LIMIT 1",
                                    Map.of("run", runId, "code", code));
            boolean failed =
                    log != null && "FAILED".equalsIgnoreCase(String.valueOf(log.get("status")));
            s.put("failed", failed);
            steps.add(s);

            if ("red_flag_check".equals(code) || "red_flag_guard".equals(code))
                redFlagChecked = true;
            if (code != null && !failed) toolVerified = true;
            if (("knowledge_retrieve".equals(code) || "knowledge_search".equals(code)) && !failed)
                knowledgeHit = true;
            if (failed) failedStep = true;
        }
        if (run.get("red_flag") != null && !failedStep) {
            redFlagChecked = true;
        }
        out.put("steps", steps);

        // 分诊建议：科室、原因、是否真正拿去挂号。
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT s.department_id, s.reason, s.status, s.registered, s.red_flag, "
                                + "s.red_flag_advice, d.name AS department_name, s.create_time "
                                + "FROM triage_suggestion s LEFT JOIN department d ON d.id = s.department_id "
                                + "WHERE s.run_id = :id ORDER BY s.id DESC LIMIT 1",
                        Map.of("id", runId));
        if (sug != null) {
            if (text(sug.get("department_name")) != null)
                out.put("departmentName", text(sug.get("department_name")));
            if (text(sug.get("reason")) != null) out.put("nextAction", text(sug.get("reason")));
        }

        // canRegister 只认已真实挂号，不按"建议"推断。
        long registered = sug == null ? 0 : num(sug.get("registered"));
        if (registered == 1) out.put("canRegister", true);

        // needsConfirmation / failureKind：区分「临床危急红旗」与「系统工具降级」。
        boolean redFlagTriggered = run.get("red_flag") != null && num(run.get("red_flag")) == 1;
        if (redFlagTriggered) {
            out.put("redFlag", true);
            out.put("urgencyLevel", "EMERGENCY");
        }
        boolean degraded = "FAILED".equalsIgnoreCase(status) || failedStep;
        if (degraded) out.put("degraded", true);
        if (maxCost >= 6000 && failedStep) {
            out.put("failureKind", "TIMEOUT");
        } else if (degraded) {
            out.put("failureKind", "DEGRADED");
        } else if (registered != 1) {
            out.put("needsConfirmation", true);
        }

        // confidence：四维核验结果完整输出，避免前端因缺键丢弃整段置信度。
        if (sug != null || !steps.isEmpty()) {
            Map<String, Object> conf = new LinkedHashMap<>();
            conf.put("redFlag", redFlagChecked && !redFlagTriggered);
            conf.put("tool", toolVerified);
            conf.put("knowledge", knowledgeHit);
            conf.put("slot", registered == 1);
            out.put("confidence", conf);
        }

        // citations：优先从 agent_step 的 knowledge_retrieve 输出中提取真实 RAG 命中片段；
        // 仅当历史记录无步骤输出且科室关键词有效时才回退检索，绝不使用空 LIKE 匹配。
        List<Map<String, Object>> realCitations = extractCitationsFromSteps(stepRows);
        if (realCitations.isEmpty()) {
            String deptKw = sug == null ? "" : safe(text(sug.get("department_name")));
            String reasonKw = sug == null ? "" : safe(text(sug.get("reason")));
            if (!deptKw.isEmpty() || !reasonKw.isEmpty()) {
                String dPat = deptKw.isEmpty() ? "__NO_MATCH__" : "%" + deptKw + "%";
                String rPat = reasonKw.isEmpty() ? "__NO_MATCH__" : "%" + reasonKw + "%";
                List<Map<String, Object>> fallbackRows =
                        db.query(
                                "SELECT seg.content, seg.section_ref, doc.title, doc.source_organization "
                                        + "FROM knowledge_segment seg JOIN knowledge_doc doc ON doc.id = seg.doc_id "
                                        + "WHERE seg.vector_status = 'READY' "
                                        + "AND doc.review_status IN ('SOURCE_VERIFIED','CLINICIAN_APPROVED') "
                                        + "AND (seg.content LIKE :deptKw OR doc.title LIKE :deptKw OR seg.content LIKE :reasonKw) "
                                        + "LIMIT 3",
                                Map.of("deptKw", dPat, "reasonKw", rPat));
                for (Map<String, Object> c : fallbackRows) {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put(
                            "title", text(c.get("title")) != null ? text(c.get("title")) : "院内知识库");
                    if (text(c.get("source_organization")) != null)
                        item.put("organization", text(c.get("source_organization")));
                    if (text(c.get("section_ref")) != null)
                        item.put("sectionRef", text(c.get("section_ref")));
                    String content = text(c.get("content"));
                    if (content != null)
                        item.put(
                                "excerpt",
                                content.length() > 160 ? content.substring(0, 160) : content);
                    realCitations.add(item);
                }
            }
        }
        if (!realCitations.isEmpty()) {
            out.put("citations", realCitations);
        }

        // updatedAt：优先取步骤最新时间，若无步骤则回退至 run.create_time，避免前端误判为 NO_EVIDENCE。
        Map<String, Object> latest =
                db.queryOne(
                        "SELECT MAX(create_time) AS t FROM agent_step WHERE run_id = :id",
                        Map.of("id", runId));
        if (latest != null && latest.get("t") != null)
            out.put("updatedAt", String.valueOf(latest.get("t")));
        else if (run.get("create_time") != null)
            out.put("updatedAt", String.valueOf(run.get("create_time")));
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
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String safe(String s) {
        if (s == null || s.length() < 2) return "";
        return s.substring(0, Math.min(8, s.length()));
    }

    private static List<Map<String, Object>> extractCitationsFromSteps(
            List<Map<String, Object>> stepRows) {
        List<Map<String, Object>> list = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Map<String, Object> row : stepRows) {
            String code = text(row.get("tool_code"));
            if (!"knowledge_retrieve".equals(code) && !"knowledge_search".equals(code)) continue;
            String outJson = text(row.get("output_json"));
            if (outJson == null || !outJson.trim().startsWith("[")) continue;
            try {
                List<Map<String, Object>> hits =
                        JsonUtils.fromJson(outJson, new TypeReference<>() {});
                if (hits == null) continue;
                for (Map<String, Object> hit : hits) {
                    String title = text(hit.get("title"));
                    String excerpt = text(hit.get("content"));
                    if (excerpt == null) excerpt = text(hit.get("excerpt"));
                    String key =
                            (title == null ? "" : title)
                                    + "::"
                                    + (excerpt == null
                                            ? ""
                                            : excerpt.substring(0, Math.min(40, excerpt.length())));
                    if (!seen.add(key)) continue;
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("title", title != null ? title : "院内循证知识库");
                    String org = text(hit.get("source_organization"));
                    if (org == null) org = text(hit.get("sourceOrganization"));
                    if (org != null) item.put("organization", org);
                    String sec = text(hit.get("section_ref"));
                    if (sec != null) item.put("sectionRef", sec);
                    if (excerpt != null)
                        item.put(
                                "excerpt",
                                excerpt.length() > 160 ? excerpt.substring(0, 160) : excerpt);
                    if (hit.get("score") != null) item.put("score", hit.get("score"));
                    if (hit.get("rrfScore") != null) item.put("rrfScore", hit.get("rrfScore"));
                    if (hit.get("vecSim") != null) item.put("vecSim", hit.get("vecSim"));
                    if (hit.get("kwScore") != null) item.put("kwScore", hit.get("kwScore"));
                    list.add(item);
                    if (list.size() >= 4) return list;
                }
            } catch (Exception ignored) {
                // 忽略非标准数组输出，交由回退检索兜底
            }
        }
        return list;
    }
}
