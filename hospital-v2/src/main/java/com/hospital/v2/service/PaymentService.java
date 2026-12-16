package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.dao.Db;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 账单与支付结算：只把“已落账”的资金变化标记为成功，余额扣减、流水和业务状态在同一事务内完成。 外部微信/支付宝/医保提供 HMAC-SHA256 验签沙箱模拟网关；直连 payBill
 * 仍拒绝未验签的第三方渠道。
 */
@Service
public class PaymentService {
    private static final List<String> CHANNELS =
            List.of("CASH", "WECHAT", "ALIPAY", "CARD", "BALANCE", "MEDICAL_INSURANCE");
    private static final List<String> SANDBOX_CHANNELS =
            List.of("WECHAT", "ALIPAY", "MEDICAL_INSURANCE");
    private static final byte[] EPHEMERAL_SANDBOX_KEY = generateEphemeralKey();
    private final Db db;
    private final CareEpisodeService episodes;
    private final PaymentWindow window;
    private final WaitlistService waitlist;

    @Autowired(required = false)
    private Environment environment;

    @Value("${hospital.payment.sandbox-hmac-key:}")
    private String configuredSandboxKey = "";

    /** 显式演示开关：模拟充值与模拟支付沙箱只在演示环境可用，默认关闭。 */
    @Value("${hospital.demo-mode:false}")
    private boolean demoMode = false;

    @Value("${hospital.environment:local}")
    private String environmentName = "local";

    /** 已消费的沙箱 nonce（防重放）；跨重启由 payment_record.trade_no 查重兜底。 */
    private final ConcurrentHashMap<String, Long> consumedNonces = new ConcurrentHashMap<>();

    private static final long SANDBOX_TTL_SECONDS = 300;

