package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.ManualReviewService;
import com.hospital.v2.service.ClinicalOrderService;
import com.hospital.v2.service.CareEpisodeService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** 旧版临床接管 API：保留给存量客户端，新的前端入口统一使用医生工作台。 */
@RestController
@RequestMapping("/api/nurse")
public class NurseController {
    private final ManualReviewService reviews;
    private final ClinicalOrderService orders;
    private final CareEpisodeService episodes;

    public NurseController(ManualReviewService reviews, ClinicalOrderService orders, CareEpisodeService episodes) {
        this.reviews = reviews;
        this.orders = orders;
        this.episodes = episodes;
    }

    @GetMapping("/triage/queue")
    public Result<?> queue() { return Result.ok(reviews.queue()); }

    @PostMapping("/triage/resolve")
    public Result<?> resolve(@RequestBody Map<String, Object> body,
                             @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(reviews.resolve(body, principal));
    }

    @GetMapping("/agent-tasks")
    public Result<?> agentTasks() { return Result.ok(episodes.clinicalTasks()); }

    @PostMapping("/agent-tasks/claim")
    public Result<?> claimAgentTask(@RequestParam long taskId,
                                    @AuthenticationPrincipal AuthPrincipal principal) {
        episodes.claimClinicalTask(taskId, principal == null ? 0L : principal.userId());
        return Result.ok(Map.of("taskId", taskId, "status", "IN_PROGRESS"));
    }

    @PostMapping("/agent-tasks/complete")
    public Result<?> completeAgentTask(@RequestParam long taskId,
                                       @RequestParam(required = false) String dispositionNote,
                                       @AuthenticationPrincipal AuthPrincipal principal) {
        episodes.completeClinicalTaskById(taskId, principal == null ? 0L : principal.userId(), dispositionNote);
        return Result.ok(Map.of("taskId", taskId, "status", "DONE"));
    }

    /** 存量药房 API：只展示已支付且尚未发放的处方。 */
    @GetMapping("/pharmacy/queue")
    public Result<?> pharmacyQueue() { return Result.ok(orders.pharmacyQueue()); }

    @PostMapping("/pharmacy/dispense")
    public Result<?> dispense(@RequestParam long prescriptionId,
                              @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(orders.dispense(prescriptionId, principal.userId()));
    }

    @PostMapping("/exam-orders/result")
    public Result<?> recordExamResult(@RequestBody Map<String, Object> body,
                                      @AuthenticationPrincipal AuthPrincipal principal) {
        long examId = Long.parseLong(String.valueOf(body.get("examId")));
        return Result.ok(orders.recordExamResult(examId, String.valueOf(body.getOrDefault("result", "")),
                principal.userId(), principal.role()));
    }

    /** 待回填检查结果队列：只包含已支付且仍可录入结果的检查单。 */
    @GetMapping("/exam-orders/queue")
    public Result<?> examQueue() { return Result.ok(orders.pendingExamResults()); }
}
