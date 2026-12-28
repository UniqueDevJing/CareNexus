package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** 就诊运营看板：三组数字从业务表现场聚合，不建冗余统计表。 */
@Service
public class DashboardService {
    private final Db db;

    public DashboardService(Db db) {
        this.db = db;
    }

    public Map<String, Object> overview() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put(
                "todayRegistration",
                count("SELECT COUNT(*) c FROM registration WHERE work_date=:t", today));
        m.put(
                "pendingTriage",
                count(
                        "SELECT COUNT(*) c FROM triage_suggestion WHERE status IN ('PENDING','NEED_MORE_INFO') AND registered=0",
                        null));
        m.put(
                "waitingPatient",
                count(
                        "SELECT COUNT(*) c FROM triage_suggestion WHERE status='NEED_MORE_INFO' AND registered=0",
                        null));
        m.put("totalSuggestion", count("SELECT COUNT(*) c FROM triage_suggestion", null));
        m.put("redFlag", count("SELECT COUNT(*) c FROM triage_suggestion WHERE red_flag=1", null));
        m.put(
                "doctorOnline",
                count(
                        "SELECT COUNT(*) c FROM doctor d WHERE EXISTS "
                                + "(SELECT 1 FROM doctor_schedule s WHERE s.doctor_id=d.id AND s.status=1 AND s.remain_num>0)",
                        null));
        m.put("hitRate", hitRate());
        m.put(
                "avgConversationTurns",
                decimal(
                        "SELECT COALESCE(AVG(turns),0) v FROM "
                                + "(SELECT session_id, COUNT(*) turns FROM pre_triage_message WHERE role='user' GROUP BY session_id) x"));
        m.put(
                "manualInterventionRate",
                percentage(
                        count(
                                "SELECT COUNT(*) c FROM triage_suggestion WHERE status IN ('PENDING','NEED_MORE_INFO','REJECTED')",
                                null),
                        count("SELECT COUNT(*) c FROM triage_suggestion", null)));
        m.put(
                "avgAgentLatencyMs",
                Math.round(decimal("SELECT COALESCE(AVG(cost_ms),0) v FROM agent_run")));
        List<Map<String, Object>> latencies =
                db.query(
                        "SELECT cost_ms FROM agent_run WHERE cost_ms IS NOT NULL AND cost_ms > 0 ORDER BY cost_ms ASC",
                        Map.of());
        long p50 = 0L;
        long p95 = 0L;
        if (!latencies.isEmpty()) {
            int n = latencies.size();
            p50 =
                    Math.round(
                            Double.parseDouble(
                                    String.valueOf(
                                            latencies
                                                    .get((int) Math.floor((n - 1) * 0.50))
                                                    .get("cost_ms"))));
            p95 =
                    Math.round(
                            Double.parseDouble(
                                    String.valueOf(
                                            latencies
                                                    .get((int) Math.floor((n - 1) * 0.95))
                                                    .get("cost_ms"))));
        }
        m.put("p50AgentLatencyMs", p50);
        m.put("p95AgentLatencyMs", p95);
        m.put("toolHealth", toolHealth());
        return m;
    }

    /** 按工具维度聚合调用量、失败率与 P50/P95 延迟（跨 H2/MySQL 兼容，纯 Java 计算分位数）。 */
    public List<Map<String, Object>> toolHealth() {
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT tool_code, status, cost_ms FROM mcp_tool_call_log ORDER BY id DESC LIMIT 1000",
                        Map.of());
        if (rows.isEmpty()) return List.of();
        Map<String, List<Long>> durationsByTool = new LinkedHashMap<>();
        Map<String, Long> totalByTool = new LinkedHashMap<>();
        Map<String, Long> failedByTool = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) {
            String tool = String.valueOf(r.getOrDefault("tool_code", "unknown"));
            totalByTool.merge(tool, 1L, Long::sum);
            String status = String.valueOf(r.getOrDefault("status", "")).toUpperCase();
            if ("FAILED".equals(status) || "TIMEOUT".equals(status) || "ERROR".equals(status)) {
                failedByTool.merge(tool, 1L, Long::sum);
            }
            if (r.get("cost_ms") instanceof Number n && n.longValue() >= 0) {
                durationsByTool.computeIfAbsent(tool, k -> new ArrayList<>()).add(n.longValue());
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<String, Long> e : totalByTool.entrySet()) {
            String tool = e.getKey();
            long total = e.getValue();
            long failed = failedByTool.getOrDefault(tool, 0L);
            List<Long> ms = durationsByTool.getOrDefault(tool, List.of());
            List<Long> sorted = new ArrayList<>(ms);
            Collections.sort(sorted);
            long avg =
                    sorted.isEmpty()
                            ? 0L
                            : Math.round(
                                    sorted.stream().mapToLong(Long::longValue).average().orElse(0));
            long tp50 = percentile(sorted, 0.50);
            long tp95 = percentile(sorted, 0.95);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("toolCode", tool);
            item.put("totalCalls", total);
            item.put("failedCalls", failed);
            item.put("failureRate", percentage(failed, total));
            item.put("avgMs", avg);
            item.put("p50Ms", tp50);
            item.put("p95Ms", tp95);
            out.add(item);
        }
        return out;
    }

    private static long percentile(List<Long> sorted, double q) {
        if (sorted.isEmpty()) return 0L;
        int idx = (int) Math.floor((sorted.size() - 1) * q);
        return sorted.get(Math.max(0, Math.min(sorted.size() - 1, idx)));
    }

    /** 分诊命中率：被拿去挂号 / 总建议（按推荐科室现场聚合）。 */
    public double hitRate() {
        long total = count("SELECT COUNT(*) c FROM triage_suggestion", null);
        if (total == 0) return 0;
        long hit = count("SELECT COUNT(*) c FROM triage_suggestion WHERE registered=1", null);
        return Math.round(hit * 1000.0 / total) / 10.0;
    }

    public List<Map<String, Object>> byDepartment() {
        return db.query(
                "SELECT dep.name department, COUNT(s.id) suggestion, "
                        + "SUM(s.registered) registered, ROUND(SUM(s.registered)*100.0/COUNT(s.id),1) hit_rate "
                        + "FROM triage_suggestion s JOIN department dep ON dep.id=s.department_id "
                        + "GROUP BY dep.name ORDER BY suggestion DESC",
                Map.of());
    }

    public List<Map<String, Object>> recentRuns() {
        return db.query(
                "SELECT r.id run_id, r.status, r.steps, r.cost_ms, r.red_flag, "
                        + "dep.name department, doc.name doctor, r.create_time "
                        + "FROM agent_run r LEFT JOIN department dep ON dep.id=r.final_department_id "
                        + "LEFT JOIN doctor doc ON doc.id=r.final_doctor_id ORDER BY r.id DESC LIMIT 20",
                Map.of());
    }

    public List<Map<String, Object>> timeline(long runId) {
        return db.query(
                "SELECT id, step_index, thought, tool_code, input_json, output_json, cost_ms, create_time "
                        + "FROM agent_step WHERE run_id=:r ORDER BY step_index, id",
                Map.of("r", runId));
    }

    /** 聚合单次 Agent 运行的真实全链路 Trace：运行概览 + 逐轮步骤（含同轮并行） + 工具日志 + 分诊裁决。 */
    public Map<String, Object> runTrace(long runId) {
        Map<String, Object> run =
                db.queryOne(
                        "SELECT r.id run_id, r.session_id, r.status, r.steps, r.cost_ms, r.red_flag, "
                                + "dep.name department, doc.name doctor, r.create_time "
                                + "FROM agent_run r "
                                + "LEFT JOIN department dep ON dep.id=r.final_department_id "
                                + "LEFT JOIN doctor doc ON doc.id=r.final_doctor_id "
                                + "WHERE r.id=:r",
                        Map.of("r", runId));
        if (run == null) throw new BizException(404, "Agent 运行记录不存在");
        List<Map<String, Object>> steps = timeline(runId);
        List<Map<String, Object>> logs = toolLogs(runId);
        Map<String, Object> suggestion =
                db.queryOne(
                        "SELECT id suggestion_id, confidence, red_flag, red_flag_level, red_flag_advice, "
                                + "reason, status, registered, create_time "
                                + "FROM triage_suggestion WHERE run_id=:r ORDER BY id DESC LIMIT 1",
                        Map.of("r", runId));
        long toolTotalMs = 0;
        long failedTools = 0;
        Map<Integer, Integer> perTurn = new LinkedHashMap<>();
        for (Map<String, Object> s : steps) {
            if (s.get("cost_ms") instanceof Number c) toolTotalMs += c.longValue();
            if (s.get("step_index") instanceof Number idx) {
                perTurn.merge(idx.intValue(), 1, Integer::sum);
            }
        }
        for (Map<String, Object> l : logs) {
            if ("FAILED".equals(String.valueOf(l.get("status")))) failedTools++;
        }
        long parallelTurns = perTurn.values().stream().filter(cnt -> cnt > 1).count();
        long totalMs = run.get("cost_ms") instanceof Number n ? n.longValue() : toolTotalMs;
        long modelOverheadMs = Math.max(0L, totalMs - toolTotalMs);
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalMs", totalMs);
        summary.put("toolTotalMs", toolTotalMs);
        summary.put("modelOverheadMs", modelOverheadMs);
        summary.put("stepCount", steps.size());
        summary.put("parallelTurns", parallelTurns);
        summary.put("failedTools", failedTools);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("run", run);
        out.put("steps", steps);
        out.put("toolLogs", logs);
        out.put("suggestion", suggestion == null ? Map.of() : suggestion);
        out.put("summary", summary);
        return out;
    }

    public List<Map<String, Object>> toolLogs(Long runId) {
        Map<String, Object> p = new LinkedHashMap<>();
        String where = "";
        if (runId != null) {
            p.put("r", runId);
            where = "WHERE l.run_id=:r";
        }
        return db.query(
                "SELECT l.id, l.run_id, l.step_id, l.tool_code, l.source, l.status, l.cost_ms, "
                        + "l.input_json, l.output_json, l.create_time, r.status run_status, r.create_time run_create_time "
                        + "FROM mcp_tool_call_log l LEFT JOIN agent_run r ON r.id=l.run_id "
                        + where
                        + " ORDER BY l.id DESC"
                        + (runId == null ? " LIMIT 100" : ""),
                p);
    }

    public List<Map<String, Object>> manualReview() {
        return db.query(
                "SELECT s.id suggestion_id, s.session_id, s.patient_id, p.name patient_name, "
                        + "dep.name department_name, doc.name doctor_name, s.confidence, s.red_flag, s.reason, "
                        + "s.status, s.manual_question, s.review_note, s.reviewer, s.review_time, s.create_time "
                        + "FROM triage_suggestion s LEFT JOIN patient_profile p ON p.id=s.patient_id "
                        + "LEFT JOIN department dep ON dep.id=s.department_id LEFT JOIN doctor doc ON doc.id=s.doctor_id "
                        + "WHERE s.status IN ('PENDING','NEED_MORE_INFO') AND s.registered=0 ORDER BY s.id DESC LIMIT 50",
                Map.of());
    }

    private long count(String sql, String date) {
        Map<String, Object> p = date == null ? Map.of() : Map.of("t", date);
        Map<String, Object> row = db.queryOne(sql, p);
        return row == null ? 0 : ((Number) row.get("c")).longValue();
    }

    private double decimal(String sql) {
        Map<String, Object> row = db.queryOne(sql, Map.of());
        if (row == null || row.get("v") == null) return 0;
        return Math.round(((Number) row.get("v")).doubleValue() * 10.0) / 10.0;
    }

    private double percentage(long value, long total) {
        return total == 0 ? 0 : Math.round(value * 1000.0 / total) / 10.0;
    }
}