    private static byte[] generateEphemeralKey() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return bytes;
    }

    public PaymentService(
            Db db, PaymentWindow window, CareEpisodeService episodes, WaitlistService waitlist) {
        this.db = db;
        this.episodes = episodes;
        this.window = window;
        this.waitlist = waitlist;
    }

    @Transactional
    public long createRegistrationBill(long registrationId, long patientId, BigDecimal amount) {
        return createBill("REGISTRATION", registrationId, patientId, amount, "门诊挂号费");
    }

    @Transactional
    public long createExaminationBill(long orderId, long patientId, BigDecimal amount) {
        return createBill("EXAMINATION", orderId, patientId, amount, "检查检验费用");
    }

    @Transactional
    public long createPrescriptionBill(long prescriptionId, long patientId, BigDecimal amount) {
        return createBill("PRESCRIPTION", prescriptionId, patientId, amount, "处方费用");
    }

    private long createBill(
            String type, long sourceId, long patientId, BigDecimal amount, String description) {
        requireAmount(amount);
        Map<String, Object> existing =
                db.queryOne(
                        "SELECT id FROM bill WHERE bill_type=:type AND source_id=:source AND patient_id=:patient",
                        Map.of("type", type, "source", sourceId, "patient", patientId));
        if (existing != null) return ((Number) existing.get("id")).longValue();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("patient", patientId);
        p.put("type", type);
        p.put("source", sourceId);
        p.put("amount", amount);
        p.put("description", description);
        return db.insert(
                "INSERT INTO bill (patient_id,bill_type,source_id,amount,status,description) "
                        + "VALUES (:patient,:type,:source,:amount,'UNPAID',:description)",
                p);
    }

    @Transactional
    public void payBill(long billId, long patientId, String channel, String tradeNo) {
        payBill(billId, patientId, channel, tradeNo, "patient:" + patientId);
    }

    @Transactional
    public void payBill(
            long billId, long patientId, String channel, String tradeNo, String operator) {
        String method = text(channel).toUpperCase(Locale.ROOT);
        if (!CHANNELS.contains(method)) throw new BizException("不支持的支付渠道");
        if (!"BALANCE".equals(method)) throw new BizException("当前仅支持账户余额支付，第三方支付尚未接入验签回调");

        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id,patient_id,bill_type,source_id,amount,status FROM bill "
                                + "WHERE id=:id AND patient_id=:patient FOR UPDATE",
                        Map.of("id", billId, "patient", patientId));
        if (bill == null) throw new BizException("账单不存在或不属于当前患者");
        if (!"UNPAID".equals(String.valueOf(bill.get("status")))) {
            throw new BizException("账单当前不可支付");
        }
        assertRegistrationPayable(bill, patientId, true);
        BigDecimal amount = decimal(bill.get("amount"));
        if (amount.signum() <= 0) throw new BizException("账单金额无效");

        if ("BALANCE".equals(method)) {
            Map<String, Object> wallet =
                    db.queryOne(
                            "SELECT balance FROM patient_profile WHERE id=:patient FOR UPDATE",
                            Map.of("patient", patientId));
            if (wallet == null) throw new BizException("患者账户不存在");
            BigDecimal balance = decimal(wallet.get("balance"));
            if (balance.compareTo(amount) < 0) throw new BizException("账户余额不足，请更换支付方式");
            BigDecimal after = balance.subtract(amount);
            int updated =
                    db.update(
                            "UPDATE patient_profile SET balance=:balance WHERE id=:patient AND balance>=:amount",
                            Map.of("balance", after, "patient", patientId, "amount", amount));
            if (updated == 0) throw new BizException("余额已发生变化，请刷新后重试");
            db.insert(
                    "INSERT INTO balance_ledger (patient_id,change_type,amount,balance_after,ref_bill_id,remark) "
                            + "VALUES (:patient,'DEDUCT',:amount,:after,:bill,:remark)",
                    Map.of(
                            "patient",
                            patientId,
                            "amount",
                            amount.negate(),
                            "after",
                            after,
                            "bill",
                            billId,
                            "remark",
                            "支付" + bill.get("bill_type")));
        }

        settlePaidBill(
                bill, billId, patientId, amount, method, tradeNo, operator, "PAYMENT_SUCCESS");
    }

    /** 创建微信/支付宝/医保模拟沙箱预支付单，并由服务端签发 HMAC-SHA256 防篡改签名。 */
    public Map<String, Object> createSandboxOrder(long billId, long patientId, String channel) {
        assertSandboxAllowed();
        String method = text(channel).toUpperCase(Locale.ROOT);
        if (!SANDBOX_CHANNELS.contains(method)) {
            throw new BizException("不支持的模拟支付网关渠道：" + method);
        }
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id,patient_id,bill_type,source_id,amount,status,description FROM bill WHERE id=:id AND patient_id=:patient",
                        Map.of("id", billId, "patient", patientId));
        if (bill == null) throw new BizException("账单不存在或不属于当前患者");
        if (!"UNPAID".equals(String.valueOf(bill.get("status"))))
            throw new BizException("账单当前不可支付");
        assertRegistrationPayable(bill, patientId, false);
        BigDecimal amount = decimal(bill.get("amount"));
        if (amount.signum() <= 0) throw new BizException("账单金额无效");

        String nonce = UUID.randomUUID().toString();
        long expiresAt = System.currentTimeMillis() / 1000 + SANDBOX_TTL_SECONDS;
        String tradeNo = "SANDBOX-" + method + "-" + billId + "-" + nonce;
        String signature =
                signSandbox(billId, patientId, method, tradeNo, amount, expiresAt, nonce);
        BigDecimal insuranceFund =
                "MEDICAL_INSURANCE".equals(method)
                        ? amount.multiply(new BigDecimal("0.70")).setScale(2, RoundingMode.HALF_UP)
                        : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        BigDecimal selfPay = amount.subtract(insuranceFund);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("billId", billId);
        out.put("channel", method);
        out.put("tradeNo", tradeNo);
        out.put("signature", signature);
        out.put("totalAmount", amount);
        out.put("insuranceFundAmount", insuranceFund);
        out.put("selfPayAmount", selfPay);
        out.put("gatewayMode", "SANDBOX_SIMULATION");
        out.put("simulated", true);
        out.put("demoMode", true);
        out.put("amount", amount.setScale(2, RoundingMode.HALF_UP));
        out.put("expiresAt", expiresAt);
        out.put("nonce", nonce);
        out.put("description", bill.get("description"));
        return out;
    }

    /** 验签确认模拟网关回调：校验 HMAC-SHA256 签名后在同一事务内落账。 */
    /** 验签确认模拟网关回调：签名绑定金额、过期时间与 nonce，任一被篡改、过期或重放均拒绝入账。 */
    @Transactional
    public void confirmSandboxNotify(
            long billId,
            long patientId,
            String channel,
            String tradeNo,
            String signature,
            BigDecimal amount,
            long expiresAt,
            String nonce,
            String operator) {
        assertSandboxAllowed();
        String method = text(channel).toUpperCase(Locale.ROOT);
        if (!SANDBOX_CHANNELS.contains(method)) throw new BizException("不支持的模拟支付网关渠道");
        if (amount == null || text(nonce).isBlank() || expiresAt <= 0) {
            throw new BizException("模拟支付网关回调缺少金额、过期时间或 nonce，已拒绝入账");
        }
        if (expiresAt < System.currentTimeMillis() / 1000) {
            throw new BizException("模拟支付预支付单已过期，请重新发起模拟支付");
        }
        String expected =
                signSandbox(
                        billId, patientId, method, text(tradeNo), amount, expiresAt, text(nonce));
        if (text(tradeNo).isBlank()
                || text(signature).isBlank()
                || !MessageDigest.isEqual(
                        expected.getBytes(StandardCharsets.UTF_8),
                        text(signature).getBytes(StandardCharsets.UTF_8))) {
            throw new BizException("模拟支付网关验签失败，已拒绝入账");
        }
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id,patient_id,bill_type,source_id,amount,status FROM bill "
                                + "WHERE id=:id AND patient_id=:patient FOR UPDATE",
                        Map.of("id", billId, "patient", patientId));
        if (bill == null) throw new BizException("账单不存在或不属于当前患者");
        if (!"UNPAID".equals(String.valueOf(bill.get("status"))))
            throw new BizException("账单当前不可支付");
        assertRegistrationPayable(bill, patientId, true);
        BigDecimal billAmount = decimal(bill.get("amount"));
        if (billAmount.signum() <= 0) throw new BizException("账单金额无效");
        if (billAmount.compareTo(amount) != 0) {
            throw new BizException("模拟支付回调金额与账单金额不一致，已拒绝入账");
        }
        Map<String, Object> duplicate =
                db.queryOne(
                        "SELECT id FROM payment_record WHERE trade_no=:trade AND status='SUCCESS' LIMIT 1",
                        Map.of("trade", text(tradeNo)));
        if (duplicate != null || !consumeNonce(text(nonce), expiresAt)) {
            throw new BizException("模拟支付回调已被处理（重放），已拒绝重复入账");
        }

        settlePaidBill(
                bill,
                billId,
                patientId,
                billAmount,
                method,
                tradeNo,
                operator,
                "SANDBOX_PAY_SUCCESS");
    }

    /** 挂号账单必须在支付窗口内支付；锁顺序保持 bill -> registration，与过期调度器一致。 */
    private void assertRegistrationPayable(Map<String, Object> bill, long patientId, boolean lock) {
        if (!"REGISTRATION".equals(String.valueOf(bill.get("bill_type")))) return;
        Map<String, Object> registration =
                db.queryOne(
                        "SELECT id, status, create_time, payment_started_at FROM registration WHERE id=:id AND patient_id=:patient"
                                + (lock ? " FOR UPDATE" : ""),
                        Map.of("id", bill.get("source_id"), "patient", patientId));
        if (registration == null) throw new BizException("关联挂号不存在，无法支付");
        if (!"AWAITING_PAYMENT".equals(String.valueOf(registration.get("status")))) {
            throw new BizException("该预约已取消、过期或已完成，不能继续支付");
        }
        LocalDateTime deadline =
                window.deadlineFrom(
                        registration.get("payment_started_at"), registration.get("create_time"));
        if (deadline == null || window.now().isAfter(deadline)) {
            throw new BizException("挂号支付窗口已超时，请返回重新预约");
        }
    }

    private void settlePaidBill(
            Map<String, Object> bill,
            long billId,
            long patientId,
            BigDecimal amount,
            String method,
            String tradeNo,
            String operator,
            String auditAction) {
        Map<String, Object> payment = new LinkedHashMap<>();
        payment.put("bill", billId);
        payment.put("patient", patientId);
        payment.put("amount", amount);
        payment.put("channel", method);
        payment.put("trade", text(tradeNo).isBlank() ? null : text(tradeNo));
        db.insert(
                "INSERT INTO payment_record (bill_id,patient_id,transaction_type,amount,channel,trade_no,status) "
                        + "VALUES (:bill,:patient,'PAYMENT',:amount,:channel,:trade,'SUCCESS')",
                payment);
        int updated =
                db.update(
                        "UPDATE bill SET status='PAID', paid_at=CURRENT_TIMESTAMP WHERE id=:id AND status='UNPAID'",
                        Map.of("id", billId));
        if (updated == 0) throw new BizException("账单已被其他请求处理，请刷新");
        if ("REGISTRATION".equals(String.valueOf(bill.get("bill_type")))) {
            int registrationUpdated =
                    db.update(
                            "UPDATE registration SET status='PAID', payment_status='PAID' "
                                    + "WHERE id=:id AND patient_id=:patient "
                                    + "AND status NOT IN ('DONE','CANCEL','CANCELLED','EXPIRED')",
                            Map.of("id", bill.get("source_id"), "patient", patientId));
            if (registrationUpdated == 0) throw new BizException("该预约已取消或过期，不能支付");
        }
        audit(
                text(operator).isBlank() ? "patient:" + patientId : operator,
                auditAction,
                "bill:" + billId,
                "channel="
                        + method
                        + ", patient="
                        + patientId
                        + ", type="
                        + bill.get("bill_type")
                        + ", amount="
                        + amount);
    }

    /** 演示功能是否实际可用：演示开关开启，且不是生产 MySQL 环境（validation 隔离环境除外）。 */
    public boolean isDemoModeEffective() {
        boolean isMysql = environment != null && environment.matchesProfiles("mysql");
        return demoMode && !(isMysql && !"validation".equalsIgnoreCase(text(environmentName)));
    }

    private void assertDemoAllowed(String feature) {
        if (!isDemoModeEffective()) {
            throw new BizException(403, feature + "仅在显式演示环境可用（hospital.demo-mode），当前环境已禁用，不产生真实资金");
        }
    }

    private void assertSandboxAllowed() {
        assertDemoAllowed("模拟支付沙箱");
    }

    private boolean consumeNonce(String nonce, long expiresAt) {
        long now = System.currentTimeMillis() / 1000;
        consumedNonces.entrySet().removeIf(e -> e.getValue() < now);
        return consumedNonces.putIfAbsent(nonce, expiresAt) == null;
    }

    private String signSandbox(
            long billId,
            long patientId,
            String channel,
            String tradeNo,
            BigDecimal amount,
            long expiresAt,
            String nonce) {
        try {
            byte[] key =
                    (configuredSandboxKey != null && !configuredSandboxKey.isBlank())
                            ? configuredSandboxKey.getBytes(StandardCharsets.UTF_8)
                            : EPHEMERAL_SANDBOX_KEY;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            String payload =
                    billId
                            + "|"
                            + patientId
                            + "|"
                            + channel
                            + "|"
                            + tradeNo
                            + "|"
                            + amount.setScale(2, RoundingMode.HALF_UP).toPlainString()
                            + "|"
                            + expiresAt
                            + "|"
                            + nonce;
            return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("网关签名计算失败", e);
        }
    }

    @Transactional
    public String refundBill(long billId, String reason) {
        return refundBill(billId, reason, "payment-service");
    }

    /**
     * 退款状态机：余额渠道为内部真退款（SUCCESS/REFUNDED）； 演示沙箱渠道为模拟退款（SIMULATED，显式标注，不产生真实资金）； 其余外部渠道未接真实网关，只登记
     * PENDING_EXTERNAL/REFUND_PENDING， 不得伪造外部退款成功，待人工/网关回调确认后再终结。 返回账单退款终态：REFUNDED 或
     * REFUND_PENDING。
     */
    @Transactional
    public String refundBill(long billId, String reason, String operator) {
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id,patient_id,bill_type,source_id,amount,status FROM bill WHERE id=:id FOR UPDATE",
                        Map.of("id", billId));
        if (bill == null) throw new BizException("账单不存在");
        if (!"PAID".equals(String.valueOf(bill.get("status"))))
            throw new BizException("只有已支付账单可以退费");
        Map<String, Object> payment =
                db.queryOne(
                        "SELECT channel FROM payment_record WHERE bill_id=:bill AND transaction_type='PAYMENT' "
                                + "AND status='SUCCESS' ORDER BY id DESC LIMIT 1",
                        Map.of("bill", billId));
        if (payment == null) throw new BizException("支付流水不存在，无法退费");

        BigDecimal amount = decimal(bill.get("amount"));
        if ("PRESCRIPTION".equals(String.valueOf(bill.get("bill_type")))) {
            Map<String, Object> prescription =
                    db.queryOne(
                            "SELECT status FROM prescription WHERE id=:id FOR UPDATE",
                            Map.of("id", bill.get("source_id")));
            if (prescription == null) throw new BizException("关联处方不存在，无法退费");
            if (List.of("DISPENSING", "DISPENSED")
                    .contains(String.valueOf(prescription.get("status")))) {
                throw new BizException("处方已发药，不能直接退费，请由药房按退药流程处理");
            }
        }
        if ("EXAMINATION".equals(String.valueOf(bill.get("bill_type")))) {
            Map<String, Object> exam =
                    db.queryOne(
                            "SELECT e.status, r.status registration_status, ce.status episode_status "
                                    + "FROM exam_order e JOIN registration r ON r.id=e.registration_id "
                                    + "LEFT JOIN care_episode ce ON ce.id=(SELECT MAX(ce2.id) FROM care_episode ce2 "
                                    + "WHERE ce2.patient_id=r.patient_id AND ce2.status NOT IN ('COMPLETED','CANCELLED')) "
                                    + "WHERE e.id=:id FOR UPDATE",
                            Map.of("id", bill.get("source_id")));
            if (exam == null) throw new BizException("关联检查单不存在，无法退费");
            if (List.of("SAMPLE_COLLECTED", "RESULT_READY")
                    .contains(String.valueOf(exam.get("status")))) {
                throw new BizException("检查已出结果，不能直接退费，请由人工服务按退费流程处理");
            }
            if (List.of("DONE", "EXPIRED", "CANCELLED")
                    .contains(String.valueOf(exam.get("registration_status")))) {
                throw new BizException("关联挂号已完成或已失效，不能退费");
            }
            if (List.of(
                            CareEpisodeService.CHECKED_IN,
                            CareEpisodeService.WAITING_DOCTOR,
                            CareEpisodeService.IN_CONSULTATION,
                            CareEpisodeService.ORDERS_PENDING,
                            CareEpisodeService.WAITING_RESULTS,
                            CareEpisodeService.FOLLOW_UP,
                            CareEpisodeService.COMPLETED)
                    .contains(String.valueOf(exam.get("episode_status")))) {
                throw new BizException("患者已到院或进入诊疗流程，不能直接退费");
            }
        }
        if ("REGISTRATION".equals(String.valueOf(bill.get("bill_type")))) {
            Map<String, Object> episode =
                    db.queryOne(
                            "SELECT e.status FROM registration r "
                                    + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                    + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                    + "JOIN care_episode e ON e.id=ps.episode_id "
                                    + "WHERE r.id=:id AND r.patient_id=:patient FOR UPDATE",
                            Map.of("id", bill.get("source_id"), "patient", bill.get("patient_id")));
            if (episode != null
                    && List.of(
                                    CareEpisodeService.CHECKED_IN,
                                    CareEpisodeService.WAITING_DOCTOR,
                                    CareEpisodeService.IN_CONSULTATION,
                                    CareEpisodeService.ORDERS_PENDING,
                                    CareEpisodeService.WAITING_RESULTS,
                                    CareEpisodeService.FOLLOW_UP,
                                    CareEpisodeService.COMPLETED)
                            .contains(String.valueOf(episode.get("status")))) {
                throw new BizException("患者已到院或进入诊疗流程，不能直接退费");
            }
        }
        String channel = String.valueOf(payment.get("channel"));
        boolean balanceChannel = "BALANCE".equals(channel);
        boolean simulatedChannel = SANDBOX_CHANNELS.contains(channel) && isDemoModeEffective();
        String refundRecordStatus =
                balanceChannel ? "SUCCESS" : simulatedChannel ? "SIMULATED" : "PENDING_EXTERNAL";
        String billRefundStatus =
                "PENDING_EXTERNAL".equals(refundRecordStatus) ? "REFUND_PENDING" : "REFUNDED";
        String refundReason = text(reason);
        if (simulatedChannel) {
            refundReason =
                    "模拟退款（演示环境，不产生真实资金）" + (refundReason.isBlank() ? "" : "：" + refundReason);
        } else if ("PENDING_EXTERNAL".equals(refundRecordStatus)) {
            refundReason =
                    "外部渠道退款待处理（未接真实网关，不得视为已到账）"
                            + (refundReason.isBlank() ? "" : "：" + refundReason);
        }
        if (balanceChannel) {
            Map<String, Object> wallet =
                    db.queryOne(
                            "SELECT balance FROM patient_profile WHERE id=:patient FOR UPDATE",
                            Map.of("patient", bill.get("patient_id")));
            if (wallet == null) throw new BizException("患者账户不存在");
            BigDecimal after = decimal(wallet.get("balance")).add(amount);
            db.update(
                    "UPDATE patient_profile SET balance=:balance WHERE id=:patient",
                    Map.of("balance", after, "patient", bill.get("patient_id")));
            db.insert(
                    "INSERT INTO balance_ledger (patient_id,change_type,amount,balance_after,ref_bill_id,remark) "
                            + "VALUES (:patient,'REFUND',:amount,:after,:bill,:remark)",
                    Map.of(
                            "patient",
                            bill.get("patient_id"),
                            "amount",
                            amount,
                            "after",
                            after,
                            "bill",
                            billId,
                            "remark",
                            text(reason).isBlank() ? "账单退费" : text(reason)));
        }
        db.insert(
                "INSERT INTO payment_record (bill_id,patient_id,transaction_type,amount,channel,status,refund_reason) "
                        + "VALUES (:bill,:patient,'REFUND',:amount,:channel,:status,:reason)",
                Map.of(
                        "bill",
                        billId,
                        "patient",
                        bill.get("patient_id"),
                        "amount",
                        amount,
                        "channel",
                        channel,
                        "status",
                        refundRecordStatus,
                        "reason",
                        refundReason));
        int billUpdated =
                db.update(
                        "UPDATE bill SET status=:status WHERE id=:id AND status='PAID'",
                        Map.of("id", billId, "status", billRefundStatus));
        if (billUpdated == 0) throw new BizException("账单状态已变化，请刷新后重试");
        // 退款同步作废关联单据：未执行的检查/未发药处方不得在退款后继续流转。
        if ("EXAMINATION".equals(String.valueOf(bill.get("bill_type")))) {
            db.update(
                    "UPDATE exam_order SET status='CANCELLED' WHERE id=:id AND status='ORDERED'",
                    Map.of("id", bill.get("source_id")));
        }
        if ("PRESCRIPTION".equals(String.valueOf(bill.get("bill_type")))) {
            db.update(
                    "UPDATE prescription SET status='CANCELLED' WHERE id=:id AND status='ISSUED'",
                    Map.of("id", bill.get("source_id")));
        }
        if ("REGISTRATION".equals(String.valueOf(bill.get("bill_type")))) {
            Map<String, Object> registration =
                    db.queryOne(
                            "SELECT id,status,schedule_id,suggestion_id,department_id,work_date,period FROM registration WHERE id=:id FOR UPDATE",
                            Map.of("id", bill.get("source_id")));
            if (registration == null) throw new BizException("关联挂号不存在，无法完成退费");
            String registrationStatus = String.valueOf(registration.get("status"));
            if ("DONE".equals(registrationStatus) || "EXPIRED".equals(registrationStatus)) {
                throw new BizException("该挂号已完成或已过期，不能退费");
            }
            boolean releaseSlot = !List.of("CANCEL", "CANCELLED").contains(registrationStatus);
            int affected =
                    db.update(
                            "UPDATE registration SET status='CANCELLED', payment_status=:payStatus "
                                    + "WHERE id=:id AND status NOT IN ('DONE','EXPIRED','CHECKED_IN')",
                            Map.of("id", bill.get("source_id"), "payStatus", billRefundStatus));
            if (affected == 0) throw new BizException("挂号状态已变化，请刷新后重试");
            if (releaseSlot) {
                db.update(
                        "UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) "
                                + "WHERE id=:schedule AND remain_num<total_num",
                        Map.of("schedule", registration.get("schedule_id")));
                if (registration.get("department_id") instanceof Number dept) {
                    waitlist.promoteNextIfWaiting(
                            dept.longValue(),
                            registration.get("work_date"),
                            registration.get("period"));
                }
            }
            if (registration.get("suggestion_id") instanceof Number suggestionId) {
                db.update(
                        "UPDATE triage_suggestion SET registered=0, status='CONFIRMED' "
                                + "WHERE id=:id AND status='REGISTERED'",
                        Map.of("id", suggestionId.longValue()));
            }
            episodes.cancelForRegistration(
                    ((Number) bill.get("source_id")).longValue(),
                    text(operator).isBlank() ? "PAYMENT_SERVICE" : operator,
                    null);
        }
        String auditAction =
                "SUCCESS".equals(refundRecordStatus)
                        ? "REFUND_SUCCESS"
                        : "SIMULATED".equals(refundRecordStatus)
                                ? "REFUND_SIMULATED"
                                : "REFUND_PENDING_EXTERNAL";
        audit(
                text(operator).isBlank() ? "payment-service" : operator,
                auditAction,
                "bill:" + billId,
                "patient="
                        + bill.get("patient_id")
                        + ", type="
                        + bill.get("bill_type")
                        + ", amount="
                        + amount
                        + ", channel="
                        + channel
                        + ", refund_status="
                        + refundRecordStatus);
        return billRefundStatus;
    }

    public List<Map<String, Object>> listBillsByPatient(long patientId, String status) {
        return (List<Map<String, Object>>)
                listBillsByPatient(patientId, status, Pagination.of(null, Pagination.MAX_SIZE))
                        .get("rows");
    }

    public Map<String, Object> listBillsByPatient(
            long patientId, String status, Pagination.Page page) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("patient", patientId);
        String sql =
                "SELECT b.*, r.work_date, r.period, r.create_time registration_create_time, "
                        + "r.payment_started_at registration_payment_started_at, "
                        + "dep.name department_name, doc.name doctor_name "
                        + "FROM bill b LEFT JOIN registration r ON r.id=b.source_id AND b.bill_type='REGISTRATION' "
                        + "LEFT JOIN department dep ON dep.id=r.department_id LEFT JOIN doctor doc ON doc.id=r.doctor_id "
                        + "WHERE b.patient_id=:patient";
        if (status != null && !status.isBlank()) {
            if (!List.of("UNPAID", "PAID", "REFUNDED", "REFUND_PENDING", "CANCELLED")
                    .contains(status)) throw new BizException("账单状态无效");
            sql += " AND b.status=:status";
            p.put("status", status);
        }
        String countSql =
                "SELECT COUNT(*) c FROM bill b WHERE b.patient_id=:patient"
                        + (p.containsKey("status") ? " AND b.status=:status" : "");
        long total = Pagination.total(db.queryOne(countSql, p));
        Map<String, Object> params = new LinkedHashMap<>(p);
        params.putAll(page.params());
        List<Map<String, Object>> rows =
                db.query(sql + " ORDER BY b.id DESC LIMIT :limit OFFSET :offset", params);
        rows.forEach(this::attachPaymentDeadline);
        attachRefundStates(rows);
        return Pagination.envelope(rows, total, page);
    }

    /** 批量取本页账单最新退款记录，避免逐单查询（N+1）；每单保留 id 最大一条。 */
    private void attachRefundStates(List<Map<String, Object>> bills) {
        List<Long> ids =
                bills.stream()
                        .map(b -> b.get("id"))
                        .filter(Number.class::isInstance)
                        .map(v -> ((Number) v).longValue())
                        .toList();
        if (ids.isEmpty()) return;
        Map<Long, Map<String, Object>> latest = new LinkedHashMap<>();
        for (Map<String, Object> refund :
                db.query(
                        "SELECT bill_id, status, channel, refund_reason FROM payment_record "
                                + "WHERE bill_id IN (:ids) AND transaction_type='REFUND' ORDER BY id ASC",
                        Map.of("ids", ids))) {
            latest.put(((Number) refund.get("bill_id")).longValue(), refund);
        }
        for (Map<String, Object> bill : bills) {
            Map<String, Object> refund =
                    bill.get("id") instanceof Number n ? latest.get(n.longValue()) : null;
            if (refund == null) continue;
            bill.put("refund_status", refund.get("status"));
            bill.put("refund_channel", refund.get("channel"));
            bill.put("refund_simulated", "SIMULATED".equals(String.valueOf(refund.get("status"))));
            bill.put(
                    "refund_pending_external",
                    "PENDING_EXTERNAL".equals(String.valueOf(refund.get("status"))));
        }
    }

    public Map<String, Object> getBillDetail(long billId, long patientId) {
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT b.*, r.create_time registration_create_time, "
                                + "r.payment_started_at registration_payment_started_at FROM bill b "
                                + "LEFT JOIN registration r ON r.id=b.source_id AND b.bill_type='REGISTRATION' "
                                + "WHERE b.id=:id AND b.patient_id=:patient",
                        Map.of("id", billId, "patient", patientId));
        if (bill == null) throw new BizException("账单不存在或不属于当前患者");
        Map<String, Object> out = new LinkedHashMap<>(bill);
        attachPaymentDeadline(out);
        attachRefundState(out);
        out.put(
                "payments",
                db.query(
                        "SELECT id,transaction_type,amount,channel,trade_no,status,refund_reason,created_at "
                                + "FROM payment_record WHERE bill_id=:bill ORDER BY id DESC",
                        Map.of("bill", billId)));
        return out;
    }

    /** 只有未支付的挂号账单存在截止时刻；已支付、已退费、已作废的账单不再倒计时。 */
    private void attachPaymentDeadline(Map<String, Object> bill) {
        Object registrationCreatedAt = bill.remove("registration_create_time");
        Object registrationPaymentStartedAt = bill.remove("registration_payment_started_at");
        boolean registration = "REGISTRATION".equals(String.valueOf(bill.get("bill_type")));
        boolean unpaid = "UNPAID".equals(String.valueOf(bill.get("status")));
        bill.put("payment_window_minutes", window.minutes());
        bill.put(
                "payment_deadline",
                registration && unpaid
                        ? window.deadlineFrom(registrationPaymentStartedAt, registrationCreatedAt)
                        : null);
    }

    public Map<String, Object> getBalance(long patientId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT balance FROM patient_profile WHERE id=:patient",
                        Map.of("patient", patientId));
        if (row == null) throw new BizException("患者账户不存在");
        return Map.of("balance", decimal(row.get("balance")), "demoMode", isDemoModeEffective());
    }

    @Transactional
    public Map<String, Object> recharge(long patientId, BigDecimal amount, String operator) {
        assertDemoAllowed("模拟充值");
        requireAmount(amount);
        if (amount.compareTo(new BigDecimal("10000.00")) > 0)
            throw new BizException("单次充值不能超过 10000 元");
        Map<String, Object> wallet =
                db.queryOne(
                        "SELECT balance FROM patient_profile WHERE id=:patient FOR UPDATE",
                        Map.of("patient", patientId));
        if (wallet == null) throw new BizException("患者账户不存在");
        BigDecimal after = decimal(wallet.get("balance")).add(amount);
        db.update(
                "UPDATE patient_profile SET balance=:balance WHERE id=:patient",
                Map.of("balance", after, "patient", patientId));
        db.insert(
                "INSERT INTO balance_ledger (patient_id,change_type,amount,balance_after,remark) VALUES "
                        + "(:patient,'RECHARGE',:amount,:after,:remark)",
                Map.of(
                        "patient",
                        patientId,
                        "amount",
                        amount,
                        "after",
                        after,
                        "remark",
                        "模拟充值（演示环境，不产生真实资金）"
                                + (text(operator).isBlank() ? "" : "：" + text(operator))));
        audit(
                text(operator).isBlank() ? "patient" : text(operator),
                "DEMO_BALANCE_RECHARGE",
                "patient:" + patientId,
                "amount=" + amount + ", balance_after=" + after);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("balance", after);
        out.put("demoMode", true);
        out.put("simulated", true);
        out.put("message", "模拟充值成功（演示环境，不产生真实资金）");
        return out;
    }

    private void audit(String operator, String action, String target, String detail) {
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", operator, "action", action, "target", target, "detail", detail));
    }

    /** 账单退款标注：模拟退款/外部待处理必须显式可见，不得与真实到账混同。 */
    private void attachRefundState(Map<String, Object> bill) {
        Map<String, Object> refund =
                db.queryOne(
                        "SELECT status, channel, refund_reason FROM payment_record "
                                + "WHERE bill_id=:bill AND transaction_type='REFUND' ORDER BY id DESC LIMIT 1",
                        Map.of("bill", bill.get("id")));
        if (refund == null) return;
        bill.put("refund_status", refund.get("status"));
        bill.put("refund_channel", refund.get("channel"));
        bill.put("refund_simulated", "SIMULATED".equals(String.valueOf(refund.get("status"))));
        bill.put(
                "refund_pending_external",
                "PENDING_EXTERNAL".equals(String.valueOf(refund.get("status"))));
    }

    public Map<String, Object> getRevenueStats(String period, String start, String end) {
        LocalDate from = LocalDate.parse(start);
        LocalDate to = LocalDate.parse(end);
        if (to.isBefore(from)) throw new BizException("统计结束日期不能早于开始日期");
        String mode = "monthly".equalsIgnoreCase(period) ? "monthly" : "daily";
        LocalDateTime fromTime = from.atStartOfDay();
        LocalDateTime toExclusive = to.plusDays(1).atStartOfDay();
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT transaction_type,amount,created_at FROM payment_record "
                                + "WHERE status='SUCCESS' AND created_at>=:from AND created_at<:to ORDER BY created_at",
                        Map.of("from", fromTime, "to", toExclusive));
        BigDecimal paid = BigDecimal.ZERO, refunded = BigDecimal.ZERO;
        Map<String, BigDecimal> series = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            BigDecimal amount = decimal(row.get("amount"));
            boolean refund = "REFUND".equals(String.valueOf(row.get("transaction_type")));
            if (refund) refunded = refunded.add(amount);
            else paid = paid.add(amount);
            Object time = row.get("created_at");
            LocalDate date =
                    time instanceof java.sql.Timestamp ts
                            ? ts.toInstant()
                                    .atZone(ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                                    .toLocalDate()
                            : LocalDate.parse(String.valueOf(time).substring(0, 10));
            String key = "monthly".equals(mode) ? YearMonth.from(date).toString() : date.toString();
            series.merge(key, refund ? amount.negate() : amount, BigDecimal::add);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", mode);
        out.put("start", start);
        out.put("end", end);
        out.put("paid", paid);
        out.put("refunded", refunded);
        out.put("net", paid.subtract(refunded));
        out.put("series", series);
        return out;
    }

    private void requireAmount(BigDecimal amount) {
        if (amount == null || amount.scale() > 2 || amount.signum() <= 0)
            throw new BizException("金额必须为两位小数以内的正数");
    }

    private BigDecimal decimal(Object value) {
        if (value == null) return BigDecimal.ZERO;
        return value instanceof BigDecimal b ? b : new BigDecimal(String.valueOf(value));
    }

    private String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}
