package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import com.hospital.v2.service.PaymentService;
import com.hospital.v2.service.CareEpisodeService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Service-desk APIs: scheduling and registration state only, never clinical conclusions. */
@RestController
@RequestMapping("/api/frontdesk")
public class FrontdeskController {
    private final Db db;
    private final com.hospital.v2.service.CareEpisodeService episodes;
    private final PaymentService payments;
    private final com.hospital.v2.config.HospitalProps props;
    private final com.hospital.v2.service.WaitlistService waitlist;

    public FrontdeskController(Db db, com.hospital.v2.service.CareEpisodeService episodes,
                               PaymentService payments, com.hospital.v2.config.HospitalProps props,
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
        return Result.ok(db.query("SELECT r.id registration_id, r.work_date, r.period, r.status, r.payment_status, "
                + "e.status episode_status, "
                + "r.create_time, p.name patient_name, p.gender, p.age, dep.name department_name, doc.name doctor_name "
                + "FROM registration r LEFT JOIN patient_profile p ON p.id=r.patient_id "
                + "LEFT JOIN department dep ON dep.id=r.department_id LEFT JOIN doctor doc ON doc.id=r.doctor_id "
                + "LEFT JOIN triage_suggestion s ON s.id=r.suggestion_id "
                + "LEFT JOIN pre_triage_session ps ON ps.id=s.session_id "
                + "LEFT JOIN care_episode e ON e.id=ps.episode_id "
                + "ORDER BY CASE WHEN r.status IN ('CANCEL','CANCELLED') THEN 3 WHEN r.work_date<:today THEN 2 ELSE 0 END, "
                + "r.work_date, r.period, r.id DESC LIMIT 100", Map.of("today", today)));
    }

