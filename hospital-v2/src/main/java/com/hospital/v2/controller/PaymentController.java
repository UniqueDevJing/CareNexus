package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.common.Result;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.CurrentUserService;
import com.hospital.v2.service.PaymentService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.Map;

/** 患者账单中心：只允许患者查看和支付自己的账单。 */
@RestController
@RequestMapping("/api/patient/payment")
public class PaymentController {
    private final PaymentService payments;
    private final CurrentUserService currentUser;

    public PaymentController(PaymentService payments, CurrentUserService currentUser) {
        this.payments = payments;
        this.currentUser = currentUser;
    }

    @GetMapping("/bills")
    public Result<?> bills(@RequestParam(required = false) String status,
                           @RequestParam(required = false) Long patientId,
                           @RequestParam(required = false) Integer page,
                           @RequestParam(required = false) Integer size,
                           @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        return Result.ok(Pagination.requested(page, size)
                ? payments.listBillsByPatient(ownPatientId, status, Pagination.of(page, size))
                : payments.listBillsByPatient(ownPatientId, status));
    }

    @GetMapping("/bills/{billId}")
    public Result<?> detail(@PathVariable long billId,
                            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(payments.getBillDetail(billId, currentUser.patientId(principal, null)));
    }

    @GetMapping("/balance")
    public Result<?> balance(@RequestParam(required = false) Long patientId,
                             @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(payments.getBalance(currentUser.patientId(principal, patientId)));
    }

    @PostMapping("/pay")
    public Result<?> pay(@RequestBody Map<String, Object> body,
                         @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = requiredLong(body.get("billId"), "billId");
        Long requested = body.get("patientId") == null ? null : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        String channel = String.valueOf(body.getOrDefault("channel", ""));
        if ("CASH".equalsIgnoreCase(channel)) {
            throw new BizException("现金支付需由收费窗口工作人员入账");
        }
        payments.payBill(billId, patientId, channel,
                body.get("tradeNo") == null ? null : String.valueOf(body.get("tradeNo")),
                principal == null ? "patient:" + patientId : principal.username());
        return Result.ok(payments.getBillDetail(billId, patientId));
    }

    /** 微信/支付宝/医保模拟沙箱：生成服务端签名的预支付单。 */
    @PostMapping("/sandbox/create")
    public Result<?> sandboxCreate(@RequestBody Map<String, Object> body,
                                   @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = requiredLong(body.get("billId"), "billId");
        Long requested = body.get("patientId") == null ? null : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        String channel = String.valueOf(body.getOrDefault("channel", ""));
        return Result.ok(payments.createSandboxOrder(billId, patientId, channel));
    }

    /** 微信/支付宝/医保模拟沙箱：验签回调完成结算。 */
    @PostMapping("/sandbox/notify")
    public Result<?> sandboxNotify(@RequestBody Map<String, Object> body,
                                   @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = requiredLong(body.get("billId"), "billId");
        Long requested = body.get("patientId") == null ? null : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        String channel = String.valueOf(body.getOrDefault("channel", ""));
        String tradeNo = String.valueOf(body.getOrDefault("tradeNo", ""));
        String signature = String.valueOf(body.getOrDefault("signature", ""));
        BigDecimal amount = body.get("amount") == null ? null : new BigDecimal(String.valueOf(body.get("amount")));
        long expiresAt = body.get("expiresAt") == null ? 0 : Long.parseLong(String.valueOf(body.get("expiresAt")));
        String nonce = String.valueOf(body.getOrDefault("nonce", ""));
        payments.confirmSandboxNotify(billId, patientId, channel, tradeNo, signature, amount, expiresAt, nonce,
                principal == null ? "patient:" + patientId : principal.username());
        return Result.ok(payments.getBillDetail(billId, patientId));
    }

    private long requiredLong(Object value, String field) {
        try { return Long.parseLong(String.valueOf(value)); }
        catch (Exception e) { throw new BizException("缺少有效的 " + field); }
    }
}
