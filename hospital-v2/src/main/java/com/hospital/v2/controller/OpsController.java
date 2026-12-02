package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.service.DashboardService;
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

    public OpsController(DashboardService dashboard, UsageService usage, Db db) {
        this.dashboard = dashboard; this.usage = usage; this.db = db;
    }

    @GetMapping("/overview")
    public Result<?> overview() { return Result.ok(Map.of("overview", dashboard.overview(), "usage", usage.summary())); }

    @GetMapping("/runs")
    public Result<?> runs() { return Result.ok(Map.of("runs", dashboard.recentRuns(), "toolLogs", dashboard.toolLogs(null))); }

    @GetMapping("/audit")
    public Result<?> audit() { return Result.ok(db.query("SELECT id, operator, action, target, detail, create_time FROM operation_audit ORDER BY id DESC LIMIT 100", Map.of())); }

    @GetMapping("/access")
    public Result<?> access() { return Result.ok(db.query("SELECT id, username, real_name, role, create_time FROM user_account ORDER BY id", Map.of())); }
}
