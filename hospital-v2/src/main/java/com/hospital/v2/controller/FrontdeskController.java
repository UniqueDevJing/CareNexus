package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/** Service-desk APIs: scheduling and registration state only, never clinical conclusions. */
@RestController
@RequestMapping("/api/frontdesk")
public class FrontdeskController {
    private final Db db;

    public FrontdeskController(Db db) { this.db = db; }

    @GetMapping("/requests")
    public Result<?> requests() {
        return Result.ok(db.query("SELECT r.id registration_id, r.work_date, r.period, r.status, r.payment_status, "
                + "r.create_time, p.name patient_name, p.gender, p.age, dep.name department_name, doc.name doctor_name "
                + "FROM registration r LEFT JOIN patient_profile p ON p.id=r.patient_id "
                + "LEFT JOIN department dep ON dep.id=r.department_id LEFT JOIN doctor doc ON doc.id=r.doctor_id "
                + "ORDER BY CASE WHEN r.status='CANCEL' THEN 3 WHEN r.work_date<CURRENT_DATE THEN 2 ELSE 0 END, "
                + "r.work_date, r.period, r.id DESC LIMIT 100", Map.of()));
    }

    @GetMapping("/schedule")
    public Result<?> schedule() {
        return Result.ok(db.query("SELECT s.id schedule_id, s.work_date, s.period, s.total_num, s.remain_num, s.status, "
                + "d.id doctor_id, d.name doctor_name, d.title, dep.name department_name "
                + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN department dep ON dep.id=s.department_id "
                + "WHERE s.work_date>=CURRENT_DATE ORDER BY s.work_date, s.period, dep.id LIMIT 120", Map.of()));
    }

    @PostMapping("/registration/cancel")
    @Transactional
    public Result<?> cancel(@RequestParam long registrationId,
                            @AuthenticationPrincipal AuthPrincipal principal) {
        Map<String, Object> row = db.queryOne("SELECT id, schedule_id, status FROM registration WHERE id=:id FOR UPDATE",
                Map.of("id", registrationId));
        if (row == null) throw new BizException("预约申请不存在");
        String status = String.valueOf(row.get("status"));
        if ("DONE".equals(status)) throw new BizException("已完成就诊的预约不能取消");
        if ("CANCEL".equals(status)) return Result.ok(Map.of("registrationId", registrationId, "status", "CANCEL"));
        db.update("UPDATE registration SET status='CANCEL' WHERE id=:id AND status<>'DONE'", Map.of("id", registrationId));
        db.update("UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id", Map.of("id", row.get("schedule_id")));
        db.insert("INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", principal == null ? "frontdesk" : principal.username(),
                        "action", "FRONTDESK_CANCEL_REGISTRATION", "target", "registration:" + registrationId,
                        "detail", "取消预约申请并释放号源"));
        return Result.ok(Map.of("registrationId", registrationId, "status", "CANCEL"));
    }
}
