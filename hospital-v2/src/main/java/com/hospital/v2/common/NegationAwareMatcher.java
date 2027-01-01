package com.hospital.v2.common;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 否定感知的关键词匹配。 临床文本里「没有胸痛」「无发热、呼吸困难」都是患者明确否认， 关键词命中必须先确认它没有被否定词覆盖，否则会把患者否认的症状当成主诉或危急征象。
 * 分诊、事实抽取与预问诊共用这一份实现，避免各处各写一套而出现语义漂移。
 */
public final class NegationAwareMatcher {
    private static final Pattern NEGATION =
            Pattern.compile("(没有|无|否认|未见|未有|未出现|并未|并无|尚未|不曾|不伴|排除)");
    private static final Pattern POST_NEGATION =
            Pattern.compile("^\\s*(?:是|均|都)?(?:未见|未发现|已排除|排除|不存在|没有的?|并未出现)");
    private static final Pattern CONDITIONAL = Pattern.compile("(如果|假如|要是|万一|一旦|倘若|担心|害怕|假设|若)");
    private static final Pattern THIRD_PERSON =
            Pattern.compile(
                    "(父亲|母亲|爸爸|妈妈|爷爷|奶奶|外公|外婆|家族|家人|家属|朋友|同事|妻子|丈夫|老婆|老公|媳妇|配偶|爱人)");
    private static final Pattern SELF_SUBJECT = Pattern.compile("(我|本人|患者|自己)");
    private static final Pattern CONTRAST = Pattern.compile("(但|但是|不过|而是|却)");

    /** 否定作用域的分句边界。顿号与「和/及」属于同一句内的并列， 否定必须继续覆盖后面的并列项（「没有发热、呼吸困难」两个都被否认），不能在此截断。 */
    private static final char[] CLAUSE_BOUNDARIES = {
        '，', ',', '。', ';', '；', '！', '？', '!', '?', '\n'
    };

    private NegationAwareMatcher() {}

    /** 关键词是否被患者肯定陈述；被否定、后置否定、条件假设、第三人称主语或未出现都返回 false。 */
    public static boolean isPositive(String text, String keyword) {
        if (text == null || keyword == null || keyword.isBlank()) return false;
        int from = 0;
        while (from < text.length()) {
            int hit = text.indexOf(keyword, from);
            if (hit < 0) return false;
            int end = hit + keyword.length();
            if (!negated(text, hit, end)) return true;
            from = end;
        }
        return false;
    }

    /** 返回按出现位置第一个被肯定陈述的关键词；全部被否定或未出现时返回 null。 */
    public static String firstPositive(String text, Pattern keywords) {
        if (text == null || keywords == null) return null;
        Matcher matcher = keywords.matcher(text);
        while (matcher.find()) {
            if (!negated(text, matcher.start(), matcher.end())) return matcher.group();
        }
        return null;
    }

    private static boolean negated(String text, int hit, int end) {
        int startBoundary = -1;
        int endBoundary = text.length();
        for (char punctuation : CLAUSE_BOUNDARIES) {
            startBoundary = Math.max(startBoundary, text.lastIndexOf(punctuation, hit - 1));
            int nextPunct = text.indexOf(punctuation, end);
            if (nextPunct >= 0) {
                endBoundary = Math.min(endBoundary, nextPunct);
            }
        }
        String prefix = text.substring(startBoundary + 1, hit);
        String suffix = text.substring(end, endBoundary);

        // 紧贴关键词的「不」：「我不想死」「并不想自杀」里的关键词不是肯定陈述。
        // 只认紧邻前缀末尾（分句边界已截断），「不舒服，胸痛」里逗号后的胸痛不受影响；
        // 关键词本身以「不」开头的（如「不想活了」）前缀为空，不受此规则影响。
        if (prefix.stripTrailing().endsWith("不")) return true;

        // 后置否定：「胸痛已排除」「发热不存在」「呼吸困难是没有的」
        if (POST_NEGATION.matcher(suffix).find()) return true;

        // 前置否定（转折词可重新肯定：「没有发热但有胸痛」）
        Matcher negation = NEGATION.matcher(prefix);
        if (negation.find() && !hasContrastAfter(prefix, negation.start())) return true;

        // 条件假设句：「如果出现胸痛怎么办」「担心胸痛」
        Matcher conditional = CONDITIONAL.matcher(prefix);
        if (conditional.find() && !hasContrastAfter(prefix, conditional.start())) return true;

        // 第三人称/家族史：「父亲有胸痛史」，但同分句后续出现「我/本人」则仍算患者陈述
        Matcher thirdPerson = THIRD_PERSON.matcher(prefix);
        if (thirdPerson.find()) {
            String afterSubject = prefix.substring(thirdPerson.end());
            if (!SELF_SUBJECT.matcher(afterSubject).find()) return true;
        }
        return false;
    }

    private static boolean hasContrastAfter(String prefix, int index) {
        Matcher contrast = CONTRAST.matcher(prefix);
        while (contrast.find()) {
            if (contrast.start() > index) return true;
        }
        return false;
    }
}
