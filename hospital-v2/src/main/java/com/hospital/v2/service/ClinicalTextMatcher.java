package com.hospital.v2.service;

import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Shared, negation-aware clinical phrase matching. */
public final class ClinicalTextMatcher {
    private static final Pattern NEGATION = Pattern.compile("(没有|无|否认|未见|未有|未出现|不伴|排除)");
    private static final Pattern CONTRAST = Pattern.compile("(但|但是|不过|而是|却)");
    private static final char[] CLAUSE_BOUNDARIES = {
            '，', ',', '。', ';', '；', '、', '！', '？', '（', '）', '(', ')', '：', ':', '\n'
    };

    private ClinicalTextMatcher() {}

    public static String firstPositive(String text, List<String> terms) {
        if (text == null || text.isBlank() || terms == null || terms.isEmpty()) return null;
        String regex = terms.stream().filter(term -> term != null && !term.isBlank())
                .sorted(Comparator.comparingInt(String::length).reversed())
                .map(Pattern::quote).reduce((a, b) -> a + "|" + b).orElse("");
        if (regex.isBlank()) return null;
        Matcher matcher = Pattern.compile(regex).matcher(text);
        while (matcher.find()) {
            if (isPositive(text, matcher.start())) return matcher.group();
        }
        return null;
    }

    public static boolean hasPositive(String text, List<String> terms) {
        return firstPositive(text, terms) != null;
    }

    public static boolean isPositive(String text, int matchStart) {
        if (text == null || matchStart <= 0) return true;
        int boundary = -1;
        for (char punctuation : CLAUSE_BOUNDARIES) {
            boundary = Math.max(boundary, text.lastIndexOf(punctuation, matchStart - 1));
        }
        // 中文并列词通常只限定前一个词（“没有发热、呼吸困难”不能把第二项吞掉）；
        // 将连接词视为局部边界，避免否定范围跨越并列项。
        for (String connector : List.of("以及", "和", "及", "并")) {
            int connectorStart = text.lastIndexOf(connector, matchStart - 1);
            if (connectorStart >= 0) {
                boundary = Math.max(boundary, connectorStart + connector.length() - 1);
            }
        }
        String prefix = text.substring(boundary + 1, matchStart);
        Matcher negation = NEGATION.matcher(prefix);
        if (!negation.find()) return true;
        Matcher contrast = CONTRAST.matcher(prefix);
        while (contrast.find()) {
            if (contrast.start() > negation.start()) return true;
        }
        return false;
    }

    public static List<String> primarySymptoms() {
        return List.of("喘不上气", "呼吸困难", "气短", "气促", "肚子疼", "胃痛", "拉肚子", "便血",
                "抽搐", "尿频", "烫伤", "溺水", "动物咬伤", "幻觉", "妄想", "小儿", "咳嗽", "咳痰",
                "哮喘", "喘息", "胸闷", "胸痛", "心悸", "高血压", "腹痛", "腹泻", "反酸", "头痛",
                "头晕", "眩晕", "麻木", "骨折", "关节", "发热", "发烧", "恶心", "呕吐", "失眠",
                "睡不着", "睡眠", "乏力", "皮疹", "鼻塞", "咽痛", "耳鸣", "疼痛", "出血", "不适");
    }

    public static List<String> prioritySafetySignals() {
        return List.of("自杀", "不想活", "自残", "伤害自己", "自杀计划", "孕期出血", "怀孕出血", "孕妇出血",
                "车祸", "交通事故", "高处坠落", "昏迷", "中毒", "误服农药", "药物过量", "安眠药",
                "呼吸困难", "喘不上气", "胸痛", "偏瘫", "意识丧失", "烫伤", "溺水", "动物咬伤",
                "幻觉", "妄想");
    }
}
