package com.hospital.v2.common;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 否定感知的关键词匹配。
 * 临床文本里「没有胸痛」「无发热、呼吸困难」都是患者明确否认，
 * 关键词命中必须先确认它没有被否定词覆盖，否则会把患者否认的症状当成主诉或危急征象。
 * 分诊、事实抽取与预问诊共用这一份实现，避免各处各写一套而出现语义漂移。
 */
public final class NegationAwareMatcher {
    private static final Pattern NEGATION = Pattern.compile("(没有|无|否认|未见|未有|未出现|不伴|排除)");
    private static final Pattern CONTRAST = Pattern.compile("(但|但是|不过|而是|却)");
    /**
     * 否定作用域的分句边界。顿号与「和/及」属于同一句内的并列，
     * 否定必须继续覆盖后面的并列项（「没有发热、呼吸困难」两个都被否认），不能在此截断。
     */
    private static final char[] CLAUSE_BOUNDARIES = {'，', ',', '。', ';', '；', '！', '？', '!', '?', '\n'};

    private NegationAwareMatcher() {
    }

    /** 关键词是否被患者肯定陈述；被否定或未出现都返回 false。 */
    public static boolean isPositive(String text, String keyword) {
        if (text == null || keyword == null || keyword.isBlank()) return false;
        int from = 0;
        while (from < text.length()) {
            int hit = text.indexOf(keyword, from);
            if (hit < 0) return false;
            if (!negated(text, hit)) return true;
            from = hit + keyword.length();
        }
        return false;
    }

    /** 返回按出现位置第一个被肯定陈述的关键词；全部被否定或未出现时返回 null。 */
    public static String firstPositive(String text, Pattern keywords) {
        if (text == null || keywords == null) return null;
        Matcher matcher = keywords.matcher(text);
        while (matcher.find()) {
            if (!negated(text, matcher.start())) return matcher.group();
        }
        return null;
    }

    private static boolean negated(String text, int hit) {
        int boundary = -1;
        for (char punctuation : CLAUSE_BOUNDARIES) {
            boundary = Math.max(boundary, text.lastIndexOf(punctuation, hit - 1));
        }
        String prefix = text.substring(boundary + 1, hit);
        Matcher negation = NEGATION.matcher(prefix);
        if (!negation.find()) return false;
        // 「没有发热但有胸痛」属于转折后重新肯定，不能被前面的否定词一并作废。
        Matcher contrast = CONTRAST.matcher(prefix);
        while (contrast.find()) {
            if (contrast.start() > negation.start()) return false;
        }
        return true;
    }
}
