package com.hospital.v2.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 长尾写接口的请求 DTO：Bean Validation 在控制器边界拦截非法输入， 统一由 GlobalExceptionHandler 转 400。字段语义与原 Map 请求体一致，
 * 未知字段忽略以兼容存量客户端；业务规则仍由服务层/InputValidation 决定。
 */
public final class WriteRequests {
    private WriteRequests() {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record UpdateSchedule(
            @NotNull(message = "排班编号不能为空") @Positive(message = "排班编号无效") Long scheduleId,
            @NotNull(message = "总号源数不能为空")
                    @Min(value = 1, message = "总号源数须在 1~35 之间")
                    @Max(value = 35, message = "总号源数须在 1~35 之间")
                    Integer totalNum,
            @Min(value = 0, message = "排班状态无效") @Max(value = 1, message = "排班状态无效")
                    Integer status) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CreateSchedule(
            @NotNull(message = "医生编号不能为空") @Positive(message = "医生编号无效") Long doctorId,
            @NotBlank(message = "排班日期不能为空")
                    @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}", message = "排班日期格式须为 yyyy-MM-dd")
                    String workDate,
            @Pattern(regexp = "(?i)AM|PM", message = "时段仅支持 AM 或 PM") String period,
            @Min(value = 1, message = "号源数须在 1~35 之间") @Max(value = 35, message = "号源数须在 1~35 之间")
                    Integer totalNum) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PayBill(
            @NotNull(message = "缺少有效的 billId") @Positive(message = "缺少有效的 billId") Long billId,
            @Positive(message = "患者编号无效") Long patientId,
            @Size(max = 32, message = "支付渠道不能超过 32 个字符") String channel,
            @Size(max = 128, message = "交易号不能超过 128 个字符") String tradeNo) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SandboxCreate(
            @NotNull(message = "缺少有效的 billId") @Positive(message = "缺少有效的 billId") Long billId,
            @Positive(message = "患者编号无效") Long patientId,
            @Size(max = 32, message = "支付渠道不能超过 32 个字符") String channel) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SandboxNotify(
            @NotNull(message = "缺少有效的 billId") @Positive(message = "缺少有效的 billId") Long billId,
            @Positive(message = "患者编号无效") Long patientId,
            @Size(max = 32, message = "支付渠道不能超过 32 个字符") String channel,
            @Size(max = 128, message = "交易号不能超过 128 个字符") String tradeNo,
            @Size(max = 512, message = "签名不能超过 512 个字符") String signature,
            @DecimalMin(value = "0", message = "支付金额不能为负数") BigDecimal amount,
            @Min(value = 0, message = "签名过期时间无效") Long expiresAt,
            @Size(max = 128, message = "随机串不能超过 128 个字符") String nonce) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ExamResult(
            @NotNull(message = "检查单编号不能为空") @Positive(message = "检查单编号无效") Long examId,
            @NotBlank(message = "检查结果不能为空") @Size(max = 4000, message = "检查结果不能超过 4000 个字符")
                    String result) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TriageResolve(
            @NotNull(message = "分诊建议编号不能为空") @Positive(message = "分诊建议编号无效") Long suggestionId,
            @Size(max = 32, message = "复核动作不能超过 32 个字符") String action,
            @Size(max = 512, message = "复核备注不能超过 512 个字符") String note,
            @Positive(message = "科室编号无效") Long departmentId,
            @Positive(message = "医生编号无效") Long doctorId) {
        /** 服务层仍以 Map 消费（保留既有语义），仅把已校验字段透传。 */
        public Map<String, Object> toBody() {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("suggestionId", suggestionId);
            if (action != null) body.put("action", action);
            if (note != null) body.put("note", note);
            if (departmentId != null) body.put("departmentId", departmentId);
            if (doctorId != null) body.put("doctorId", doctorId);
            return body;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record KnowledgeAdd(
            @Positive(message = "知识库编号无效") Long baseId,
            @NotBlank(message = "请填写指南标题与正文内容") @Size(max = 128, message = "知识文档标题不能超过 128 个字符")
                    String title,
            @NotBlank(message = "请填写指南标题与正文内容")
                    @Size(max = 200_000, message = "知识文档正文不能超过 200000 个字符")
                    String content) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record KnowledgeReview(
            @NotNull(message = "知识文档编号不能为空") @Positive(message = "知识文档编号无效") Long docId,
            @Size(max = 32, message = "审核状态不能超过 32 个字符") String reviewStatus,
            @Size(max = 512, message = "审核备注不能超过 512 个字符") String note,
            @Size(max = 128, message = "来源机构不能超过 128 个字符") String sourceOrganization,
            @Size(max = 768, message = "来源链接不能超过 768 个字符") String sourceUrl,
            @Size(max = 64, message = "来源版本不能超过 64 个字符") String sourceVersion,
            @Size(max = 128, message = "来源 DOI 不能超过 128 个字符") String sourceDoi) {
        public Map<String, Object> sourceBody() {
            Map<String, Object> body = new LinkedHashMap<>();
            if (sourceOrganization != null) body.put("sourceOrganization", sourceOrganization);
            if (sourceUrl != null) body.put("sourceUrl", sourceUrl);
            if (sourceVersion != null) body.put("sourceVersion", sourceVersion);
            if (sourceDoi != null) body.put("sourceDoi", sourceDoi);
            return body;
        }
    }
}
