package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.dto.WriteRequests;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.CareEpisodeService;
import com.hospital.v2.service.PaymentService;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

/** Service-desk APIs: scheduling and registration state only, never clinical conclusions. */
@RestController
@Validated
@RequestMapping("/api/frontdesk")
public class FrontdeskController {
    private final Db db;
    private final com.hospital.v2.service.CareEpisodeService episodes;
    private final PaymentService payments;
    private final com.hospital.v2.config.HospitalProps props;
    private final com.hospital.v2.service.WaitlistService waitlist;

    public FrontdeskController(
            Db db,
            com.hospital.v2.service.CareEpisodeService episodes,
            PaymentService payments,
            com.hospital.v2.config.HospitalProps props,
            com.hospital.v2.service.WaitlistService waitlist) {
        this.db = db;
        this.episodes = episodes;
        this.payments = payments;
        this.props = props;
        this.waitlist = waitlist;
    }

    @GetMapping("/requests")
    public Result<?> requests() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        return Result.ok(
                db.query(
                        "SELECT r.id registration_id, r.work_date, r.period, r.status, r.payment_status, "
                                + "e.status episode_status, "
                                + "r.create_time, p.name patient_name, p.gender, p.age, dep.name department_name, doc.name doctor_name "
                                + "FROM registration r LEFT JOIN patient_profile p ON p.id=r.patient_id "
                                + "LEFT JOIN department dep ON dep.id=r.department_id LEFT JOIN doctor doc ON doc.id=r.doctor_id "
                                + "LEFT JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "LEFT JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "LEFT JOIN care_episode e ON e.id=ps.episode_id "
                                + "ORDER BY CASE WHEN r.status IN ('CANCEL','CANCELLED') THEN 3 WHEN r.work_date<:today THEN 2 ELSE 0 END, "
                                + "r.work_date, r.period, r.id DESC LIMIT 100",
                        Map.of("today", today)));
    }

    @GetMapping("/schedule")
    public Result<?> schedule() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        List<Map<String, Object>> rows =
                ScheduleAvailabilityPolicy.filter(
                        db.query(
                                "SELECT s.id schedule_id, s.work_date, s.period, s.total_num, s.remain_num, s.status, "
                                        + "d.id doctor_id, d.name doctor_name, d.title, dep.id department_id, dep.name department_name "
                                        + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN department dep ON dep.id=s.department_id "
                                        + "WHERE s.work_date>=:today ORDER BY dep.id, d.id, s.work_date, s.period LIMIT 1000",
                                Map.of("today", today)));
        for (Map<String, Object> row : rows) {
            int total = row.get("total_num") instanceof Number n ? n.intValue() : 20;
            int remain = row.get("remain_num") instanceof Number n ? n.intValue() : 0;
            row.put(
                    "time_slots",
                    ScheduleAvailabilityPolicy.splitTimeWindows(row.get("period"), total, remain));
        }
        return Result.ok(rows);
    }

    @GetMapping("/doctors")
    public Result<?> doctors() {
        return Result.ok(
                db.query(
                        "SELECT d.id, d.name, d.title, d.department_id, dep.name AS department_name "
                                + "FROM doctor d JOIN department dep ON dep.id=d.department_id ORDER BY dep.id, d.id",
                        Map.of()));
    }

    @GetMapping("/schedule/policy")
    public Result<?> schedulePolicy() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        Map<String, Object> liveStats =
                db.queryOne(
                        "SELECT COUNT(*) AS cnt, COALESCE(MIN(total_num), 20) AS min_q, COALESCE(MAX(total_num), 20) AS max_q, "
                                + "COALESCE(SUM(total_num), 0) AS total_q, COALESCE(SUM(remain_num), 0) AS remain_q "
                                + "FROM doctor_schedule WHERE work_date>=:today AND status=1",
                        Map.of("today", today));
        int minQ =
                liveStats != null && liveStats.get("min_q") instanceof Number n ? n.intValue() : 20;
        int maxQ =
                liveStats != null && liveStats.get("max_q") instanceof Number n ? n.intValue() : 20;
        String quotaRange =
                minQ == maxQ ? minQ + " 号 / 时段（支持分时段）" : minQ + "~" + maxQ + " 号 / 时段（含加号）";
        Map<String, Object> policy = new LinkedHashMap<>();
        policy.put("timezone", ScheduleAvailabilityPolicy.HOSPITAL_ZONE.getId());
        policy.put("windowDays", 7);
        policy.put("amCutoff", "12:00");
        policy.put("pmCutoff", "18:00");
        policy.put("defaultQuota", quotaRange);
        policy.put("liveTotalQuota", liveStats == null ? 0 : liveStats.get("total_q"));
        policy.put("liveRemainQuota", liveStats == null ? 0 : liveStats.get("remain_q"));
        policy.put("maxElasticQuota", ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA);
        policy.put("autoSeedEnabled", props.getSchedule().isSeedDemo());
        policy.put(
                "rules",
                List.of(
                        "分时段精细化放号：上午拆分为 08:00-09:00 / 09:00-10:00 / 10:00-11:00 / 11:00-12:00，下午拆分为 13:30-14:30 / 14:30-15:30 / 15:30-16:30 / 16:30-17:30，实时汇总与排班矩阵严格一致。",
                        "供需平衡与四级溢出：① 同日同科医生分流 → ② 引导下午错峰 → ③ 智能候补队列 → ④ 服务台/医生调增号源（上限 35）自动顺位唤醒候补。",
                        "服务台全权调度：支持随时编辑任意排班的总号源数、切换开放/停诊、临时增开班次，以及为已挂号患者办理跨时段/同科改约。",
                        "并发锁与截单门禁：当日 AM 12:00 / PM 18:00 自动截单；扣号采用 FOR UPDATE 行级悲观锁，退号立即回补余号并通知候补。"));
        return Result.ok(policy);
    }

    /** 各科室号源饱和度与候补积压汇总，用于服务台主动扩容与错峰引导。 */
    @GetMapping("/schedule/load")
    public Result<?> scheduleLoad() {
        return Result.ok(waitlist.departmentLoadSummary());
    }

    /** 弹性加号：服务台应对早/午高峰积压，单时段安全上限 MAX_ELASTIC_TOTAL_QUOTA（35 号）。 */
    @PostMapping("/schedule/add-quota")
    @Transactional
    public Result<?> addQuota(
            @RequestParam @Positive(message = "排班编号无效") long scheduleId,
            @RequestParam(defaultValue = "5")
                    @Min(value = 1, message = "单次加号数量须在 1~10 之间")
                    @Max(value = 10, message = "单次加号数量须在 1~10 之间")
                    int delta,
            @AuthenticationPrincipal AuthPrincipal principal) {
        if (delta < 1 || delta > 10) throw new BizException("单次加号数量须在 1~10 之间");
        Map<String, Object> sched =
                db.queryOne(
                        "SELECT id, department_id, work_date, period, total_num, remain_num, status "
                                + "FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", scheduleId));
        if (sched == null) throw new BizException("排班记录不存在");
        int total = ((Number) sched.get("total_num")).intValue();
        int nextTotal = total + delta;
        if (nextTotal > ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA) {
            throw new BizException(
                    "单时段总号源已达安全上限 "
                            + ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA
                            + "，请改为协调同科其他医生或错峰时段");
        }
        db.update(
                "UPDATE doctor_schedule SET total_num=total_num+:d, remain_num=remain_num+:d, status=1 WHERE id=:id",
                Map.of("d", delta, "id", scheduleId));
        waitlist.promoteNextIfWaiting(
                ((Number) sched.get("department_id")).longValue(),
                sched.get("work_date"),
                sched.get("period"));
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of(
                        "op",
                        principal == null ? "frontdesk" : principal.username(),
                        "act",
                        "FRONTDESK_ADD_QUOTA",
                        "tgt",
                        "schedule:" + scheduleId,
                        "det",
                        "弹性加号 +" + delta + "（调整后上限 " + nextTotal + "）"));
        return Result.ok(Map.of("scheduleId", scheduleId, "totalNum", nextTotal));
    }

    /** 服务台直接编辑排班总号源与出诊状态（开放/停诊）。 */
    @PostMapping("/schedule/update")
    @Transactional
    public Result<?> updateSchedule(
            @Valid @RequestBody WriteRequests.UpdateSchedule body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long scheduleId = body.scheduleId();
        int totalNum = body.totalNum();
        int status = body.status() == null ? 1 : body.status();
        if (totalNum < 1 || totalNum > ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA) {
            throw new BizException(
                    "总号源数须在 1~" + ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA + " 之间");
        }
        Map<String, Object> sched =
                db.queryOne(
                        "SELECT id, department_id, work_date, period, total_num, remain_num FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", scheduleId));
        if (sched == null) throw new BizException("排班记录不存在");
        int oldTotal = ((Number) sched.get("total_num")).intValue();
        int oldRemain = ((Number) sched.get("remain_num")).intValue();
        int booked = Math.max(0, oldTotal - oldRemain);
        if (totalNum < booked) {
            throw new BizException("该时段已预约 " + booked + " 人，总号源不能小于已预约人数");
        }
        int newRemain = totalNum - booked;
        db.update(
                "UPDATE doctor_schedule SET total_num=:t, remain_num=:r, status=:s WHERE id=:id",
                Map.of("t", totalNum, "r", newRemain, "s", status == 0 ? 0 : 1, "id", scheduleId));
        if (status == 1 && newRemain > oldRemain) {
            waitlist.promoteNextIfWaiting(
                    ((Number) sched.get("department_id")).longValue(),
                    sched.get("work_date"),
                    sched.get("period"));
        }
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of(
                        "op",
                        principal == null ? "frontdesk" : principal.username(),
                        "act",
                        "FRONTDESK_UPDATE_SCHEDULE",
                        "tgt",
                        "schedule:" + scheduleId,
                        "det",
                        "调整排班：总号源="
                                + totalNum
                                + "，余号="
                                + newRemain
                                + "，状态="
                                + (status == 0 ? "停诊" : "开放")));
        return Result.ok(
                Map.of(
                        "scheduleId",
                        scheduleId,
                        "totalNum",
                        totalNum,
                        "remainNum",
                        newRemain,
                        "status",
                        status == 0 ? 0 : 1));
    }

    /** 服务台为医生新增临时排班（或覆盖已有空班次）。 */
    @PostMapping("/schedule/create")
    @Transactional
    public Result<?> createSchedule(
            @Valid @RequestBody WriteRequests.CreateSchedule body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long doctorId = body.doctorId();
        String workDate = body.workDate();
        String period =
                (body.period() == null ? "AM" : body.period()).toUpperCase(java.util.Locale.ROOT);
        int totalNum = body.totalNum() == null ? 20 : body.totalNum();
        if (!List.of("AM", "PM").contains(period)) throw new BizException("时段仅支持 AM 或 PM");
        if (totalNum < 1 || totalNum > ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA) {
            throw new BizException(
                    "号源数须在 1~" + ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA + " 之间");
        }
        if (!ScheduleAvailabilityPolicy.isBookable(workDate, period)) {
            throw new BizException("不能创建已过截单时间的历史排班");
        }
        Map<String, Object> doc =
                db.queryOne(
                        "SELECT id, department_id, name FROM doctor WHERE id=:id",
                        Map.of("id", doctorId));
        if (doc == null) throw new BizException("医生不存在");
        long deptId = ((Number) doc.get("department_id")).longValue();
        Map<String, Object> existing =
                db.queryOne(
                        "SELECT id FROM doctor_schedule WHERE doctor_id=:doc AND work_date=:date AND period=:period",
                        Map.of("doc", doctorId, "date", workDate, "period", period));
        if (existing != null)
            throw new BizException("该医生在 " + workDate + " " + period + " 已有排班，请直接编辑原排班");
        long id =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                + "VALUES (:doc, :dept, :date, :period, :t, :t, 1)",
                        Map.of(
                                "doc", doctorId, "dept", deptId, "date", workDate, "period", period,
                                "t", totalNum));
        waitlist.promoteNextIfWaiting(deptId, workDate, period);
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of(
                        "op",
                        principal == null ? "frontdesk" : principal.username(),
                        "act",
                        "FRONTDESK_CREATE_SCHEDULE",
                        "tgt",
                        "schedule:" + id,
                        "det",
                        "新增排班："
                                + doc.get("name")
                                + " "
                                + workDate
                                + " "
                                + period
                                + "（"
                                + totalNum
                                + "号）"));
        return Result.ok(Map.of("scheduleId", id));
    }

    /** 服务台为患者改约换号（原子释放旧号源并锁定新号源）。 */
    @PostMapping("/registration/reschedule")
    @Transactional
    public Result<?> reschedule(
            @RequestParam @Positive(message = "挂号单编号无效") long registrationId,
            @RequestParam @Positive(message = "目标排班编号无效") long targetScheduleId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        // 锁顺序统一为 bill -> registration -> target schedule，避免与支付/退费/取消并发死锁。
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id, status, amount FROM bill WHERE bill_type='REGISTRATION' AND source_id=:registration FOR UPDATE",
                        Map.of("registration", registrationId));
        Map<String, Object> reg =
                db.queryOne(
                        "SELECT id, patient_id, schedule_id, suggestion_id, department_id, work_date, period, status FROM registration WHERE id=:id FOR UPDATE",
                        Map.of("id", registrationId));
        if (reg == null) throw new BizException("挂号单不存在");
        String status = String.valueOf(reg.get("status"));
        if (!List.of("AWAITING_PAYMENT", "PAID").contains(status)) {
            throw new BizException("仅待支付或已预约待签到状态可改约");
        }
        if (reg.get("schedule_id") != null
                && ((Number) reg.get("schedule_id")).longValue() == targetScheduleId) {
            throw new BizException("目标排班与当前排班相同，无需改约");
        }
        Map<String, Object> target =
                db.queryOne(
                        "SELECT id, doctor_id, department_id, work_date, period, remain_num, status FROM doctor_schedule WHERE id=:id FOR UPDATE",
                        Map.of("id", targetScheduleId));
        if (target == null
                || ((Number) target.get("status")).intValue() != 1
                || ((Number) target.get("remain_num")).intValue() <= 0
                || !ScheduleAvailabilityPolicy.isBookable(
                        target.get("work_date"), target.get("period"))) {
            throw new BizException("目标排班已停诊、满号或已过截止时间");
        }
        if (!String.valueOf(reg.get("department_id"))
                .equals(String.valueOf(target.get("department_id")))) {
            throw new BizException("改约仅支持同科室换号，跨科室请先退号后重新分诊挂号");
        }
        Map<String, Object> duplicate =
                db.queryOne(
                        "SELECT id FROM registration WHERE patient_id=:patient AND work_date=:wd AND period=:p "
                                + "AND id<>:id AND status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN') LIMIT 1",
                        Map.of(
                                "patient", reg.get("patient_id"),
                                "wd", target.get("work_date"),
                                "p", target.get("period"),
                                "id", registrationId));
        if (duplicate != null) throw new BizException("该患者在同一就诊时段已有有效预约，不能重复改约");
        Map<String, Object> targetDoctor =
                db.queryOne(
                        "SELECT registration_fee FROM doctor WHERE id=:id",
                        Map.of("id", target.get("doctor_id")));
        java.math.BigDecimal targetFee =
                targetDoctor == null || targetDoctor.get("registration_fee") == null
                        ? new java.math.BigDecimal("30.00")
                        : new java.math.BigDecimal(
                                String.valueOf(targetDoctor.get("registration_fee")));
        if (bill != null) {
            String billStatus = String.valueOf(bill.get("status"));
            if ("UNPAID".equals(billStatus)) {
                db.update(
                        "UPDATE bill SET amount=:amount WHERE id=:id AND status='UNPAID'",
                        Map.of("amount", targetFee, "id", bill.get("id")));
            } else if ("PAID".equals(billStatus)) {
                java.math.BigDecimal currentFee =
                        new java.math.BigDecimal(String.valueOf(bill.get("amount")));
                if (currentFee.compareTo(targetFee) != 0) {
                    throw new BizException("目标医生挂号费与原号不同，请先退号后重新挂号");
                }
            }
        }
        int dec =
                db.update(
                        "UPDATE doctor_schedule SET remain_num=remain_num-1 WHERE id=:id AND remain_num>0 AND status=1",
                        Map.of("id", targetScheduleId));
        if (dec == 0) throw new BizException("目标排班余号不足，请重新选择");
        if (reg.get("schedule_id") != null) {
            long oldSchedId = ((Number) reg.get("schedule_id")).longValue();
            db.update(
                    "UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id",
                    Map.of("id", oldSchedId));
            waitlist.promoteNextIfWaiting(
                    ((Number) reg.get("department_id")).longValue(),
                    reg.get("work_date"),
                    reg.get("period"));
        }
        String paymentReset =
                "AWAITING_PAYMENT".equals(status) ? ", payment_started_at=CURRENT_TIMESTAMP" : "";
        db.update(
                "UPDATE registration SET department_id=:dept, doctor_id=:doc, schedule_id=:sid, work_date=:wd, period=:p"
                        + paymentReset
                        + " WHERE id=:id",
                Map.of(
                        "dept",
                        target.get("department_id"),
                        "doc",
                        target.get("doctor_id"),
                        "sid",
                        targetScheduleId,
                        "wd",
                        target.get("work_date"),
                        "p",
                        target.get("period"),
                        "id",
                        registrationId));
        if (reg.get("suggestion_id") instanceof Number suggestionId) {
            db.update(
                    "UPDATE triage_suggestion SET department_id=:dept, doctor_id=:doc WHERE id=:id",
                    Map.of(
                            "dept", target.get("department_id"),
                            "doc", target.get("doctor_id"),
                            "id", suggestionId.longValue()));
        }
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of(
                        "op",
                        principal == null ? "frontdesk" : principal.username(),
                        "act",
                        "FRONTDESK_RESCHEDULE",
                        "tgt",
                        "registration:" + registrationId,
                        "det",
                        "改约至排班 #"
                                + targetScheduleId
                                + "（"
                                + target.get("work_date")
                                + " "
                                + target.get("period")
                                + "）"));
        return Result.ok(
                Map.of("registrationId", registrationId, "targetScheduleId", targetScheduleId));
    }

    /** 服务台补签：患者未在预约时段内操作时，由现场服务台核验到院后补记签到。 不改写支付状态，也不允许把已取消/已完成的预约重新带回就医流程。 */
    @PostMapping("/registration/check-in")
    @Transactional
    public Result<?> checkIn(
            @RequestParam @Positive(message = "挂号单编号无效") long registrationId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT r.id, r.patient_id, r.payment_status, r.status, r.work_date, r.period, "
                                + "e.id episode_id, e.status episode_status "
                                + "FROM registration r JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id "
                                + "WHERE r.id=:registration FOR UPDATE",
                        Map.of("registration", registrationId));
        if (row == null) throw new BizException("预约不存在或未绑定就医事件");
        if (!"PAID".equals(String.valueOf(row.get("payment_status")))) {
            throw new BizException("请先完成挂号缴费后再签到");
        }
        String registrationStatus = String.valueOf(row.get("status"));
        if (List.of("DONE", "CANCEL", "CANCELLED", "EXPIRED").contains(registrationStatus)) {
            throw new BizException("当前预约已结束或取消，不能补签");
        }
        long episodeId = ((Number) row.get("episode_id")).longValue();
        String episodeStatus = String.valueOf(row.get("episode_status"));
        if (CareEpisodeService.CHECKED_IN.equals(episodeStatus)
                || CareEpisodeService.WAITING_DOCTOR.equals(episodeStatus)) {
            db.update(
                    "UPDATE registration SET status='CHECKED_IN' WHERE id=:id AND status='PAID'",
                    Map.of("id", registrationId));
            return Result.ok(
                    Map.of(
                            "registrationId",
                            registrationId,
                            "episodeId",
                            episodeId,
                            "status",
                            episodeStatus,
                            "idempotent",
                            true));
        }
        if (!"PAID".equals(registrationStatus)) {
            throw new BizException("当前预约状态不可补签：" + registrationStatus);
        }
        if (!ScheduleAvailabilityPolicy.isCheckInOpen(row.get("work_date"), row.get("period"))) {
            throw new BizException("服务台补签仅限预约当日且在该时段结束前办理，请改约或退号后重新预约");
        }
        episodes.advance(
                episodeId,
                CareEpisodeService.CHECKED_IN,
                "FRONTDESK_CHECK_IN",
                principal == null ? "frontdesk" : principal.role(),
                principal == null ? null : principal.userId(),
                "frontdesk-check-in:" + registrationId,
                "服务台核验到院并补记签到",
                principal);
        // 签到同步推进 registration，与 episode 保持单一事实口径；已签到不可取消。
        int regUpdated =
                db.update(
                        "UPDATE registration SET status='CHECKED_IN' WHERE id=:id AND status='PAID'",
                        Map.of("id", registrationId));
        if (regUpdated == 0) throw new BizException("挂号状态已变化，请刷新后重试");
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        principal == null ? "frontdesk" : principal.username(),
                        "action",
                        "FRONTDESK_CHECK_IN",
                        "target",
                        "registration:" + registrationId,
                        "detail",
                        "服务台核验到院并补记签到"));
        return Result.ok(
                Map.of(
                        "registrationId",
                        registrationId,
                        "episodeId",
                        episodeId,
                        "status",
                        CareEpisodeService.CHECKED_IN));
    }

    @PostMapping("/registration/cancel")
    @Transactional
    public Result<?> cancel(
            @RequestParam @Positive(message = "挂号单编号无效") long registrationId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        // 与支付事务保持同一锁顺序：先锁账单，再锁挂号，避免取消与支付并发时互相等待。
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id, status FROM bill WHERE bill_type='REGISTRATION' AND source_id=:registration FOR UPDATE",
                        Map.of("registration", registrationId));
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id, schedule_id, suggestion_id, status FROM registration WHERE id=:id FOR UPDATE",
                        Map.of("id", registrationId));
        if (row == null) throw new BizException("预约申请不存在");
        String status = String.valueOf(row.get("status"));
        if ("DONE".equals(status)) throw new BizException("已完成就诊的预约不能取消");
        if ("CHECKED_IN".equals(status)) throw new BizException("患者已到院签到，不能取消预约");
        if ("CANCEL".equals(status) || "CANCELLED".equals(status) || "EXPIRED".equals(status)) {
            return Result.ok(Map.of("registrationId", registrationId, "status", status));
        }
        // 已支付挂号必须走统一退款事务，不能仅取消预约而留下已扣余额的 PAID 账单。
        String billStatus = bill == null ? "NONE" : String.valueOf(bill.get("status"));
        if ("PAID".equals(billStatus)) {
            billStatus =
                    payments.refundBill(
                            ((Number) bill.get("id")).longValue(),
                            "服务台取消预约",
                            principal == null ? "frontdesk" : principal.username());
        } else {
            int affected =
                    db.update(
                            "UPDATE registration SET status='CANCELLED' WHERE id=:id "
                                    + "AND status NOT IN ('DONE','CANCEL','CANCELLED','EXPIRED')",
                            Map.of("id", registrationId));
            if (affected == 0) throw new BizException("预约状态已变化，请刷新后重试");
            db.update(
                    "UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id",
                    Map.of("id", row.get("schedule_id")));
        }
        if ("UNPAID".equals(billStatus)) {
            db.update(
                    "UPDATE bill SET status='CANCELLED' WHERE id=:id AND status='UNPAID'",
                    Map.of("id", bill.get("id")));
            billStatus = "CANCELLED";
        }
        if (row.get("suggestion_id") instanceof Number suggestionId) {
            db.update(
                    "UPDATE triage_suggestion SET registered=0, status='CONFIRMED' "
                            + "WHERE id=:id AND status='REGISTERED'",
                    Map.of("id", suggestionId.longValue()));
        }
        if (row.get("schedule_id") != null) {
            Map<String, Object> schedInfo =
                    db.queryOne(
                            "SELECT department_id, work_date, period FROM doctor_schedule WHERE id=:id",
                            Map.of("id", row.get("schedule_id")));
            if (schedInfo != null && schedInfo.get("department_id") instanceof Number deptNum) {
                waitlist.promoteNextIfWaiting(
                        deptNum.longValue(), schedInfo.get("work_date"), schedInfo.get("period"));
            }
        }
        episodes.cancelForRegistration(
                registrationId,
                principal == null ? "frontdesk" : principal.role(),
                principal == null ? null : principal.userId());
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        principal == null ? "frontdesk" : principal.username(),
                        "action",
                        "FRONTDESK_CANCEL_REGISTRATION",
                        "target",
                        "registration:" + registrationId,
                        "detail",
                        "取消预约申请并释放号源"));
        return Result.ok(
                Map.of(
                        "registrationId",
                        registrationId,
                        "status",
                        "CANCELLED",
                        "billStatus",
                        billStatus));
    }
}
