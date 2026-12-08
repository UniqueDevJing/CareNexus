package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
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
    private final Db db;

    public TriageController(ManualReviewService reviews, Db db) {
        this.reviews = reviews;
        this.db = db;
    }

    @GetMapping("/inbox")
    public Result<?> inbox() { return Result.ok(reviews.queue()); }

    @GetMapping("/departments")
    public Result<?> departments() {
        return Result.ok(db.query("SELECT id, name FROM department ORDER BY id", Map.of()));
    }

    @GetMapping("/doctors")
    public Result<?> doctors(@RequestParam(required = false) Long departmentId) {
        if (departmentId == null) {
            return Result.ok(db.query("SELECT id, name, department_id, title FROM doctor ORDER BY id", Map.of()));
        }
        return Result.ok(db.query("SELECT id, name, department_id, title FROM doctor WHERE department_id=:dept ORDER BY id",
                Map.of("dept", departmentId)));
    }

    @PostMapping("/resolve")
    public Result<?> resolve(@RequestBody Map<String, Object> body,
                             @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(reviews.resolve(body, principal));
    }
}
