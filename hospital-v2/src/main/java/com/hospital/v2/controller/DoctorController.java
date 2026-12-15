package com.hospital.v2.controller;

import com.hospital.v2.common.Pagination;
import com.hospital.v2.common.Result;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.CurrentUserService;
import com.hospital.v2.service.AgentEvidenceService;
import com.hospital.v2.service.ClinicalOrderService;
import com.hospital.v2.service.ManualReviewService;
import com.hospital.v2.service.MedicalRecordService;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 医生端：门诊接诊（查看挂到自己名下的患者）+ 病历七段结构化书写（草稿/提交）。 */
@RestController
@RequestMapping("/api/doctor")
public class DoctorController {
    private final MedicalRecordService records;
    private final CurrentUserService currentUser;
    private final ClinicalOrderService orders;
    private final com.hospital.v2.service.CareEpisodeService episodes;
    private final ManualReviewService manualReviews;
    private final com.hospital.v2.dao.Db db;
    private final com.hospital.v2.service.WaitlistService waitlist;
    private final AgentEvidenceService evidenceService;

    public DoctorController(
            MedicalRecordService records,
            CurrentUserService currentUser,
            ClinicalOrderService orders,
            com.hospital.v2.service.CareEpisodeService episodes,
            ManualReviewService manualReviews,
            com.hospital.v2.dao.Db db,
            com.hospital.v2.service.WaitlistService waitlist,
            AgentEvidenceService evidenceService) {
        this.records = records;
        this.currentUser = currentUser;
        this.orders = orders;
        this.episodes = episodes;
        this.manualReviews = manualReviews;
        this.db = db;
        this.waitlist = waitlist;
        this.evidenceService = evidenceService;
    }

    /** v3 接诊台证据：仅当 run 归属当前医生时返回，避免跨医生越权读取。 */
    @GetMapping("/runs/{runId}/evidence")
    public Result<?> runEvidence(
            @PathVariable long runId, @AuthenticationPrincipal AuthPrincipal principal) {
        long doctorId = currentUser.doctorId(principal, null);
        Map<String, Object> owned =
                db.queryOne(
                        "SELECT id FROM agent_run WHERE id=:id AND final_doctor_id=:doc",
                        Map.of("id", runId, "doc", doctorId));
        if (owned == null) return Result.fail(403, "无权访问该运行记录");
        return Result.ok(evidenceService.evidence(runId));
    }

    /** Agent 临床接管队列：医生处理高风险、低置信度和信息冲突任务。 */
    @GetMapping("/agent-tasks")
    public Result<?> agentTasks(@AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(episodes.doctorTasks(currentUser.doctorId(principal, null)));
    }

    /** 医生确认智能体接管任务，统一复用临床复核状态与审计逻辑。 */
    @PostMapping("/agent-tasks/resolve")
    public Result<?> resolveAgentTask(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(manualReviews.resolve(body, principal));
    }

    /** 我的接诊列表：挂号 + 患者档案 + 病历状态。 */
    @GetMapping("/registrations")
    public Result<?> registrations(
            @RequestParam(required = false) Long doctorId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownDoctorId = currentUser.doctorId(principal, doctorId);
        return Result.ok(
                Pagination.requested(page, size)
                        ? records.doctorRegistrations(ownDoctorId, Pagination.of(page, size))
                        : records.doctorRegistrations(ownDoctorId));
    }

    /** 保存病历草稿（七段结构化，可反复编辑）。 */
    @PostMapping("/record/save")
    public Result<?> saveDraft(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Map<String, Object> safe = new java.util.LinkedHashMap<>(body);
        if (body.get("id") != null) {
            currentUser.assertDoctorOwnsRecord(
                    principal, Long.parseLong(String.valueOf(body.get("id"))));
        }
        safe.put(
                "doctor_id",
                currentUser.doctorId(
                        principal,
                        body.get("doctor_id") instanceof Number n ? n.longValue() : null));
        return Result.ok(Map.of("recordId", records.saveDraft(safe, principal.username())));
    }

    /** 提交病历：草稿 → SUBMITTED 锁定；同时把挂号置为 DONE（完成就诊）。 */
    @PostMapping("/record/submit")
    public Result<?> submit(
            @RequestParam long recordId,
            @RequestParam long registrationId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertDoctorOwnsRecord(principal, recordId);
        currentUser.assertDoctorOwnsRegistration(principal, registrationId);
        records.submit(recordId, registrationId, principal.username());
        return Result.ok();
    }

