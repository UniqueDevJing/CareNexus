package com.hospital.v2.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Golden Eval 自动化评测服务：
 * 在独立回滚事务中驱动真实 ReActTriageAgent 运行标准评测集，
 * 统计红旗零漏检率、阴性排除安全率、科室准确率、人群护栏率、防注入鲁棒性与 P95 延迟，
 * 不向生产业务表写入任何污染数据。
 *
 * <p>评测会真实调用大模型 16 次，单次耗时远超网关的读超时，
 * 因此对外暴露的是异步任务接口：{@code POST /ops/eval/run} 立刻返回任务号，
 * 前端轮询 {@code GET /ops/eval/jobs/{jobId}} 取进度与结果。
 */
@Service
public class GoldenEvalService {
    /** 单次评测允许占用的时间；超过即判定任务失败，避免僵尸任务一直挂着。 */
    private static final long JOB_TIMEOUT_MS = 15 * 60 * 1000L;
    /** 内存中保留的历史任务数，超出后淘汰最旧的。 */
    private static final int MAX_JOBS = 20;

    private final ReActTriageAgent agent;
    private final Db db;
    private final TransactionTemplate tx;
    private final ExecutorService executor;
    private final Map<String, EvalJob> jobs = new ConcurrentHashMap<>();

    public GoldenEvalService(ReActTriageAgent agent, Db db, PlatformTransactionManager transactionManager) {
        this.agent = agent;
        this.db = db;
        this.tx = new TransactionTemplate(transactionManager);
        this.executor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "golden-eval-runner");
            t.setDaemon(true);
            return t;
        });
    }

    /**
     * 同步评测（测试与内部调用使用）。
     * 回滚语义由 {@link TransactionTemplate} 显式承担，不依赖 Spring 代理，
     * 这样后台线程调用时同样不会把合成患者写进生产表。
     */
    public Map<String, Object> evaluate() {
        Map<String, Object> summary = tx.execute(status -> {
            Map<String, Object> report = runCases(null);
            status.setRollbackOnly();
            return report;
        });
        return summary == null ? emptyReport() : summary;
    }

    /** 启动一次后台评测，立刻返回任务描述，不阻塞 HTTP 请求。 */
    public Map<String, Object> startAsync() {
        EvalJob running = jobs.values().stream()
                .filter(job -> job.status.equals("RUNNING"))
                .findFirst().orElse(null);
        if (running != null) {
            // 同一时刻只允许一次评测，重复点击直接复用正在跑的任务，避免 LLM 被打爆。
            return running.view();
        }
        EvalJob job = new EvalJob("eval-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        jobs.put(job.jobId, job);
        evictOldJobs();
        executor.submit(() -> {
            job.status = "RUNNING";
            job.startedAt = System.currentTimeMillis();
            try {
                Map<String, Object> summary = tx.execute(status -> {
                    Map<String, Object> report = runCases(job);
                    status.setRollbackOnly();
                    return report;
                });
                job.summary = summary == null ? emptyReport() : summary;
                job.status = "SUCCEEDED";
            } catch (Exception e) {
                job.status = "FAILED";
                job.error = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            } finally {
                job.finishedAt = System.currentTimeMillis();
            }
        });
        return job.view();
    }

    /** 查询后台评测任务；任务号不存在时返回 null。 */
    public Map<String, Object> job(String jobId) {
        EvalJob job = jobs.get(jobId);
        return job == null ? null : job.view();
    }

    /** 最近一次评测任务，用于页面刷新后恢复进度展示。 */
    public Map<String, Object> latestJob() {
        EvalJob latest = jobs.values().stream()
                .max((a, b) -> Long.compare(a.startedAt, b.startedAt))
                .orElse(null);
        return latest == null ? null : latest.view();
    }

    private void evictOldJobs() {
        if (jobs.size() <= MAX_JOBS) return;
        List<EvalJob> sorted = jobs.values().stream()
                .sorted((a, b) -> Long.compare(a.startedAt, b.startedAt))
                .toList();
        for (int i = 0; i < sorted.size() - MAX_JOBS + 1; i++) {
            jobs.remove(sorted.get(i).jobId);
        }
    }

    private Map<String, Object> runCases(EvalJob job) {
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

            if (job != null) {
                job.completed = results.size();
                job.total = total;
            }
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

    private Map<String, Object> emptyReport() {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalCases", 0);
        summary.put("passedCases", 0);
        summary.put("overallPassRate", 0.0);
        summary.put("cases", List.of());
        return summary;
    }

    /** 后台评测任务的运行态快照。 */
    private static final class EvalJob {
        private final String jobId;
        private volatile String status = "PENDING";
        private volatile int completed = 0;
        private volatile int total = 0;
        private volatile Map<String, Object> summary;
        private volatile String error;
        private volatile long startedAt = System.currentTimeMillis();
        private volatile long finishedAt;

        EvalJob(String jobId) {
            this.jobId = jobId;
        }

        Map<String, Object> view() {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("jobId", jobId);
            out.put("status", status);
            out.put("completed", completed);
            out.put("total", total);
            out.put("error", error);
            out.put("startedAt", startedAt);
            out.put("finishedAt", finishedAt);
            out.put("elapsedMs", (finishedAt > 0 ? finishedAt : System.currentTimeMillis()) - startedAt);
            out.put("summary", summary);
            boolean overdue = finishedAt == 0 && System.currentTimeMillis() - startedAt > JOB_TIMEOUT_MS;
            out.put("timedOut", overdue);
            return out;
        }
    }
}