    @GetMapping("/schedule")
    public Result<?> schedule() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        List<Map<String, Object>> rows = db.query("SELECT s.id schedule_id, s.work_date, s.period, s.total_num, s.remain_num, s.status, "
                + "d.id doctor_id, d.name doctor_name, d.title, dep.id department_id, dep.name department_name "
                + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN department dep ON dep.id=s.department_id "
                + "WHERE s.work_date>=:today ORDER BY dep.id, d.id, s.work_date, s.period LIMIT 1000", Map.of("today", today));
        return Result.ok(ScheduleAvailabilityPolicy.filter(rows));
    }

    @GetMapping("/schedule/policy")
    public Result<?> schedulePolicy() {
        Map<String, Object> policy = new LinkedHashMap<>();
        policy.put("timezone", ScheduleAvailabilityPolicy.HOSPITAL_ZONE.getId());
        policy.put("windowDays", 7);
        policy.put("amCutoff", "12:00");
        policy.put("pmCutoff", "18:00");
        policy.put("defaultQuota", "24/20（热门 AM/PM）· 20/16（常规）");
        policy.put("maxElasticQuota", ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA);
        policy.put("autoSeedEnabled", props.getSchedule().isSeedDemo());
        policy.put("rules", List.of(
                "按供需热度差异化配额：呼吸/心内/消化/神内等高峰科室上午核定 24 号、下午 20 号；其余科室上午 20 号、下午 16 号。",
                "四级溢出疏导（如上午 50 人抢 20 号）：① 同日同科其他医生分流 → ② 引导同日/近 3 日下午错峰 → ③ 一键加入智能候补队列 → ④ 医生/服务台弹性加号（单时段上限 35 号）自动顺位唤醒候补。",
                "并发锁与截单门禁：当日 AM 12:00 / PM 18:00 自动截单；扣号采用 FOR UPDATE 行级悲观锁，退号立即回补余号并通知候补队列。",
                "突发停诊应急保护：医生端一键报备突发停诊后，自动锁定该班次并向服务台派发改约协调任务，保障已挂号患者不遗漏。"
        ));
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
    public Result<?> addQuota(@RequestParam long scheduleId,
                              @RequestParam(defaultValue = "5") int delta,
                              @AuthenticationPrincipal AuthPrincipal principal) {
        if (delta < 1 || delta > 10) throw new BizException("单次加号数量须在 1~10 之间");
        Map<String, Object> sched = db.queryOne(
                "SELECT id, department_id, work_date, period, total_num, remain_num, status "
                        + "FROM doctor_schedule WHERE id=:id FOR UPDATE",
                Map.of("id", scheduleId));
        if (sched == null) throw new BizException("排班记录不存在");
        int total = ((Number) sched.get("total_num")).intValue();
        int nextTotal = total + delta;
        if (nextTotal > ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA) {
            throw new BizException("单时段总号源已达安全上限 " + ScheduleAvailabilityPolicy.MAX_ELASTIC_TOTAL_QUOTA + "，请改为协调同科其他医生或错峰时段");
        }
        db.update("UPDATE doctor_schedule SET total_num=total_num+:d, remain_num=remain_num+:d, status=1 WHERE id=:id",
                Map.of("d", delta, "id", scheduleId));
        waitlist.promoteNextIfWaiting(((Number) sched.get("department_id")).longValue(),
                sched.get("work_date"), sched.get("period"));
        db.insert("INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of("op", principal == null ? "frontdesk" : principal.username(),
                        "act", "FRONTDESK_ADD_QUOTA", "tgt", "schedule:" + scheduleId,
                        "det", "弹性加号 +" + delta + "（调整后上限 " + nextTotal + "）"));
        return Result.ok(Map.of("scheduleId", scheduleId, "totalNum", nextTotal));
    }

    /**
     * 服务台补签：患者未在预约时段内操作时，由现场服务台核验到院后补记签到。
     * 不改写支付状态，也不允许把已取消/已完成的预约重新带回就医流程。
     */
    @PostMapping("/registration/check-in")
    @Transactional
    public Result<?> checkIn(@RequestParam long registrationId,
                             @AuthenticationPrincipal AuthPrincipal principal) {
        Map<String, Object> row = db.queryOne(
                "SELECT r.id, r.patient_id, r.payment_status, r.status, e.id episode_id, e.status episode_status "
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
            return Result.ok(Map.of("registrationId", registrationId, "episodeId", episodeId,
                    "status", episodeStatus, "idempotent", true));
        }
        episodes.advance(episodeId, CareEpisodeService.CHECKED_IN, "FRONTDESK_CHECK_IN",
                principal == null ? "frontdesk" : principal.role(),
                principal == null ? null : principal.userId(),
                "frontdesk-check-in:" + registrationId, "服务台核验到院并补记签到", principal);
        db.insert("INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", principal == null ? "frontdesk" : principal.username(),
                        "action", "FRONTDESK_CHECK_IN", "target", "registration:" + registrationId,
                        "detail", "服务台核验到院并补记签到"));
        return Result.ok(Map.of("registrationId", registrationId, "episodeId", episodeId,
                "status", CareEpisodeService.CHECKED_IN));
    }

    @PostMapping("/registration/cancel")
    @Transactional
    public Result<?> cancel(@RequestParam long registrationId,
                            @AuthenticationPrincipal AuthPrincipal principal) {
        // 与支付事务保持同一锁顺序：先锁账单，再锁挂号，避免取消与支付并发时互相等待。
        Map<String, Object> bill = db.queryOne("SELECT id, status FROM bill WHERE bill_type='REGISTRATION' AND source_id=:registration FOR UPDATE",
                Map.of("registration", registrationId));
        Map<String, Object> row = db.queryOne("SELECT id, schedule_id, status FROM registration WHERE id=:id FOR UPDATE",
                Map.of("id", registrationId));
        if (row == null) throw new BizException("预约申请不存在");
        String status = String.valueOf(row.get("status"));
        if ("DONE".equals(status)) throw new BizException("已完成就诊的预约不能取消");
        if ("CANCEL".equals(status) || "CANCELLED".equals(status) || "EXPIRED".equals(status)) {
            return Result.ok(Map.of("registrationId", registrationId, "status", status));
        }
        // 已支付挂号必须走统一退款事务，不能仅取消预约而留下已扣余额的 PAID 账单。
        String billStatus = bill == null ? "NONE" : String.valueOf(bill.get("status"));
        if ("PAID".equals(billStatus)) {
            payments.refundBill(((Number) bill.get("id")).longValue(), "服务台取消预约",
                    principal == null ? "frontdesk" : principal.username());
            billStatus = "REFUNDED";
        } else {
            int affected = db.update("UPDATE registration SET status='CANCELLED' WHERE id=:id "
                    + "AND status NOT IN ('DONE','CANCEL','CANCELLED','EXPIRED')", Map.of("id", registrationId));
            if (affected == 0) throw new BizException("预约状态已变化，请刷新后重试");
            db.update("UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id", Map.of("id", row.get("schedule_id")));
        }
        if ("UNPAID".equals(billStatus)) {
            db.update("UPDATE bill SET status='CANCELLED' WHERE id=:id AND status='UNPAID'", Map.of("id", bill.get("id")));
            billStatus = "CANCELLED";
        }
        if (row.get("schedule_id") != null) {
            Map<String, Object> schedInfo = db.queryOne(
                    "SELECT department_id, work_date, period FROM doctor_schedule WHERE id=:id",
                    Map.of("id", row.get("schedule_id")));
            if (schedInfo != null && schedInfo.get("department_id") instanceof Number deptNum) {
                waitlist.promoteNextIfWaiting(deptNum.longValue(), schedInfo.get("work_date"), schedInfo.get("period"));
            }
        }
        episodes.cancelForRegistration(registrationId, principal == null ? "frontdesk" : principal.role(),
                principal == null ? null : principal.userId());
        db.insert("INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", principal == null ? "frontdesk" : principal.username(),
                        "action", "FRONTDESK_CANCEL_REGISTRATION", "target", "registration:" + registrationId,
                        "detail", "取消预约申请并释放号源"));
        return Result.ok(Map.of("registrationId", registrationId, "status", "CANCELLED", "billStatus", billStatus));
    }
}
