package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.InputValidation;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.SensitiveDataCrypto;
import com.hospital.v2.service.DashboardService;
import com.hospital.v2.service.KnowledgeService;
import com.hospital.v2.service.ManualReviewService;
import com.hospital.v2.service.PaymentService;
import com.hospital.v2.service.ToolCenter;
import com.hospital.v2.service.UsageService;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 管理端 REST：工具注册表、知识库、看板、Agent 时间线、AI 观测、基础数据。 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final ToolCenter tools;
    private final KnowledgeService knowledge;
    private final DashboardService dashboard;
    private final UsageService usage;
    private final ManualReviewService manualReviews;
    private final Db db;
    private final PasswordEncoder passwords;
    private final PaymentService payments;
    private final SensitiveDataCrypto crypto;

    public AdminController(
            ToolCenter tools,
            KnowledgeService knowledge,
            DashboardService dashboard,
            UsageService usage,
            ManualReviewService manualReviews,
            Db db,
            PasswordEncoder passwords,
            PaymentService payments,
            SensitiveDataCrypto crypto) {
        this.tools = tools;
        this.knowledge = knowledge;
        this.dashboard = dashboard;
        this.usage = usage;
        this.manualReviews = manualReviews;
        this.db = db;
        this.passwords = passwords;
        this.payments = payments;
        this.crypto = crypto;
    }

    /** 管理端写操作统一审计：操作者取当前认证主体，不记录密码、密钥等敏感值。 */
    private void audit(String action, String target, String detail) {
        var auth =
                org.springframework.security.core.context.SecurityContextHolder.getContext()
                        .getAuthentication();
        String operator =
                auth != null && auth.getPrincipal() instanceof AuthPrincipal p
                        ? p.username()
                        : "admin";
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        operator,
                        "action",
                        action,
                        "target",
                        target,
                        "detail",
                        detail == null ? "" : detail));
    }

    private void audit(AuthPrincipal principal, String action, String target, String detail) {
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        principal == null ? "admin" : principal.username(),
                        "action",
                        action,
                        "target",
                        target,
                        "detail",
                        detail == null ? "" : detail));
    }

    // ---- 工具中心 ----
    @GetMapping("/tools")
    public Result<List<Map<String, Object>>> tools() {
        return Result.ok(db.query("SELECT * FROM mcp_tool ORDER BY sort", Map.of()));
    }

    @PostMapping("/tools/toggle")
    public Result<?> toggle(@RequestParam long id) {
        db.update("UPDATE mcp_tool SET enabled = 1 - enabled WHERE id=:id", Map.of("id", id));
        audit("TOOL_TOGGLE", "mcp_tool:" + id, "");
        return Result.ok();
    }

    @PostMapping("/tools/test")
    public Result<?> testTool(
            @RequestParam String code, @RequestBody(required = false) Map<String, Object> args) {
        String argJson;
        try {
            argJson =
                    args == null
                            ? "{}"
                            : new com.fasterxml.jackson.databind.ObjectMapper()
                                    .writeValueAsString(args);
        } catch (Exception e) {
            argJson = "{}";
        }
        audit("TOOL_TEST", "mcp_tool:" + code, "");
        String result = tools.execute(code, argJson, null, null, "manual");
        return Result.ok(Map.of("result", result));
    }

    // ---- 知识库 RAG ----
    @GetMapping("/knowledge/bases")
    public Result<?> bases() {
        return Result.ok(knowledge.listBases());
    }

    @GetMapping("/knowledge/docs")
    public Result<?> docs(@RequestParam long baseId) {
        return Result.ok(knowledge.listDocs(baseId));
    }

    @PostMapping("/knowledge/add")
    public Result<?> addDoc(
            @RequestParam long baseId,
            @RequestParam String title,
            @RequestParam String content,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long docId =
                knowledge.addDoc(
                        baseId, title, content, principal == null ? null : principal.username());
        audit(principal, "KNOWLEDGE_ADD", "knowledge_doc:" + docId, title);
        return Result.ok(Map.of("docId", docId));
    }

    @PostMapping("/knowledge/review")
    public Result<?> reviewDoc(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long docId = Long.parseLong(String.valueOf(body.get("docId")));
        String status = String.valueOf(body.getOrDefault("reviewStatus", "PENDING_REVIEW"));
        String note = String.valueOf(body.getOrDefault("note", ""));
        String reviewer = principal == null ? "admin" : principal.username();
        return Result.ok(knowledge.reviewDoc(docId, status, note, reviewer, body));
    }

    @GetMapping("/knowledge/retrieve")
    public Result<?> retrieve(
            @RequestParam String q,
            @RequestParam(required = false) Long baseId,
            @RequestParam(defaultValue = "4") int topK) {
        return Result.ok(knowledge.retrieve(q, baseId, topK));
    }

    // ---- 看板与观测 ----
    @GetMapping("/dashboard/overview")
    public Result<?> overview() {
        return Result.ok(dashboard.overview());
    }

    @GetMapping("/dashboard/by-department")
    public Result<?> byDept() {
        return Result.ok(dashboard.byDepartment());
    }

    @GetMapping("/dashboard/runs")
    public Result<?> runs() {
        return Result.ok(dashboard.recentRuns());
    }

    @GetMapping("/dashboard/timeline")
    public Result<?> timeline(@RequestParam long runId) {
        return Result.ok(dashboard.timeline(runId));
    }

    @GetMapping("/dashboard/tool-logs")
    public Result<?> toolLogs(@RequestParam(required = false) Long runId) {
        return Result.ok(dashboard.toolLogs(runId));
    }

    @GetMapping("/dashboard/manual-review")
    public Result<?> manualReview() {
        return Result.ok(dashboard.manualReview());
    }

    /** 临床接管兼容入口：确认可预约或退回人工处理，新的产品入口在医生工作台。 */
    @PostMapping("/triage/manual-review")
    public Result<?> resolveManualReview(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Object resolved = manualReviews.resolve(body, principal);
        audit(
                principal,
                "MANUAL_REVIEW_RESOLVE",
                "triage",
                String.valueOf(body.get("suggestionId")));
        return Result.ok(resolved);
    }

    @GetMapping("/usage")
    public Result<?> usage() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("summary", usage.summary());
        m.put("byCase", usage.byCase());
        return Result.ok(m);
    }

    // ---- 基础数据 ----
    @GetMapping("/departments")
    public Result<?> departments() {
        return Result.ok(db.query("SELECT * FROM department ORDER BY id", Map.of()));
    }

    @GetMapping("/doctors")
    public Result<?> doctors(
            @RequestParam(required = false) Long departmentId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size) {
        Pagination.Page p = Pagination.of(page, size);
        Map<String, Object> params = new LinkedHashMap<>(p.params());
        String where = departmentId == null ? "1=1" : "department_id=:d";
        if (departmentId != null) params.put("d", departmentId);
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT * FROM doctor WHERE "
                                + where
                                + " ORDER BY id LIMIT :limit OFFSET :offset",
                        params);
        if (!Pagination.requested(page, size)) return Result.ok(rows);
        Map<String, Object> countParams =
                departmentId == null ? Map.of() : Map.of("d", departmentId);
        long total =
                Pagination.total(
                        db.queryOne("SELECT COUNT(*) c FROM doctor WHERE " + where, countParams));
        return Result.ok(Pagination.envelope(rows, total, p));
    }

    @GetMapping("/schedules")
    public Result<?> schedules(
            @RequestParam(required = false) Long doctorId,
            @RequestParam(required = false) String date,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size) {
        Pagination.Page pg = Pagination.of(page, size);
        Map<String, Object> p = new LinkedHashMap<>();
        String where = "status=1";
        if (doctorId != null) {
            where += " AND doctor_id=:doc";
            p.put("doc", doctorId);
        }
        if (date != null) {
            where += " AND work_date=:date";
            p.put("date", date);
        }
        Map<String, Object> params = new LinkedHashMap<>(p);
        params.putAll(pg.params());
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT * FROM doctor_schedule WHERE "
                                + where
                                + " ORDER BY work_date, period, id LIMIT :limit OFFSET :offset",
                        params);
        if (!Pagination.requested(page, size)) return Result.ok(rows);
        long total =
                Pagination.total(
                        db.queryOne("SELECT COUNT(*) c FROM doctor_schedule WHERE " + where, p));
        return Result.ok(Pagination.envelope(rows, total, pg));
    }

    @GetMapping("/symptom-tags")
    public Result<?> symptomTags() {
        return Result.ok(db.query("SELECT * FROM symptom_tag ORDER BY id", Map.of()));
    }

    @GetMapping("/red-flags")
    public Result<?> redFlags() {
        return Result.ok(db.query("SELECT * FROM red_flag_rule ORDER BY level", Map.of()));
    }

    @GetMapping("/ai-models")
    public Result<?> aiModels() {
        return Result.ok(
                db.query(
                        "SELECT id,name,provider,base_url,model,purpose,prompt_template,enabled,sort,"
                                + "CASE WHEN api_key IS NULL OR api_key='' THEN 0 ELSE 1 END has_api_key,create_time "
                                + "FROM ai_model_config ORDER BY sort",
                        Map.of()));
    }

    // ==================== 产品运营能力：管理 CRUD / 顺延 / AI 配置 / 工具注册 / 上传 / 看板增强 ====================

    // ---- 通用 CRUD：科室 / 医生 / 排班 / 患者 / 症状标签 / 危急规则 ----
    @PostMapping("/departments/save")
    public Result<?> deptSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("科室名称", 64),
                        "code", InputValidation.limit("科室编码", 32),
                        "description", InputValidation.limit("科室描述", 255),
                        "icon", InputValidation.limit("科室图标", 64)));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            long newId =
                    db.insert(
                            "INSERT INTO department (name, code, description, icon) "
                                    + "VALUES (:name,:code,:description,:icon)",
                            body);
            audit("DEPARTMENT_CREATE", "department:" + newId, String.valueOf(body.get("name")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE department SET name=:name, code=:code, description=:description, icon=:icon WHERE id=:id",
                body);
        audit("DEPARTMENT_UPDATE", "department:" + id, String.valueOf(body.get("name")));
        return Result.ok();
    }

    @PostMapping("/doctors/save")
    public Result<?> doctorSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("医生姓名", 32),
                        "title", InputValidation.limit("医生职称", 32),
                        "specialty", InputValidation.limit("医生专长", 64),
                        "good_at", InputValidation.limit("擅长领域", 255)));
        InputValidation.optionalPhone(body.get("phone"));
        body.put(
                "dept",
                body.get("department_id") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("department_id"))));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            // Generate a one-time password when no invite password is supplied; never persist a
            // default plaintext password.
            Map<String, Object> u = new LinkedHashMap<>();
            u.put(
                    "username",
                    String.valueOf(
                            body.getOrDefault("name", "doctor" + System.currentTimeMillis())));
            u.put("real_name", body.get("name"));
            u.put("role", "doctor");
            u.put("phone", crypto.encrypt(String.valueOf(body.getOrDefault("phone", ""))));
            String temporaryPassword =
                    String.valueOf(body.getOrDefault("initial_password", "")).trim();
            if (temporaryPassword.isBlank()) temporaryPassword = temporaryPassword();
            if (temporaryPassword.length() < 12 || temporaryPassword.length() > 72)
                throw new BizException("医生初始密码需为 12-72 位");
            u.put("password", passwords.encode(temporaryPassword));
            long uid =
                    db.insert(
                            "INSERT INTO user_account (username, password, real_name, role, phone, must_change_password) "
                                    + "VALUES (:username,:password,:real_name,:role,:phone,1)",
                            u);
            body.put("user_id", uid);
            Map<String, Object> result = new LinkedHashMap<>();
            result.put(
                    "id",
                    db.insert(
                            "INSERT INTO doctor (name, department_id, title, specialty, good_at, user_id) "
                                    + "VALUES (:name,:dept,:title,:specialty,:good_at,:user_id)",
                            body));
            result.put("userId", uid);
            result.put("temporaryPassword", temporaryPassword);
            audit(
                    "DOCTOR_CREATE",
                    "doctor:" + result.get("id"),
                    "account:" + uid + " must_change_password=1");
            return Result.ok(result);
        }
        db.update(
                "UPDATE doctor SET name=:name, department_id=:dept, title=:title, specialty=:specialty, good_at=:good_at WHERE id=:id",
                body);
        audit("DOCTOR_UPDATE", "doctor:" + id, String.valueOf(body.get("name")));
        return Result.ok();
    }

    /**
     * Bind an existing doctor profile to an existing doctor account without silently stealing
     * either side of an existing one-to-one ownership link.
     */
    @PostMapping("/doctors/bind")
    @Transactional
    public Result<?> doctorBind(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long doctorId = parseRequiredId(body.get("doctorId"), "医生档案编号无效");
        long userId = parseRequiredId(body.get("userId"), "账号编号无效");
        Map<String, Object> account =
                db.queryOne(
                        "SELECT id, username, real_name, role FROM user_account WHERE id=:id",
                        Map.of("id", userId));
        if (account == null || !"doctor".equalsIgnoreCase(String.valueOf(account.get("role")))) {
            throw new BizException("只能绑定角色为医生的账号");
        }
        Map<String, Object> doctor =
                db.queryOne("SELECT id, user_id FROM doctor WHERE id=:id", Map.of("id", doctorId));
        if (doctor == null) throw new BizException("医生档案不存在");
        Map<String, Object> otherDoctor =
                db.queryOne(
                        "SELECT id FROM doctor WHERE user_id=:user AND id<>:doctor",
                        Map.of("user", userId, "doctor", doctorId));
        if (otherDoctor != null) throw new BizException("该账号已绑定其他医生档案，请先解除原绑定");
        Object currentOwner = doctor.get("user_id");
        if (currentOwner != null && !String.valueOf(currentOwner).equals(String.valueOf(userId))) {
            throw new BizException("该医生档案已绑定其他账号，请先解除原绑定");
        }
        db.update(
                "UPDATE doctor SET user_id=:user WHERE id=:doctor",
                Map.of("user", userId, "doctor", doctorId));
        String operator = principal == null ? "admin" : principal.username();
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        operator,
                        "action",
                        "BIND_DOCTOR_ACCOUNT",
                        "target",
                        "doctor:" + doctorId,
                        "detail",
                        "账号 " + account.get("username") + " 已绑定医生档案"));
        return Result.ok(Map.of("doctorId", doctorId, "userId", userId, "status", "BOUND"));
    }

    private long parseRequiredId(Object value, String message) {
        try {
            long id = Long.parseLong(String.valueOf(value));
            if (id <= 0) throw new NumberFormatException();
            return id;
        } catch (Exception e) {
            throw new BizException(message);
        }
    }

    private String temporaryPassword() {
        byte[] bytes = new byte[12];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    @PostMapping("/schedules/save")
    @org.springframework.transaction.annotation.Transactional
    public Result<?> scheduleSave(@RequestBody Map<String, Object> body) {
        if (body.get("doctor_id") == null || body.get("department_id") == null) {
            throw new BizException("医生和科室不能为空");
        }
        long doc = Long.parseLong(String.valueOf(body.get("doctor_id")));
        long dept = Long.parseLong(String.valueOf(body.get("department_id")));
        Map<String, Object> doctor =
                db.queryOne("SELECT department_id FROM doctor WHERE id=:id", Map.of("id", doc));
        if (doctor == null) throw new BizException("医生不存在");
        if (doctor.get("department_id") instanceof Number d && d.longValue() != dept) {
            throw new BizException("医生不属于所选科室");
        }
        if (db.queryOne("SELECT id FROM department WHERE id=:id", Map.of("id", dept)) == null) {
            throw new BizException("科室不存在");
        }
        String workDate;
        try {
            workDate = java.time.LocalDate.parse(String.valueOf(body.get("work_date"))).toString();
        } catch (Exception e) {
            throw new BizException("排班日期格式应为 yyyy-MM-dd");
        }
        if (java.time.LocalDate.parse(workDate)
                .isBefore(java.time.LocalDate.now(java.time.ZoneId.of("Asia/Shanghai")))) {
            throw new BizException("排班日期不能早于今天");
        }
        String period = String.valueOf(body.get("period"));
        if (!"AM".equals(period) && !"PM".equals(period)) throw new BizException("时段只能是 AM 或 PM");
        int total;
        try {
            total =
                    body.get("total_num") == null
                            ? 20
                            : Integer.parseInt(String.valueOf(body.get("total_num")));
        } catch (NumberFormatException e) {
            throw new BizException("总号源数必须为整数");
        }
        if (total <= 0) throw new BizException("总号源数必须大于 0");
        if (total > 1000) throw new BizException("总号源数不能超过 1000");
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("doc", doc);
        params.put("dept", dept);
        params.put("work_date", workDate);
        params.put("period", period);
        params.put("total_num", total);
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        String dupSql =
                "SELECT id,status FROM doctor_schedule WHERE doctor_id=:doc AND work_date=:work_date AND period=:period";
        Map<String, Object> dupParams = Map.of("doc", doc, "work_date", workDate, "period", period);
        if (id == null) {
            Map<String, Object> existingSlot = db.queryOne(dupSql, dupParams);
            if (existingSlot != null) {
                int slotStatus = ((Number) existingSlot.get("status")).intValue();
                if (slotStatus == 1) throw new BizException("该医生当日该时段已有排班");
                // 软停诊记录复用同槽位，避免唯一键 uk_sched 冲突并保留历史。
                long revivedId = ((Number) existingSlot.get("id")).longValue();
                params.put("id", revivedId);
                params.put("remain_num", total);
                db.update(
                        "UPDATE doctor_schedule SET department_id=:dept, total_num=:total_num, remain_num=:remain_num, status=1 WHERE id=:id",
                        params);
                audit(
                        "SCHEDULE_REVIVE",
                        "doctor_schedule:" + revivedId,
                        "doctor:" + params.get("doc"));
                return Result.ok(Map.of("id", revivedId));
            }
            try {
                params.put("remain_num", total);
                long newId =
                        db.insert(
                                "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                        + "VALUES (:doc,:dept,:work_date,:period,:total_num,:remain_num,1)",
                                params);
                audit("SCHEDULE_CREATE", "doctor_schedule:" + newId, "doctor:" + params.get("doc"));
                return Result.ok(Map.of("id", newId));
            } catch (org.springframework.dao.DuplicateKeyException e) {
                throw new BizException("该医生当日该时段已有排班");
            }
        }
        params.put("id", id);
        Map<String, Object> existing =
                db.queryOne(
                        "SELECT total_num,remain_num FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", id));
        if (existing == null) throw new BizException("排班不存在");
        Map<String, Object> dupExclude = new LinkedHashMap<>(dupParams);
        dupExclude.put("id", id);
        Map<String, Object> dup = db.queryOne(dupSql + " AND id<>:id", dupExclude);
        if (dup != null) throw new BizException("该医生当日该时段已有排班");
        int used =
                ((Number) existing.get("total_num")).intValue()
                        - ((Number) existing.get("remain_num")).intValue();
        if (used < 0 || total < used) throw new BizException("总号源数不能少于已使用号源数");
        params.put("remain_num", total - used);
        try {
            db.update(
                    "UPDATE doctor_schedule SET doctor_id=:doc, department_id=:dept, work_date=:work_date, period=:period, "
                            + "total_num=:total_num, remain_num=:remain_num WHERE id=:id",
                    params);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw new BizException("该医生当日该时段已有排班");
        }
        audit("SCHEDULE_UPDATE", "doctor_schedule:" + id, "total_num=" + total);
        return Result.ok();
    }

    /** 排班一键顺延：把某医生从指定日期起的排班整体复制顺延 N 天（已有开放排班跳过，软删排班复活）。 */
    @PostMapping("/schedules/postpone")
    @org.springframework.transaction.annotation.Transactional
    public Result<?> schedulePostpone(
            @RequestParam long doctorId,
            @RequestParam String fromDate,
            @RequestParam(defaultValue = "7") int days) {
        String from;
        try {
            from = java.time.LocalDate.parse(fromDate).toString();
        } catch (Exception e) {
            throw new BizException("顺延起始日期格式应为 yyyy-MM-dd");
        }
        if (days < 1 || days > 365) throw new BizException("顺延天数需在 1-365 天之间");
        if (db.queryOne("SELECT id FROM doctor WHERE id=:id", Map.of("id", doctorId)) == null) {
            throw new BizException("医生不存在");
        }
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT department_id, work_date, period, total_num FROM doctor_schedule "
                                + "WHERE doctor_id=:doc AND work_date>=:from AND status=1",
                        Map.of("doc", doctorId, "from", from));
        int created = 0;
        int revived = 0;
        int skipped = 0;
        for (Map<String, Object> r : rows) {
            String nd =
                    java.time.LocalDate.parse(String.valueOf(r.get("work_date")))
                            .plusDays(days)
                            .toString();
            Map<String, Object> existing =
                    db.queryOne(
                            "SELECT id, status FROM doctor_schedule "
                                    + "WHERE doctor_id=:doc AND work_date=:d AND period=:p FOR UPDATE",
                            Map.of("doc", doctorId, "d", nd, "p", r.get("period")));
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("doc", doctorId);
            m.put("dept", r.get("department_id"));
            m.put("d", nd);
            m.put("p", r.get("period"));
            m.put("t", r.get("total_num"));
            if (existing != null) {
                if (((Number) existing.get("status")).intValue() == 1) {
                    skipped++;
                    continue;
                }
                m.put("id", existing.get("id"));
                db.update(
                        "UPDATE doctor_schedule SET department_id=:dept, total_num=:t, remain_num=:t, status=1 "
                                + "WHERE id=:id AND status=0",
                        m);
                revived++;
                continue;
            }
            try {
                db.insert(
                        "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                + "VALUES (:doc,:dept,:d,:p,:t,:t,1)",
                        m);
                created++;
            } catch (org.springframework.dao.DuplicateKeyException e) {
                skipped++;
            }
        }
        audit(
                "SCHEDULE_POSTPONE",
                "doctor:" + doctorId,
                "from="
                        + from
                        + " days="
                        + days
                        + " created="
                        + created
                        + " revived="
                        + revived
                        + " skipped="
                        + skipped);
        return Result.ok(Map.of("created", created, "revived", revived, "skipped", skipped));
    }

    @PostMapping("/schedules/delete")
    @org.springframework.transaction.annotation.Transactional
    public Result<?> scheduleDelete(@RequestParam long id) {
        Map<String, Object> existing =
                db.queryOne(
                        "SELECT id FROM doctor_schedule WHERE id=:id FOR UPDATE", Map.of("id", id));
        if (existing == null) throw new BizException("排班不存在");
        long active =
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) c FROM registration WHERE schedule_id=:id "
                                                        + "AND status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')",
                                                Map.of("id", id))
                                        .get("c"))
                        .longValue();
        if (active > 0) throw new BizException("该排班已有有效挂号，不能删除");
        db.update("UPDATE doctor_schedule SET status=0 WHERE id=:id", Map.of("id", id));
        audit("SCHEDULE_DELETE", "doctor_schedule:" + id, "soft-delete");
        return Result.ok();
    }

    @PostMapping("/patients/save")
    public Result<?> patientSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("患者姓名", 32),
                        "gender", InputValidation.limit("性别", 4),
                        "allergic_history", InputValidation.limit("过敏史", 255),
                        "past_history", InputValidation.limit("既往史", 255)));
        InputValidation.optionalPhone(plainSensitive(body.get("phone")));
        InputValidation.optionalIdCard(plainSensitive(body.get("id_card")));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        Map<String, Object> safe = new LinkedHashMap<>(body);
        // 脱敏值（包含 *）只用于展示，不得作为明文覆盖库中已加密的真实敏感字段。
        boolean phoneProvided =
                textOrNull(body.get("phone")) != null
                        && !String.valueOf(body.get("phone")).contains("*");
        boolean idCardProvided =
                textOrNull(body.get("id_card")) != null
                        && !String.valueOf(body.get("id_card")).contains("*");
        safe.remove("phone");
        safe.remove("id_card");
        safe.remove("id_card_hash");
        if (phoneProvided) safe.put("phone", crypto.encrypt(textOrNull(body.get("phone"))));
        if (idCardProvided) {
            String idCard = textOrNull(body.get("id_card"));
            safe.put("id_card", crypto.encrypt(idCard));
            safe.put("id_card_hash", crypto.sha256(idCard));
        }
        if (id == null) {
            safe.putIfAbsent("phone", null);
            safe.putIfAbsent("id_card", null);
            safe.putIfAbsent("id_card_hash", null);
            long newId =
                    db.insert(
                            "INSERT INTO patient_profile (name, gender, age, allergic_history, past_history, phone, id_card, id_card_hash) "
                                    + "VALUES (:name,:gender,:age,:allergic_history,:past_history,:phone,:id_card,:id_card_hash)",
                            safe);
            audit("PATIENT_CREATE", "patient_profile:" + newId, "");
            return Result.ok(Map.of("id", newId));
        }
        String sql =
                "UPDATE patient_profile SET name=:name, gender=:gender, age=:age, allergic_history=:allergic_history, "
                        + "past_history=:past_history";
        if (phoneProvided) sql += ", phone=:phone";
        if (idCardProvided) sql += ", id_card=:id_card, id_card_hash=:id_card_hash";
        db.update(sql + " WHERE id=:id", safe);
        audit("PATIENT_UPDATE", "patient_profile:" + id, "");
        return Result.ok();
    }

    @PostMapping("/symptom-tags/save")
    public Result<?> tagSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("症状标签名称", 64),
                        "description", InputValidation.limit("症状标签描述", 255)));
        body.put(
                "dept",
                body.get("department_id") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("department_id"))));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            long newId =
                    db.insert(
                            "INSERT INTO symptom_tag (name, department_id, description) "
                                    + "VALUES (:name,:dept,:description)",
                            body);
            audit("SYMPTOM_TAG_CREATE", "symptom_tag:" + newId, String.valueOf(body.get("name")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE symptom_tag SET name=:name, department_id=:dept, description=:description WHERE id=:id",
                body);
        audit("SYMPTOM_TAG_UPDATE", "symptom_tag:" + id, String.valueOf(body.get("name")));
        return Result.ok();
    }

    @PostMapping("/red-flags/save")
    public Result<?> flagSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("红旗规则名称", 64),
                        "keywords", InputValidation.limit("红旗关键词", 255),
                        "advice", InputValidation.limit("红旗建议", 255)));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            long newId =
                    db.insert(
                            "INSERT INTO red_flag_rule (name, keywords, level, advice) "
                                    + "VALUES (:name,:keywords,:level,:advice)",
                            body);
            audit("RED_FLAG_CREATE", "red_flag_rule:" + newId, String.valueOf(body.get("name")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE red_flag_rule SET name=:name, keywords=:keywords, level=:level, advice=:advice WHERE id=:id",
                body);
        audit("RED_FLAG_UPDATE", "red_flag_rule:" + id, String.valueOf(body.get("name")));
        return Result.ok();
    }

    // ---- 症状标签库：症状→科室映射 + 删除 ----

    @GetMapping("/symptom-maps")
    public Result<?> symptomMaps() {
        return Result.ok(
                db.query(
                        "SELECT m.*, d.name department_name FROM symptom_department_map m "
                                + "LEFT JOIN department d ON d.id=m.department_id ORDER BY m.symptom_keyword, m.weight DESC",
                        Map.of()));
    }

    @PostMapping("/symptom-maps/save")
    public Result<?> mapSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLength("症状关键词", body.get("symptom_keyword"), 64);
        body.put("k", String.valueOf(body.get("symptom_keyword")));
        body.put("dept", Long.valueOf(String.valueOf(body.get("department_id"))));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            Map<String, Object> dup =
                    db.queryOne(
                            "SELECT id FROM symptom_department_map "
                                    + "WHERE symptom_keyword=:k AND department_id=:dept",
                            Map.of(
                                    "k",
                                    String.valueOf(body.get("symptom_keyword")),
                                    "dept",
                                    body.get("dept")));
            if (dup != null) throw new BizException("该关键词已映射到此科室");
            long newId =
                    db.insert(
                            "INSERT INTO symptom_department_map (symptom_keyword, department_id, weight) "
                                    + "VALUES (:k,:dept,:weight)",
                            body);
            audit(
                    "SYMPTOM_MAP_CREATE",
                    "symptom_department_map:" + newId,
                    String.valueOf(body.get("k")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE symptom_department_map SET symptom_keyword=:k, department_id=:dept, weight=:weight WHERE id=:id",
                body);
        audit("SYMPTOM_MAP_UPDATE", "symptom_department_map:" + id, String.valueOf(body.get("k")));
        return Result.ok();
    }

    @PostMapping("/symptom-maps/delete")
    public Result<?> mapDelete(@RequestParam long id) {
        db.update("DELETE FROM symptom_department_map WHERE id=:id", Map.of("id", id));
        audit("SYMPTOM_MAP_DELETE", "symptom_department_map:" + id, "");
        return Result.ok();
    }

    @PostMapping("/symptom-tags/delete")
    public Result<?> tagDelete(@RequestParam long id) {
        db.update("DELETE FROM symptom_tag WHERE id=:id", Map.of("id", id));
        audit("SYMPTOM_TAG_DELETE", "symptom_tag:" + id, "");
        return Result.ok();
    }

    @PostMapping("/red-flags/delete")
    public Result<?> flagDelete(@RequestParam long id) {
        db.update("DELETE FROM red_flag_rule WHERE id=:id", Map.of("id", id));
        audit("RED_FLAG_DELETE", "red_flag_rule:" + id, "");
        return Result.ok();
    }

    @GetMapping("/patients")
    public Result<?> patients(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "50") int size) {
        int safePage = Math.max(1, page);
        int safeSize = Math.min(200, Math.max(1, size));
        Map<String, Object> totalRow =
                db.queryOne("SELECT COUNT(*) c FROM patient_profile", Map.of());
        long total = totalRow == null ? 0 : ((Number) totalRow.get("c")).longValue();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("limit", safeSize);
        p.put("offset", (safePage - 1) * safeSize);
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT id, user_id, name, gender, age, phone, id_card, allergic_history, past_history, "
                                + "relation, is_default, balance, create_time FROM patient_profile "
                                + "ORDER BY id LIMIT :limit OFFSET :offset",
                        p);
        rows.forEach(this::maskSensitiveFields);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rows", rows);
        out.put("total", total);
        out.put("page", safePage);
        out.put("size", safeSize);
        return Result.ok(out);
    }

    private void maskSensitiveFields(Map<String, Object> row) {
        row.put("phone", crypto.maskPhone(textOrNull(row.get("phone"))));
        row.put("id_card", crypto.maskIdCard(textOrNull(row.get("id_card"))));
        row.remove("id_card_hash");
    }

    private String plainSensitive(Object value) {
        String text = textOrNull(value);
        return text == null || text.contains("*") ? null : text;
    }

    private String textOrNull(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).trim();
        return text.isBlank() || "null".equalsIgnoreCase(text) ? null : text;
    }

    // ---- AI 模型配置：保存 + 连通性测试 ----
    @PostMapping("/ai-models/save")
    public Result<?> modelSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("模型名称", 64),
                        "provider", InputValidation.limit("模型服务商", 64),
                        "base_url", InputValidation.limit("模型服务地址", 768),
                        "model", InputValidation.limit("模型标识", 128),
                        "purpose", InputValidation.limit("模型用途", 32),
                        "prompt_template", InputValidation.limit("提示词模板", 8000),
                        "api_key", InputValidation.limit("API Key", 512)));
        if (body.get("base_url") != null) validateProviderUrl(String.valueOf(body.get("base_url")));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        // api_key 加密落库（P1 数据层批）：传了非空且非脱敏值才更新，响应仍只回脱敏标记。
        String apiKey = plainSensitive(body.get("api_key"));
        if (id == null) {
            Map<String, Object> params = new java.util.HashMap<>(body);
            params.put("api_key", apiKey == null ? null : crypto.encrypt(apiKey));
            long newId =
                    db.insert(
                            "INSERT INTO ai_model_config (name, provider, base_url, model, api_key, purpose, prompt_template, enabled, sort) "
                                    + "VALUES (:name,:provider,:base_url,:model,:api_key,:purpose,:prompt_template,:enabled,:sort)",
                            params);
            audit("AI_MODEL_CREATE", "ai_model_config:" + newId, String.valueOf(body.get("name")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE ai_model_config SET name=:name, provider=:provider, base_url=:base_url, model=:model, "
                        + "purpose=:purpose, prompt_template=:prompt_template, enabled=:enabled, sort=:sort WHERE id=:id",
                body);
        if (apiKey != null) {
            db.update(
                    "UPDATE ai_model_config SET api_key=:api_key WHERE id=:id",
                    Map.of("api_key", crypto.encrypt(apiKey), "id", id));
        }
        audit("AI_MODEL_UPDATE", "ai_model_config:" + id, String.valueOf(body.get("name")));
        return Result.ok();
    }

    /** 连通性测试：支持 CHAT 与 EMBEDDING 模型，支持传 id 或直接传 base_url/model 参数。 */
    @PostMapping("/ai-models/test")
    public Result<?> modelTest(@RequestBody(required = false) Map<String, Object> body) {
        long t0 = System.currentTimeMillis();
        try {
            Map<String, Object> payload = body == null ? Map.of() : new LinkedHashMap<>(body);
            if (payload.get("id") instanceof Number idNum
                    && (payload.get("model") == null
                            || String.valueOf(payload.get("model")).isBlank())) {
                Map<String, Object> row =
                        db.queryOne(
                                "SELECT base_url, model, purpose FROM ai_model_config WHERE id=:id",
                                Map.of("id", idNum.longValue()));
                if (row != null) payload.putAll(row);
            }
            String baseUrl =
                    String.valueOf(
                            payload.getOrDefault(
                                    "base_url",
                                    "https://dashscope.aliyuncs.com/compatible-mode/v1"));
            if (baseUrl.isBlank()) baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
            validateProviderUrl(baseUrl);
            String model = String.valueOf(payload.getOrDefault("model", "qwen-flash"));
            String purpose = String.valueOf(payload.getOrDefault("purpose", "CHAT"));
            String apiKey = System.getenv("LLM_API_KEY");
            if (apiKey == null || apiKey.isBlank()) apiKey = System.getenv("DASHSCOPE_API_KEY");
            if (apiKey == null || apiKey.isBlank()) {
                return Result.ok(
                        Map.of("ok", false, "ms", 0, "reply", "未配置 API Key（环境变量 LLM_API_KEY）"));
            }
            if ("EMBEDDING".equalsIgnoreCase(purpose)) {
                dev.langchain4j.model.embedding.EmbeddingModel emb =
                        dev.langchain4j.model.openai.OpenAiEmbeddingModel.builder()
                                .baseUrl(baseUrl)
                                .apiKey(apiKey)
                                .modelName(model)
                                .timeout(java.time.Duration.ofSeconds(10))
                                .build();
                int dim = emb.embed("连通性探测").content().vector().length;
                return Result.ok(
                        Map.of(
                                "ok",
                                true,
                                "ms",
                                (int) (System.currentTimeMillis() - t0),
                                "reply",
                                "向量维度 " + dim));
            }
            dev.langchain4j.model.chat.ChatModel probe =
                    dev.langchain4j.model.openai.OpenAiChatModel.builder()
                            .baseUrl(baseUrl)
                            .apiKey(apiKey)
                            .modelName(model)
                            .temperature(0.0)
                            .timeout(java.time.Duration.ofSeconds(10))
                            .build();
            String reply =
                    probe.chat(
                                    dev.langchain4j.model.chat.request.ChatRequest.builder()
                                            .messages(
                                                    List.of(
                                                            dev.langchain4j.data.message
                                                                    .SystemMessage.from("你是连通性探针"),
                                                            dev.langchain4j.data.message.UserMessage
                                                                    .from("请只回复两个字：正常")))
                                            .build())
                            .aiMessage()
                            .text();
            return Result.ok(
                    Map.of(
                            "ok",
                            true,
                            "ms",
                            (int) (System.currentTimeMillis() - t0),
                            "reply",
                            reply));
        } catch (Exception e) {
            return Result.ok(
                    Map.of(
                            "ok",
                            false,
                            "ms",
                            (int) (System.currentTimeMillis() - t0),
                            "reply",
                            "模型服务不可用，请检查已登记的服务地址与凭据"));
        }
    }

    private void validateProviderUrl(String value) {
        URI uri;
        try {
            uri = URI.create(value.trim());
        } catch (Exception e) {
            throw new BizException("模型服务地址格式不正确");
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())
                || uri.getUserInfo() != null
                || (uri.getPort() != -1 && uri.getPort() != 443)
                || uri.getHost() == null) {
            throw new BizException("模型服务地址必须使用已登记的 HTTPS 服务");
        }
        String host = uri.getHost().toLowerCase(java.util.Locale.ROOT);
        String configured =
                System.getenv()
                        .getOrDefault(
                                "CARENEXUS_LLM_ALLOWED_HOSTS",
                                "dashscope.aliyuncs.com,api.deepseek.com,api.openai.com");
        boolean allowed =
                java.util.Arrays.stream(configured.split(","))
                        .map(String::trim)
                        .map(String::toLowerCase)
                        .anyMatch(host::equals);
        if (!allowed || isPrivateHost(host)) throw new BizException("模型服务地址不在允许列表");
    }

    private boolean isPrivateHost(String host) {
        try {
            InetAddress address = InetAddress.getByName(host);
            return address.isAnyLocalAddress()
                    || address.isLoopbackAddress()
                    || address.isLinkLocalAddress()
                    || address.isSiteLocalAddress()
                    || address.isMulticastAddress();
        } catch (UnknownHostException e) {
            return true;
        }
    }

    // ---- 工具中心：注册（新增/编辑） ----
    @PostMapping("/tools/save")
    public Result<?> toolSave(@RequestBody Map<String, Object> body) {
        InputValidation.maxLengths(
                body,
                Map.of(
                        "tool_code", InputValidation.limit("工具编码", 64),
                        "name", InputValidation.limit("工具名称", 64),
                        "description", InputValidation.limit("工具描述", 255),
                        "param_schema", InputValidation.limit("工具参数模式", 8000)));
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        if (id == null) {
            long newId =
                    db.insert(
                            "INSERT INTO mcp_tool (tool_code, name, description, param_schema, enabled, sort) "
                                    + "VALUES (:tool_code,:name,:description,:param_schema,:enabled,:sort)",
                            body);
            audit("TOOL_CREATE", "mcp_tool:" + newId, String.valueOf(body.get("tool_code")));
            return Result.ok(Map.of("id", newId));
        }
        db.update(
                "UPDATE mcp_tool SET tool_code=:tool_code, name=:name, description=:description, "
                        + "param_schema=:param_schema, enabled=:enabled, sort=:sort WHERE id=:id",
                body);
        audit("TOOL_UPDATE", "mcp_tool:" + id, String.valueOf(body.get("tool_code")));
        return Result.ok();
    }

    @PostMapping("/tools/delete")
    public Result<?> toolDelete(@RequestParam long id) {
        db.update("DELETE FROM mcp_tool WHERE id=:id", Map.of("id", id));
        audit("TOOL_DELETE", "mcp_tool:" + id, "");
        return Result.ok();
    }

    // ---- 知识库：文件上传解析（txt/md） ----
    @PostMapping(value = "/knowledge/upload", consumes = "multipart/form-data")
    public Result<?> uploadDoc(
            @RequestParam long baseId,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            @AuthenticationPrincipal AuthPrincipal principal)
            throws Exception {
        String name = file.getOriginalFilename() == null ? "doc.txt" : file.getOriginalFilename();
        String lower = name.toLowerCase(java.util.Locale.ROOT);
        if (!(lower.endsWith(".txt") || lower.endsWith(".md"))) {
            throw new BizException("知识库上传仅支持 TXT 或 Markdown 文件");
        }
        if (file.getSize() > 10L * 1024 * 1024) {
            throw new BizException("知识库文件不能超过 10 MB");
        }
        String text = new String(file.getBytes(), java.nio.charset.StandardCharsets.UTF_8);
        // 去掉 md 标记符号，保留正文
        text = text.replaceAll("(?m)^#{1,6}\\s*", "").replaceAll("\\*+", "").replaceAll("`+", "");
        if (text.isBlank()) return Result.fail(400, "文件内容为空");
        long docId =
                knowledge.addDoc(
                        baseId, name, text, principal == null ? null : principal.username());
        audit(principal, "KNOWLEDGE_UPLOAD", "knowledge_doc:" + docId, name);
        return Result.ok(Map.of("docId", docId, "chars", text.length()));
    }

    // ---- 看板增强：挂号量 / 号源使用率 / 按医生汇总 ----
    @GetMapping("/dashboard/enhanced")
    public Result<?> dashboardEnhanced() {
        Map<String, Object> m = new LinkedHashMap<>();
        Map<String, Object> reg =
                db.queryOne("SELECT COUNT(*) registrations FROM registration", Map.of());
        Map<String, Object> sched =
                db.queryOne(
                        "SELECT SUM(total_num) total, SUM(total_num - remain_num) used FROM doctor_schedule WHERE status=1",
                        Map.of());
        m.put("registrations", reg == null ? 0 : reg.get("registrations"));
        long total =
                sched == null || sched.get("total") == null
                        ? 0
                        : ((Number) sched.get("total")).longValue();
        long used =
                sched == null || sched.get("used") == null
                        ? 0
                        : ((Number) sched.get("used")).longValue();
        m.put("slotTotal", total);
        m.put("slotUsed", used);
        m.put("slotUsage", total == 0 ? "0%" : String.format("%.1f%%", used * 100.0 / total));
        m.put(
                "byDoctor",
                db.query(
                        "SELECT d.id, d.name, d.title, dep.name department, "
                                + "COALESCE(rc.regs, 0) regs, COALESCE(sc.slots, 0) slots, COALESCE(sc.used, 0) used "
                                + "FROM doctor d LEFT JOIN department dep ON dep.id=d.department_id "
                                + "LEFT JOIN (SELECT doctor_id, COUNT(*) regs FROM registration GROUP BY doctor_id) rc ON rc.doctor_id=d.id "
                                + "LEFT JOIN (SELECT doctor_id, SUM(total_num) slots, SUM(total_num - remain_num) used "
                                + "FROM doctor_schedule WHERE status=1 GROUP BY doctor_id) sc ON sc.doctor_id=d.id "
                                + "ORDER BY regs DESC, d.id",
                        Map.of()));
        return Result.ok(m);
    }

    @GetMapping("/revenue")
    public Result<?> revenue(
            @RequestParam(defaultValue = "daily") String period,
            @RequestParam String start,
            @RequestParam String end) {
        return Result.ok(payments.getRevenueStats(period, start, end));
    }

    @PostMapping("/payment/refund")
    public Result<?> refund(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        InputValidation.maxLength("退费原因", body.get("reason"), 255);
        long billId = Long.parseLong(String.valueOf(body.get("billId")));
        String refundStatus =
                payments.refundBill(
                        billId,
                        String.valueOf(body.getOrDefault("reason", "管理员退费")),
                        principal == null ? "admin" : principal.username());
        audit(principal, "ADMIN_REFUND", "bill:" + billId, "refund_status=" + refundStatus);
        return Result.ok(Map.of("billId", billId, "refundStatus", refundStatus));
    }
}
