package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.ManualReviewService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** New role-scoped triage workspace API. The legacy /api/nurse routes remain compatible. */
@RestController
@RequestMapping("/api/triage")
public class TriageController {
    private final ManualReviewService reviews;

    public TriageController(ManualReviewService reviews) { this.reviews = reviews; }

    @GetMapping("/inbox")
    public Result<?> inbox() { return Result.ok(reviews.queue()); }

    @PostMapping("/resolve")
    public Result<?> resolve(@RequestBody Map<String, Object> body,
                             @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(reviews.resolve(body, principal));
    }
}
