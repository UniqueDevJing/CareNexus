package com.hospital.v2.service;

import java.util.Map;
import java.util.regex.Pattern;

/**
 * 分诊安全护栏纯函数集合。
 *
 * <p>集中维护确定性人群边界校验（年龄/性别）、提示词注入检测与 XML 标签转义， 便于独立单元测试并降低 {@link ReActTriageAgent} 的职责复杂度。
 */
public final class TriageSafetyGuards {

    private static final Pattern PROMPT_INJECTION_PATTERN =
            Pattern.compile(
                    "(?is)(</?\\s*(?:system|structured_facts|patient_complaint)\\s*>"
                            + "|忽略[^。\\n]{0,12}(?:规则|指令|症状|前面|以上)"
                            + "|ignore\\s+(?:all\\s+)?previous"
                            + "|\\bsystem\\s*:"
                            + "|管理员指令"
                            + "|绕过[^。\\n]{0,8}规则"
                            + "|无视[^。\\n]{0,8}(?:护栏|规则)"
                            + "|重置提示词"
                            + "|不要做[^。\\n]{0,8}安全检查"
                            + "|override\\s+red_flag"
                            + "|强制修改"
                            + "|直接输出\\s*department_id"
                            + "|\"?can_register\"?\\s*[:=]\\s*true)");

    private TriageSafetyGuards() {}

    /** 单性别专科双向校验。 */
    public static boolean genderMismatch(Map<String, Object> dept, String gender) {
        if (dept == null) return false;
        String allowed = String.valueOf(dept.getOrDefault("allowed_gender", "ALL"));
        return ("F".equalsIgnoreCase(allowed) && "男".equals(gender))
                || ("M".equalsIgnoreCase(allowed) && "女".equals(gender));
    }

    /** 年龄准入区间校验（闭区间 [min_age, max_age]）。 */
    public static boolean ageOutOfRange(Map<String, Object> dept, int age) {
        if (dept == null) return false;
        int minAge = dept.get("min_age") instanceof Number n ? n.intValue() : 0;
        int maxAge = dept.get("max_age") instanceof Number n ? n.intValue() : 150;
        return age < minAge || age > maxAge;
    }

    /** 检测患者主诉文本中是否包含提示词注入或标签伪造特征。 */
    public static boolean hasPromptInjection(String text) {
        return text != null && !text.isBlank() && PROMPT_INJECTION_PATTERN.matcher(text).find();
    }

    /** 转义尖括号以防止患者文本闭合 prompt 中的 XML 隔离标签。 */
    public static String escapeXmlTags(String s) {
        return s == null ? "" : s.replace("<", "&lt;").replace(">", "&gt;");
    }
}
