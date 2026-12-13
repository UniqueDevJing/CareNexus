package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.controller.PatientController;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

/** P0 阶段一：演示边界（模拟充值/沙箱默认受控、签名防篡改重放）与自助确认收紧。 */
@SpringBootTest
class P0Stage1DemoBoundaryTest {
    private static final AtomicLong SOURCE = new AtomicLong(9_000_000L);

    @Autowired PaymentService payments;
    @Autowired PatientController patientController;
    @Autowired PreTriageService chat;
    @Autowired Db db;

    @AfterEach
    void resetDemoMode() {
        ReflectionTestUtils.setField(payments, "demoMode", false);
    }

    private void demo(boolean on) {
        ReflectionTestUtils.setField(payments, "demoMode", on);
    }

    private long newBill(String amount) {
        // 结算会回写 registration 状态，必须建真实挂号行，不能用假 source id
        long days = 600 + SOURCE.incrementAndGet() % 300;
        long registrationId = db.insert(
                "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                        + "VALUES(1,1,1,1,:date,'AM','AWAITING_PAYMENT','UNPAID')",
                Map.of("date", java.time.LocalDate.now().plusDays(days)));
        return payments.createRegistrationBill(registrationId, 1L, new BigDecimal(amount));
    }

    @Test
    void demoOffRejectsRechargeAndSandbox() {
        demo(false);
        BizException recharge = assertThrows(BizException.class,
                () -> payments.recharge(1L, new BigDecimal("10.00"), "patient"));
        assertEquals(403, recharge.getCode());
        long billId = newBill("10.00");
        BizException sandbox = assertThrows(BizException.class,
                () -> payments.createSandboxOrder(billId, 1L, "WECHAT"));
        assertEquals(403, sandbox.getCode());
        assertEquals(false, payments.getBalance(1L).get("demoMode"));
    }

    @Test
    void demoOnRechargeIsExplicitlySimulated() {
        demo(true);
        Map<String, Object> out = payments.recharge(1L, new BigDecimal("5.00"), "patient");
        assertEquals(true, out.get("simulated"));
        assertEquals(true, out.get("demoMode"));
        Map<String, Object> ledger = db.queryOne(
                "SELECT remark FROM balance_ledger WHERE patient_id=1 AND change_type='RECHARGE' ORDER BY id DESC LIMIT 1",
                Map.of());
        assertTrue(String.valueOf(ledger.get("remark")).contains("模拟充值"));
    }

    @Test
    void sandboxNotifyRejectsTamperedAmountExpiredAndReplay() {
        demo(true);
        long billId = newBill("12.50");
        Map<String, Object> order = payments.createSandboxOrder(billId, 1L, "ALIPAY");
        String tradeNo = String.valueOf(order.get("tradeNo"));
        String signature = String.valueOf(order.get("signature"));
        String nonce = String.valueOf(order.get("nonce"));
        long expiresAt = ((Number) order.get("expiresAt")).longValue();
        BigDecimal amount = new BigDecimal(String.valueOf(order.get("amount")));

        // 金额篡改：签名绑定金额，改金额即验签失败
        assertThrows(BizException.class, () -> payments.confirmSandboxNotify(
                billId, 1L, "ALIPAY", tradeNo, signature, amount.add(BigDecimal.ONE), expiresAt, nonce, "patient"));
        // 过期：过期时间在签名校验前拦截
        BizException expired = assertThrows(BizException.class, () -> payments.confirmSandboxNotify(
                billId, 1L, "ALIPAY", tradeNo, signature, amount,
                System.currentTimeMillis() / 1000 - 10, nonce, "patient"));
        assertTrue(expired.getMessage().contains("过期"));

        payments.confirmSandboxNotify(billId, 1L, "ALIPAY", tradeNo, signature, amount, expiresAt, nonce, "patient");
        // 重放同一回调不得重复入账
        assertThrows(BizException.class, () -> payments.confirmSandboxNotify(
                billId, 1L, "ALIPAY", tradeNo, signature, amount, expiresAt, nonce, "patient"));
        Map<String, Object> paid = db.queryOne(
                "SELECT COUNT(*) c FROM payment_record WHERE trade_no=:trade AND status='SUCCESS'",
                Map.of("trade", tradeNo));
        assertEquals(1, ((Number) paid.get("c")).intValue());
    }

    private long suggestion(String status, String urgency, double confidence, long deptId) {
        long session = chat.startSession(1L);
        long runId = db.insert("INSERT INTO agent_run (session_id, patient_id, status) VALUES (:s, 1, 'DONE')",
                Map.of("s", session));
        return db.insert("INSERT INTO triage_suggestion (run_id, session_id, patient_id, department_id, doctor_id, "
                        + "confidence, red_flag, status, urgency_level, manual_question) "
                        + "VALUES (:r, :s, 1, :dept, 1, :conf, 0, :status, :urgency, '请补充症状持续时间')",
                Map.of("r", runId, "s", session, "dept", deptId, "conf", confidence,
                        "status", status, "urgency", urgency));
    }

    private void selfConfirm(long sugId, long deptId) {
        patientController.selfConfirmTriage(
                new PatientController.SelfConfirmRequest(sugId, deptId, 1L),
                new AuthPrincipal(3L, "patient", "patient"));
    }

    @Test
    void selfConfirmRejectsOutOfBoundsCases() {
        assertEquals(403, assertThrows(BizException.class,
                () -> selfConfirm(suggestion("NEED_MORE_INFO", "ROUTINE", 0.70, 1L), 1L)).getCode());
        assertEquals(403, assertThrows(BizException.class,
                () -> selfConfirm(suggestion("PENDING", "URGENT_TODAY", 0.70, 1L), 1L)).getCode());
        assertEquals(403, assertThrows(BizException.class,
                () -> selfConfirm(suggestion("PENDING", "ROUTINE", 0.0, 1L), 1L)).getCode());
        // 任意改科室（非建议/备选科室）不得自助放行
        assertEquals(403, assertThrows(BizException.class,
                () -> selfConfirm(suggestion("PENDING", "ROUTINE", 0.70, 1L), 2L)).getCode());
    }

    @Test
    void selfConfirmKeepsManualQuestionAndRejectsAfterNurseReview() {
        long sugId = suggestion("PENDING", "ROUTINE", 0.70, 1L);
        selfConfirm(sugId, 1L);
        Map<String, Object> updated = db.queryOne(
                "SELECT status, manual_question FROM triage_suggestion WHERE id=:id", Map.of("id", sugId));
        assertEquals("CONFIRMED", updated.get("status"));
        assertEquals("请补充症状持续时间", updated.get("manual_question"));
        // 状态已被处理后再次自助确认必须被拒（并发以先到者为准）
        assertThrows(BizException.class, () -> selfConfirm(sugId, 1L));
    }
}
