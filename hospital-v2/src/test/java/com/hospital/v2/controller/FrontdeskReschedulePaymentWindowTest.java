package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.config.RegistrationExpiryScheduler;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.PaymentService;
import com.hospital.v2.service.PaymentWindow;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** R1 回归：前台改约待支付挂号后，支付窗口必须从改约时刻重新计时。 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:frontdesk_reschedule;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
class FrontdeskReschedulePaymentWindowTest {
    @Autowired FrontdeskController frontdesk;
    @Autowired Db db;
    @Autowired PaymentService payments;
    @Autowired PaymentWindow window;
    @Autowired RegistrationExpiryScheduler expiryScheduler;

    @Test
    void rescheduleAwaitingPaymentResetsWindowWithoutRewritingCreateTime() {
        LocalDate oldDate = LocalDate.now().plusDays(500);
        LocalDate newDate = oldDate.plusDays(1);
        long oldSchedule =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',5,4,1)",
                        Map.of("date", oldDate));
        long newSchedule =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',5,5,1)",
                        Map.of("date", newDate));
        long registrationId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status,create_time) "
                                + "VALUES(1,1,1,:schedule,:date,'AM','AWAITING_PAYMENT','UNPAID',DATEADD('MINUTE',-20,CURRENT_TIMESTAMP))",
                        Map.of("schedule", oldSchedule, "date", oldDate));
        long billId = payments.createRegistrationBill(registrationId, 1L, new BigDecimal("30.00"));
        LocalDateTime beforeDeadline =
                PaymentWindow.toLocalDateTime(
                        payments.getBillDetail(billId, 1L).get("payment_deadline"));
        assertNotNull(beforeDeadline);
        assertTrue(beforeDeadline.isBefore(window.now()), "前置条件：改约前原支付窗口已过期");

        frontdesk.reschedule(
                registrationId, newSchedule, new AuthPrincipal(1L, "frontdesk", "receptionist"));

        Map<String, Object> reg =
                db.queryOne(
                        "SELECT status, schedule_id, create_time, payment_started_at FROM registration WHERE id=:id",
                        Map.of("id", registrationId));
        assertEquals("AWAITING_PAYMENT", String.valueOf(reg.get("status")));
        assertEquals(newSchedule, ((Number) reg.get("schedule_id")).longValue());
        LocalDateTime created = PaymentWindow.toLocalDateTime(reg.get("create_time"));
        LocalDateTime started = PaymentWindow.toLocalDateTime(reg.get("payment_started_at"));
        assertNotNull(created);
        assertNotNull(started);
        assertTrue(created.isBefore(started), "改约仅重置支付计时起点，不改写挂号创建时间");

        LocalDateTime afterDeadline =
                PaymentWindow.toLocalDateTime(
                        payments.getBillDetail(billId, 1L).get("payment_deadline"));
        assertNotNull(afterDeadline);
        assertTrue(afterDeadline.isAfter(window.now()), "改约后账单支付截止应重新落在未来");

        assertEquals(
                5,
                ((Number)
                                db.queryOne(
                                                "SELECT remain_num FROM doctor_schedule WHERE id=:id",
                                                Map.of("id", oldSchedule))
                                        .get("remain_num"))
                        .intValue());
        assertEquals(
                4,
                ((Number)
                                db.queryOne(
                                                "SELECT remain_num FROM doctor_schedule WHERE id=:id",
                                                Map.of("id", newSchedule))
                                        .get("remain_num"))
                        .intValue());

        expiryScheduler.expireUnpaidRegistrations();
        assertEquals(
                "AWAITING_PAYMENT",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"),
                "重置窗口后过期扫描不得把刚改约的挂号作废");
        payments.payBill(billId, 1L, "BALANCE", "R1-RESCHEDULE-" + System.nanoTime(), "test");
        assertEquals(
                "PAID",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));
    }
}