    /** 完成就诊（不写病历直接结诊）。 */
    @PostMapping("/registration/done")
    public Result<?> done(
            @RequestParam long registrationId, @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertDoctorOwnsRegistration(principal, registrationId);
        records.finishVisit(registrationId, principal.username());
        return Result.ok();
    }

    /** 病历详情。医生手上是挂号单，所以除病历号外也接受挂号单号定位。 */
    @GetMapping("/record")
    public Result<?> detail(
            @RequestParam(required = false) Long recordId,
            @RequestParam(required = false) Long registrationId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long id =
                recordId != null
                        ? recordId
                        : (registrationId == null
                                ? 0L
                                : java.util.Optional.ofNullable(
                                                records.recordIdByRegistration(registrationId))
                                        .orElse(0L));
        if (id <= 0) return Result.ok(Map.of());
        currentUser.assertDoctorOwnsRecord(principal, id);
        return Result.ok(records.detail(id));
    }

    /** 已提交病历不可覆盖，只能追加带原因和操作者的更正说明。 */
    @PostMapping("/record/amend")
    public Result<?> amend(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long recordId = Long.parseLong(String.valueOf(body.get("recordId")));
        currentUser.assertDoctorOwnsRecord(principal, recordId);
        return Result.ok(
                records.amend(
                        recordId,
                        String.valueOf(body.getOrDefault("reason", "")),
                        String.valueOf(body.getOrDefault("content", "")),
                        principal.username()));
    }

    @PostMapping("/exam-orders")
    public Result<?> createExam(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(
                orders.createExam(
                        body,
                        currentUser.doctorId(
                                principal,
                                body.get("doctorId") instanceof Number n ? n.longValue() : null)));
    }

    @PostMapping("/prescriptions")
    public Result<?> createPrescription(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(
                orders.createPrescription(
                        body,
                        currentUser.doctorId(
                                principal,
                                body.get("doctorId") instanceof Number n ? n.longValue() : null)));
    }

    @GetMapping("/exam-orders")
    public Result<?> examOrders(
            @RequestParam long registrationId, @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertDoctorOwnsRegistration(principal, registrationId);
        return Result.ok(orders.doctorExams(registrationId, currentUser.doctorId(principal, null)));
    }

    @GetMapping("/exam-catalog")
    public Result<?> examCatalog() {
        return Result.ok(orders.listExamCatalog());
    }

    @GetMapping("/drugs")
    public Result<?> searchDrugs(@RequestParam(required = false, defaultValue = "") String q) {
        String kw = "%" + q.trim().replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
        return Result.ok(
                db.query(
                        "SELECT id, code, name, ingredient, spec, unit, price FROM drug_catalog "
                                + "WHERE status='ACTIVE' AND (name LIKE :kw ESCAPE '!' OR ingredient LIKE :kw ESCAPE '!' OR code LIKE :kw ESCAPE '!') "
                                + "ORDER BY id LIMIT 30",
                        Map.of("kw", kw)));
    }

    @GetMapping("/prescriptions")
    public Result<?> prescriptions(
            @RequestParam long registrationId, @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertDoctorOwnsRegistration(principal, registrationId);
        return Result.ok(
                orders.doctorPrescriptions(registrationId, currentUser.doctorId(principal, null)));
    }

