package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.service.AgentEvidenceService;
import com.hospital.v2.service.DashboardService;
import com.hospital.v2.service.FhirR4Service;
import com.hospital.v2.service.GoldenEvalService;
import com.hospital.v2.service.UsageService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** Platform operations APIs: runtime health, agent runs and audit, not clinical editing. */
@RestController
@RequestMapping("/api/ops")
public class OpsController {
    private final DashboardService dashboard;
    private final UsageService usage;
    private final Db db;
    private final FhirR4Service fhir;
    private final GoldenEvalService goldenEval;
    private final AgentEvidenceService evidenceService;

    public OpsController(DashboardService dashboard, UsageService usage, Db db, FhirR4Service fhir,
                         GoldenEvalService goldenEval, AgentEvidenceService evidenceService) {
        this.dashboard = dashboard; this.usage = usage; this.db = db; this.fhir = fhir;
        this.goldenEval = goldenEval; this.evidenceService = evidenceService;
    }

    @GetMapping("/overview")
    public Result<?> overview() { return Result.ok(Map.of("overview", dashboard.overview(), "usage", usage.summary())); }

    @GetMapping("/runs")
    public Result<?> runs() { return Result.ok(Map.of("runs", dashboard.recentRuns(), "toolLogs", dashboard.toolLogs(null))); }

    @GetMapping("/runs/{runId}/trace")
    public Result<?> runTrace(@PathVariable long runId) { return Result.ok(dashboard.runTrace(runId)); }

    /** v3 证据台数据源：服务端结构化字段，前端不得自行拼装置信度。 */
    @GetMapping("/runs/{runId}/evidence")
    public Result<?> runEvidence(@PathVariable long runId) {
        Map<String, Object> data = evidenceService.evidence(runId);
        return data == null ? Result.fail(404, "运行记录不存在") : Result.ok(data);
    }

    /**
     * 启动 Golden Eval 基准评测。
     * 评测会真实驱动大模型跑完 16 个标准用例，耗时远超网关读超时，
     * 因此这里只负责受理并返回任务号，结果由前端轮询 {@code /eval/jobs/{jobId}} 获取。
     */
    @PostMapping("/eval/run")
    public Result<?> runGoldenEval() { return Result.ok(goldenEval.startAsync()); }

    /** 评测任务进度与结果。 */
    @GetMapping("/eval/jobs/{jobId}")
    public Result<?> goldenEvalJob(@PathVariable String jobId) {
        Map<String, Object> job = goldenEval.job(jobId);
        return job == null ? Result.fail(404, "评测任务不存在或已过期") : Result.ok(job);
    }

    /** 最近一次评测任务，用于页面刷新后恢复进度。 */
    @GetMapping("/eval/jobs/latest")
    public Result<?> latestGoldenEvalJob() {
        Map<String, Object> job = goldenEval.latestJob();
        return job == null ? Result.fail(404, "暂无评测任务") : Result.ok(job);
    }

    @GetMapping("/audit")
    public Result<?> audit() { return Result.ok(db.query("SELECT id, operator, action, target, detail, create_time FROM operation_audit ORDER BY id DESC LIMIT 100", Map.of())); }

    @GetMapping("/access")
    public Result<?> access() {
        // “访问边界”必须返回真实访问/操作记录；账号名册另提供 /accounts，避免把静态账号列表冒充审计日志。
        return Result.ok(db.query("SELECT id, operator, action, target, detail, create_time "
                + "FROM operation_audit WHERE action LIKE '%LOGIN%' OR action LIKE '%READ%' "
                + "OR action LIKE '%ACCESS%' OR action LIKE '%PHI%' ORDER BY id DESC LIMIT 200", Map.of()));
    }

    @GetMapping("/accounts")
    public Result<?> accounts() {
        return Result.ok(db.query("SELECT id, username, real_name, role, create_time FROM user_account ORDER BY id", Map.of()));
    }

    @GetMapping("/his-gateway")
    public Result<?> hisGateway() {
        return Result.ok(fhir.gatewayStatus());
    }
}
