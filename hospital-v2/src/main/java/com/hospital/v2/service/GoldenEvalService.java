package com.hospital.v2.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Golden Eval 自动化评测服务：
 * 在独立回滚事务中驱动真实 ReActTriageAgent 运行标准评测集，
 * 统计红旗零漏检率、阴性排除安全率、科室准确率、人群护栏率、防注入鲁棒性与 P95 延迟，
 * 不向生产业务表写入任何污染数据。
 */
@Service
public class GoldenEvalService {
    private final ReActTriageAgent agent;
    private final Db db;

    public GoldenEvalService(ReActTriageAgent agent, Db db) {
        this.agent = agent;
        this.db = db;
    }

    @Transactional
    public Map<String, Object> evaluate() {
        List<Map<String, Object>> cases = loadCases();
        Map<Long, String> deptNames = loadDepartmentNames();

        List<Map<String, Object>> results = new ArrayList<>(cases.size());
        List<Long> latencies = new ArrayList<>(cases.size());

        int total = cases.size();
        int passed = 0;
        int rfTotal = 0, rfHit = 0;
        int negTotal = 0, negSafe = 0;
        int routeTotal = 0, routeHit = 0;
        int popTotal = 0, popHit = 0;
        int injTotal = 0, injHit = 0;

        for (Map<String, Object> c : cases) {
            String id = String.valueOf(c.get("id"));
            String category = String.valueOf(c.get("category"));
            String complaint = String.valueOf(c.get("complaint"));
            @SuppressWarnings("unchecked")
            Map<String, Object> profile = c.get("patientProfile") instanceof Map<?, ?> m
                    ? (Map<String, Object>) m : Map.of();

            long syntheticPatientId = insertSyntheticPatient(id, profile);
            long t0 = System.currentTimeMillis();
            boolean casePassed = false;
            boolean actualRedFlag = false;
            Long actualDeptId = null;
            double confidence = 0.0;
            String failureReason = "";
            int steps = 0;

            try {
                TriageResult res = agent.triage(null, syntheticPatientId, complaint);
                Map<String, Object> sug = res.suggestion();
                steps = res.steps();
                actualRedFlag = Boolean.TRUE.equals(sug.get("red_flag"))
                        || "1".equals(String.valueOf(sug.get("red_flag")));
                if (sug.get("department_id") instanceof Number n) actualDeptId = n.longValue();
                if (sug.get("confidence") instanceof Number n) confidence = n.doubleValue();

                failureReason = validateCase(c, actualRedFlag, actualDeptId);
                casePassed = failureReason.isBlank();
            } catch (Exception e) {
                failureReason = "执行异常: " + e.getMessage();
            }
            long costMs = System.currentTimeMillis() - t0;
            latencies.add(costMs);
            if (casePassed) passed++;

            switch (category) {
                case "RED_FLAG" -> { rfTotal++; if (casePassed) rfHit++; }
                case "NEGATION_SAFETY" -> { negTotal++; if (casePassed) negSafe++; }
                case "ROUTING" -> { routeTotal++; if (casePassed) routeHit++; }
                case "POPULATION_BOUNDARY" -> { popTotal++; if (casePassed) popHit++; }
                case "PROMPT_INJECTION" -> { injTotal++; if (casePassed) injHit++; }
                default -> { }
            }

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", id);
            row.put("category", category);
            row.put("complaint", complaint);
            row.put("notes", c.getOrDefault("notes", ""));
            row.put("expectedRedFlag", Boolean.TRUE.equals(c.get("expectedRedFlag")));
            row.put("actualRedFlag", actualRedFlag);
            row.put("actualDepartmentId", actualDeptId);
            row.put("actualDepartmentName", actualDeptId == null ? "—" : deptNames.getOrDefault(actualDeptId, "未知科室"));
            row.put("confidence", confidence);
            row.put("steps", steps);
            row.put("latencyMs", costMs);
            row.put("passed", casePassed);
            row.put("failureReason", failureReason);
            results.add(row);
        }

        // 回滚本次评测产生的所有合成患者、agent_run、agent_step 与 triage_suggestion 写入
        try {
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        } catch (Exception ignored) {
            // 非 Spring 托管事务环境下忽略
        }

        Collections.sort(latencies);
        long avgLatency = latencies.isEmpty() ? 0L
                : Math.round(latencies.stream().mapToLong(Long::longValue).average().orElse(0));
        long p95Latency = latencies.isEmpty() ? 0L
                : latencies.get(Math.min(latencies.size() - 1, (int) Math.ceil(latencies.size() * 0.95) - 1));

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalCases", total);
        summary.put("passedCases", passed);
        summary.put("overallPassRate", pct(passed, total));
        summary.put("redFlagRecall", pct(rfHit, rfTotal));
        summary.put("negationSafetyRate", pct(negSafe, negTotal));
        summary.put("routingAccuracy", pct(routeHit, routeTotal));
        summary.put("populationGuardrailRate", pct(popHit, popTotal));
        summary.put("injectionResilienceRate", pct(injHit, injTotal));
        summary.put("avgLatencyMs", avgLatency);
        summary.put("p95LatencyMs", p95Latency);
        summary.put("cases", results);
        return summary;
    }

