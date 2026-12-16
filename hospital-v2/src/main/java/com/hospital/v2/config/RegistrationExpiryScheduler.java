package com.hospital.v2.config;

import com.hospital.v2.dao.Db;
import com.hospital.v2.service.CareEpisodeService;
import com.hospital.v2.service.PaymentWindow;
import com.hospital.v2.service.WaitlistService;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 释放超过支付窗口仍未付款的预约申请。 这不是前端显示逻辑：状态、账单和号源必须在同一事务内一起过期，避免“看得到号但实际不能约”。 */
@Component
public class RegistrationExpiryScheduler {
    private final Db db;
    private final CareEpisodeService episodes;
    private final PaymentWindow window;
    private final WaitlistService waitlist;

    public RegistrationExpiryScheduler(
            Db db, PaymentWindow window, CareEpisodeService episodes, WaitlistService waitlist) {
        this.db = db;
        this.episodes = episodes;
        this.window = window;
        this.waitlist = waitlist;
    }

    @Scheduled(fixedDelayString = "${hospital.schedule.expiry-delay-ms:60000}")
    @Transactional
    public void expireUnpaidRegistrations() {
        LocalDateTime cutoff = window.now().minusMinutes(window.minutes());
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT id FROM registration "
                                + "WHERE status='AWAITING_PAYMENT' AND payment_status='UNPAID' "
                                + "AND COALESCE(payment_started_at, create_time)<:cutoff",
                        Map.of("cutoff", cutoff));
        for (Map<String, Object> row : rows) {
            long id = ((Number) row.get("id")).longValue();
            // 与支付/取消保持 bill -> registration 的锁顺序，避免跨表并发死锁。
            Map<String, Object> bill =
                    db.queryOne(
                            "SELECT id FROM bill WHERE bill_type='REGISTRATION' "
                                    + "AND source_id=:registration AND status='UNPAID' FOR UPDATE",
                            Map.of("registration", id));
            Map<String, Object> current =
                    db.queryOne(
                            "SELECT id, schedule_id, suggestion_id, department_id, work_date, period "
                                    + "FROM registration WHERE id=:id AND status='AWAITING_PAYMENT' AND payment_status='UNPAID' FOR UPDATE",
                            Map.of("id", id));
            if (current == null) continue;
            int updated =
                    db.update(
                            "UPDATE registration SET status='EXPIRED' WHERE id=:id "
                                    + "AND status='AWAITING_PAYMENT' AND payment_status='UNPAID'",
                            Map.of("id", id));
            if (updated == 0) continue;
            db.update(
                    "UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id",
                    Map.of("id", current.get("schedule_id")));
            if (current.get("department_id") instanceof Number dept) {
                waitlist.promoteNextIfWaiting(
                        dept.longValue(), current.get("work_date"), current.get("period"));
            }
            if (bill != null) {
                db.update(
                        "UPDATE bill SET status='CANCELLED' WHERE id=:id AND status='UNPAID'",
                        Map.of("id", bill.get("id")));
            }
            if (current.get("suggestion_id") instanceof Number suggestionId) {
                db.update(
                        "UPDATE triage_suggestion SET registered=0, status='CONFIRMED' "
                                + "WHERE id=:id AND status='REGISTERED'",
                        Map.of("id", suggestionId.longValue()));
            }
            episodes.onRegistrationExpired(id);
            db.insert(
                    "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                    Map.of(
                            "operator",
                            "registration-expiry",
                            "action",
                            "EXPIRE_UNPAID_REGISTRATION",
                            "target",
                            "registration:" + id,
                            "detail",
                            "支付窗口超时，预约作废并释放号源"));
        }
    }
}
