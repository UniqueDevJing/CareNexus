package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import com.hospital.v2.service.PaymentService;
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

    public FrontdeskController(Db db, com.hospital.v2.service.CareEpisodeService episodes, PaymentService payments) {
        this.db = db;
        this.episodes = episodes;
        this.payments = payments;
    }

    @GetMapping("/requests")
    public Result<?> requests() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        return Result.ok(db.query("SELECT r.id registration_id, r.work_date, r.period, r.status, r.payment_status, "
                + "r.create_time, p.name patient_name, p.gender, p.age, dep.name department_name, doc.name doctor_name "
                + "FROM registration r LEFT JOIN patient_profile p ON p.id=r.patient_id "
                + "LEFT JOIN department dep ON dep.id=r.department_id LEFT JOIN doctor doc ON doc.id=r.doctor_id "
                + "ORDER BY CASE WHEN r.status IN ('CANCEL','CANCELLED') THEN 3 WHEN r.work_date<:today THEN 2 ELSE 0 END, "
                + "r.work_date, r.period, r.id DESC LIMIT 100", Map.of("today", today)));
    }

    @GetMapping("/schedule")
    public Result<?> schedule() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        List<Map<String, Object>> rows = db.query("SELECT s.id schedule_id, s.work_date, s.period, s.total_num, s.remain_num, s.status, "
                + "d.id doctor_id, d.name doctor_name, d.title, dep.name department_name "
                + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN department dep ON dep.id=s.department_id "
                + "WHERE s.work_date>=:today ORDER BY s.work_date, s.period, dep.id LIMIT 120", Map.of("today", today));
        return Result.ok(ScheduleAvailabilityPolicy.filter(rows));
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
            payments.refundBill(((Number) bill.get("id")).longValue(), "服务台取消预约");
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
        episodes.cancelForRegistration(registrationId, principal == null ? "frontdesk" : principal.role(),
                principal == null ? null : principal.userId());
        db.insert("INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", principal == null ? "frontdesk" : principal.username(),
                        "action", "FRONTDESK_CANCEL_REGISTRATION", "target", "registration:" + registrationId,
                        "detail", "取消预约申请并释放号源"));
        return Result.ok(Map.of("registrationId", registrationId, "status", "CANCELLED", "billStatus", billStatus));
    }
}
