package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.dto.WriteRequests;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.AgentEvidenceService;
import com.hospital.v2.service.ManualReviewService;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** New role-scoped triage workspace API. The legacy /api/nurse routes remain compatible. */
@RestController
@RequestMapping("/api/triage")
public class TriageController {
    private final ManualReviewService reviews;
    private final AgentEvidenceService evidenceService;
    private final Db db;

    public TriageController(
            ManualReviewService reviews, AgentEvidenceService evidenceService, Db db) {
        this.reviews = reviews;
        this.evidenceService = evidenceService;
        this.db = db;
    }

    @GetMapping("/inbox")
    public Result<?> inbox() {
        return Result.ok(reviews.queue());
    }

    @GetMapping("/departments")
    public Result<?> departments() {
        return Result.ok(db.query("SELECT id, name FROM department ORDER BY id", Map.of()));
    }

    @GetMapping("/doctors")
    public Result<?> doctors(@RequestParam(required = false) Long departmentId) {
        if (departmentId == null) {
            return Result.ok(
                    db.query(
                            "SELECT id, name, department_id, title FROM doctor ORDER BY id",
                            Map.of()));
        }
        return Result.ok(
                db.query(
                        "SELECT id, name, department_id, title FROM doctor WHERE department_id=:dept ORDER BY id",
                        Map.of("dept", departmentId)));
    }

    @PostMapping("/resolve")
    public Result<?> resolve(
            @Valid @RequestBody WriteRequests.TriageResolve body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(reviews.resolve(body.toBody(), principal));
    }

    /** 复核护士的证据入口：只允许查看「仍在本台复核队列里」的分诊建议所关联的运行。 已确认/已驳回的事件不在队列里，护士也就拿不到证据——避免用复核台当历史查询工具。 */
    @GetMapping("/runs/{runId}/evidence")
    public Result<?> runEvidence(@PathVariable long runId) {
        Map<String, Object> visible =
                db.queryOne(
                        "SELECT s.id FROM agent_run ar JOIN triage_suggestion s ON s.session_id = ar.session_id "
                                + "WHERE ar.id = :id AND s.status IN ('PENDING','NEED_MORE_INFO') LIMIT 1",
                        Map.of("id", runId));
        if (visible == null) return Result.fail(403, "该运行不在当前复核队列中");
        Map<String, Object> data = evidenceService.evidence(runId);
        return data == null ? Result.fail(404, "运行记录不存在") : Result.ok(data);
    }
}
