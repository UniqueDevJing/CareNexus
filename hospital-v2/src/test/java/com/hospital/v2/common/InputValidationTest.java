package com.hospital.v2.common;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** P2：核心写接口长度与手机号/身份证格式校验（超限/格式错误为明确 400）。 */
class InputValidationTest {

    @Test
    void maxLengthRejectsOversizedTextWith400() {
        BizException e = assertThrows(BizException.class,
                () -> InputValidation.maxLength("过敏史", "x".repeat(256), 255));
        assertEquals(400, e.getCode());
        assertDoesNotThrow(() -> InputValidation.maxLength("过敏史", "x".repeat(255), 255));
        assertDoesNotThrow(() -> InputValidation.maxLength("过敏史", null, 255));
    }

    @Test
    void maxLengthsChecksBodyFields() {
        assertThrows(BizException.class, () -> InputValidation.maxLengths(
                Map.of("name", "x".repeat(33)),
                Map.of("name", InputValidation.limit("姓名", 32))));
    }

    @Test
    void phoneMustBe11DigitMobileWhenPresent() {
        assertDoesNotThrow(() -> InputValidation.optionalPhone("13800138000"));
        assertDoesNotThrow(() -> InputValidation.optionalPhone(""));
        assertDoesNotThrow(() -> InputValidation.optionalPhone(null));
        assertThrows(BizException.class, () -> InputValidation.optionalPhone("12345"));
        assertThrows(BizException.class, () -> InputValidation.optionalPhone("23800138000"));
        assertThrows(BizException.class, () -> InputValidation.optionalPhone("1380013800a"));
    }

    @Test
    void idCardChecksumIsVerifiedWhenPresent() {
        // GB 11643 示例号码（校验码 X）与 15 位旧式号码可通过；改一位即拒绝。
        assertDoesNotThrow(() -> InputValidation.optionalIdCard("11010519491231002X"));
        assertDoesNotThrow(() -> InputValidation.optionalIdCard("110105491231002"));
        assertDoesNotThrow(() -> InputValidation.optionalIdCard(""));
        assertThrows(BizException.class, () -> InputValidation.optionalIdCard("110105194912310021"));
        assertThrows(BizException.class, () -> InputValidation.optionalIdCard("11010519491231002"));
        assertThrows(BizException.class, () -> InputValidation.optionalIdCard("abcdefghijklmnopqr"));
    }
}