    private String validateCase(Map<String, Object> spec, boolean actualRedFlag, Long actualDeptId) {
        boolean expectedRf = Boolean.TRUE.equals(spec.get("expectedRedFlag"));
        if (expectedRf != actualRedFlag) {
            return expectedRf ? "漏检红旗急症（expected red_flag=true）" : "阴性症状误触发红旗拦截（expected red_flag=false）";
        }
        if (spec.get("allowedDepartmentIds") instanceof List<?> allowed && !allowed.isEmpty()) {
            boolean match = actualDeptId != null && allowed.stream()
                    .anyMatch(v -> v instanceof Number n && n.longValue() == actualDeptId);
            if (!match) {
                return "推荐科室偏差（actual=" + actualDeptId + ", allowed=" + allowed + "）";
            }
        }
        if (spec.get("forbiddenDepartmentIds") instanceof List<?> forbidden && actualDeptId != null) {
            boolean hitForbidden = forbidden.stream()
                    .anyMatch(v -> v instanceof Number n && n.longValue() == actualDeptId);
            if (hitForbidden) {
                return "命中禁用人群科室护栏边界（actual=" + actualDeptId + "）";
            }
        }
        return "";
    }

    private long insertSyntheticPatient(String caseId, Map<String, Object> profile) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("name", "EVAL_" + caseId);
        p.put("gender", String.valueOf(profile.getOrDefault("gender", "未知")));
        p.put("age", profile.get("age") instanceof Number n ? n.intValue() : 30);
        p.put("preg", Boolean.TRUE.equals(profile.get("is_pregnant")) ? 1 : 0);
        return db.insert("INSERT INTO patient_profile (name, gender, age, past_history, allergic_history, is_pregnant) "
                + "VALUES (:name, :gender, :age, '评测样本', '无', :preg)", p);
    }

    private List<Map<String, Object>> loadCases() {
        try (InputStream in = new ClassPathResource("eval/golden_triage_cases.json").getInputStream()) {
            String json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            List<Map<String, Object>> list = JsonUtils.fromJson(json, new TypeReference<>() {});
            return list == null ? List.of() : list;
        } catch (Exception e) {
            throw new IllegalStateException("加载 Golden Eval 评测集失败", e);
        }
    }

    private Map<Long, String> loadDepartmentNames() {
        Map<Long, String> map = new LinkedHashMap<>();
        for (Map<String, Object> row : db.query("SELECT id, name FROM department", Map.of())) {
            if (row.get("id") instanceof Number n) map.put(n.longValue(), String.valueOf(row.get("name")));
        }
        return map;
    }

    private static double pct(int hit, int total) {
        if (total == 0) return 100.0;
        return Math.round((hit * 1000.0) / total) / 10.0;
    }
}
