package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.common.Result;
import com.hospital.v2.dto.WriteRequests;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.CurrentUserService;
import com.hospital.v2.service.PaymentService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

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
    public Result<?> bills(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        return Result.ok(
                Pagination.requested(page, size)
                        ? payments.listBillsByPatient(
                                ownPatientId, status, Pagination.of(page, size))
                        : payments.listBillsByPatient(ownPatientId, status));
    }

    @GetMapping("/bills/{billId}")
    public Result<?> detail(
            @PathVariable long billId, @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(
                payments.getBillDetail(billId, currentUser.billPatientId(principal, billId)));
    }

    @GetMapping("/balance")
    public Result<?> balance(
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(payments.getBalance(currentUser.patientId(principal, patientId)));
    }

    @PostMapping("/pay")
    public Result<?> pay(
            @Valid @RequestBody WriteRequests.PayBill body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = body.billId();
        long patientId = currentUser.patientId(principal, body.patientId());
        String channel = body.channel() == null ? "" : body.channel();
        if ("CASH".equalsIgnoreCase(channel)) {
            throw new BizException("现金支付需由收费窗口工作人员入账");
        }
        payments.payBill(
                billId,
                patientId,
                channel,
                body.tradeNo(),
                principal == null ? "patient:" + patientId : principal.username());
        return Result.ok(payments.getBillDetail(billId, patientId));
    }

    /** 微信/支付宝/医保模拟沙箱：生成服务端签名的预支付单。 */
    @PostMapping("/sandbox/create")
    public Result<?> sandboxCreate(
            @Valid @RequestBody WriteRequests.SandboxCreate body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = body.billId();
        long patientId = currentUser.patientId(principal, body.patientId());
        String channel = body.channel() == null ? "" : body.channel();
        return Result.ok(payments.createSandboxOrder(billId, patientId, channel));
    }

    /** 微信/支付宝/医保模拟沙箱：验签回调完成结算。 */
    @PostMapping("/sandbox/notify")
    public Result<?> sandboxNotify(
            @Valid @RequestBody WriteRequests.SandboxNotify body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long billId = body.billId();
        long patientId = currentUser.patientId(principal, body.patientId());
        String channel = body.channel() == null ? "" : body.channel();
        String tradeNo = body.tradeNo() == null ? "" : body.tradeNo();
        String signature = body.signature() == null ? "" : body.signature();
        java.math.BigDecimal amount = body.amount();
        long expiresAt = body.expiresAt() == null ? 0 : body.expiresAt();
        String nonce = body.nonce() == null ? "" : body.nonce();
        payments.confirmSandboxNotify(
                billId,
                patientId,
                channel,
                tradeNo,
                signature,
                amount,
                expiresAt,
                nonce,
                principal == null ? "patient:" + patientId : principal.username());
        return Result.ok(payments.getBillDetail(billId, patientId));
    }
}
