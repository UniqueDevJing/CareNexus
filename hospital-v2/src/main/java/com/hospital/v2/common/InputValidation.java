package com.hospital.v2.common;

import java.util.Map;

/**
 * 核心写接口的轻量输入校验：文本长度上限与手机号/身份证格式。
 * 超限或格式错误统一抛 BizException（400，明确字段与上限），避免超长文本
 * 直达数据库列宽报错（500）或审计/日志被单请求放大。空值是否必填由调用方决定，
 * 本工具只校验“已填写”的值，与现有可选字段语义兼容。
 */
public final class InputValidation {
    private InputValidation() {}

    /** 校验单个文本字段长度；null 视为未填写，不报错。 */
    public static void maxLength(String label, Object value, int max) {
        if (value == null) return;
        if (String.valueOf(value).length() > max) {
            throw new BizException(label + "不能超过 " + max + " 个字符");
        }
    }

    /** 按字段表批量校验 Map 型请求体：键为请求字段名，值为 [中文标签, 上限]。 */
    public static void maxLengths(Map<String, Object> body, Map<String, Object[]> spec) {
        if (body == null) return;
        spec.forEach((field, labelMax) ->
                maxLength((String) labelMax[0], body.get(field), (Integer) labelMax[1]));
    }

    /** 便捷构造字段表条目，避免调用方写裸 Object 数组。 */
    public static Object[] limit(String label, int max) {
        return new Object[]{label, max};
    }

    /** 手机号：可选；填写时须为 11 位大陆手机号（1 开头，第二位 3-9）。 */
    public static void optionalPhone(Object value) {
        String phone = trimmed(value);
        if (phone == null) return;
        if (!phone.matches("1[3-9]\\d{9}")) {
            throw new BizException("手机号格式不正确，请填写 11 位手机号");
        }
    }

    /**
     * 身份证号：可选；填写时须为 18 位（GB 11643 校验码）或 15 位旧式号码。
     * 只做格式与校验码核对，不做户籍真实性核验。
     */
    public static void optionalIdCard(Object value) {
        String idCard = trimmed(value);
        if (idCard == null) return;
        if (!isValidIdCard(idCard)) {
            throw new BizException("身份证号格式不正确，请核对后重试");
        }
    }

    static boolean isValidIdCard(String idCard) {
        if (idCard.matches("\\d{15}")) return true;
        if (!idCard.matches("\\d{17}[0-9Xx]")) return false;
        int[] weights = {7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2};
        char[] checkCodes = {'1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'};
        int sum = 0;
        for (int i = 0; i < 17; i++) sum += (idCard.charAt(i) - '0') * weights[i];
        return Character.toUpperCase(idCard.charAt(17)) == checkCodes[sum % 11];
    }

    private static String trimmed(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).trim();
        return text.isEmpty() || "null".equalsIgnoreCase(text) ? null : text;
    }
}