    /** 医生本人未来 7 日排班与同科同时段候补人数。 */
    @GetMapping("/schedules")
    public Result<?> mySchedules(@AuthenticationPrincipal AuthPrincipal principal) {
        long doctorId = currentUser.doctorId(principal, null);
        String today =
                java.time.LocalDate.now(
                                com.hospital.v2.service.ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                        .toString();
        return Result.ok(
                db.query(
                        "SELECT s.id, s.doctor_id, s.department_id, dep.name AS department_name, s.work_date, s.period, "
                                + "s.total_num, s.remain_num, s.status, "
                                + "(SELECT COUNT(*) FROM schedule_waitlist w WHERE w.department_id=s.department_id "
                                + " AND w.work_date=s.work_date AND w.period=s.period AND w.status='WAITING') AS waitlist_count "
                                + "FROM doctor_schedule s JOIN department dep ON dep.id=s.department_id "
                                + "WHERE s.doctor_id=:doc AND s.work_date>=:today ORDER BY s.work_date, s.period LIMIT 30",
                        Map.of("doc", doctorId, "today", today)));
    }

    /** 医生临诊加号（应对突发高峰，单时段上限 35 号，自动唤醒候补患者）。 */
    @PostMapping("/schedules/add-quota")
    @org.springframework.transaction.annotation.Transactional
    public Result<?> doctorAddQuota(
            @RequestParam long scheduleId,
            @RequestParam(defaultValue = "5") int delta,
            @AuthenticationPrincipal AuthPrincipal principal) {
        if (delta < 1 || delta > 5)
            throw new com.hospital.v2.common.BizException("医生单次加号数量为 1~5 号");
        long doctorId = currentUser.doctorId(principal, null);
        Map<String, Object> sched =
                db.queryOne(
                        "SELECT id, doctor_id, department_id, work_date, period, total_num FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", scheduleId));
        if (sched == null || ((Number) sched.get("doctor_id")).longValue() != doctorId) {
            throw new com.hospital.v2.common.BizException("仅可调整本人名下的排班号源");
        }
        int nextTotal = ((Number) sched.get("total_num")).intValue() + delta;
        if (nextTotal
                > com.hospital.v2.service.ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA) {
            throw new com.hospital.v2.common.BizException(
                    "已达单时段接诊安全上限 "
                            + com.hospital.v2.service.ScheduleAvailabilityPolicy
                                    .MAX_ELASTIC_TOTAL_QUOTA
                            + " 号");
        }
        db.update(
                "UPDATE doctor_schedule SET total_num=total_num+:d, remain_num=remain_num+:d, status=1 WHERE id=:id",
                Map.of("d", delta, "id", scheduleId));
        waitlist.promoteNextIfWaiting(
                ((Number) sched.get("department_id")).longValue(),
                sched.get("work_date"),
                sched.get("period"));
        return Result.ok(Map.of("scheduleId", scheduleId, "totalNum", nextTotal));
    }

    /** 医生突发停诊/请假：关闭该时段可约状态，并向门诊服务台派发已预约患者改约协调任务。 */
    @PostMapping("/schedules/suspend")
    @org.springframework.transaction.annotation.Transactional
    public Result<?> suspendSchedule(
            @RequestParam long scheduleId,
            @RequestParam(defaultValue = "医生临时急会诊/突发停诊") String reason,
            @AuthenticationPrincipal AuthPrincipal principal) {
        com.hospital.v2.common.InputValidation.maxLength("停诊原因", reason, 255);
        long doctorId = currentUser.doctorId(principal, null);
        Map<String, Object> sched =
                db.queryOne(
                        "SELECT id, doctor_id, department_id, work_date, period FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", scheduleId));
        if (sched == null || ((Number) sched.get("doctor_id")).longValue() != doctorId) {
            throw new com.hospital.v2.common.BizException("仅可操作本人名下的排班");
        }
        db.update("UPDATE doctor_schedule SET status=0 WHERE id=:id", Map.of("id", scheduleId));
        List<Map<String, Object>> affected =
                db.query(
                        "SELECT r.id AS registration_id, ps.episode_id, p.name AS patient_name "
                                + "FROM registration r "
                                + "LEFT JOIN patient_profile p ON p.id=r.patient_id "
                                + "LEFT JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "LEFT JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "WHERE r.schedule_id=:sid AND r.status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')",
                        Map.of("sid", scheduleId));
        int taskCount = 0;
        for (Map<String, Object> reg : affected) {
            if (reg.get("episode_id") instanceof Number ep) {
                db.insert(
                        "INSERT INTO agent_task(episode_id, task_type, status, priority, title, detail, assigned_role) "
                                + "VALUES (:ep, 'RESCHEDULE_COORDINATION', 'OPEN', 'HIGH', :title, :detail, 'RECEPTIONIST')",
                        Map.of(
                                "ep",
                                ep.longValue(),
                                "title",
                                "医生突发停诊协调改约 · " + reg.getOrDefault("patient_name", "患者"),
                                "detail",
                                "挂号单 #"
                                        + reg.get("registration_id")
                                        + "（"
                                        + sched.get("work_date")
                                        + " "
                                        + sched.get("period")
                                        + "）受停诊影响："
                                        + reason));
                taskCount++;
            }
        }
        return Result.ok(
                Map.of(
                        "scheduleId",
                        scheduleId,
                        "status",
                        0,
                        "affectedCount",
                        affected.size(),
                        "tasksCreated",
                        taskCount));
    }
}
