package com.hospital.v2.service;

import com.hospital.v2.common.ColloquialSymptomNormalizer;
import com.hospital.v2.common.NegationAwareMatcher;
import com.hospital.v2.dao.Db;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 红旗规则表（red_flag_rule）的唯一匹配入口。
 *
 * <p>分诊引擎（{@link ReActTriageAgent}）与预问诊安全门禁（{@link PreTriageService}）共用这一份实现：
 * 规则表由管理员在后台维护，两处各抄一份词表迟早会分叉——预问诊门禁曾只认约 30 个硬编码词， 而规则表已有 24 条规则 / 百余关键词与口语同义词，导致"一边脸歪"这类卒中主诉在预问诊阶段
 * 被当成"信息尚不完整"挡回，走不到红旗拦截。统一走规则表后，后台新增/修改规则会同时作用于两处。
 *
 * <p>匹配仍经 {@link ColloquialSymptomNormalizer#isPositiveWithSynonyms}，口语同义词与否定作用域
 * （"无胸痛""否认抽搐""父亲有胸痛史"）语义与分诊引擎完全一致。孕产相关红旗（孕期出血/腹痛、 产后出血）依赖档案与文本组合判断，也集中在这里，避免预问诊门禁漏掉产后大出血这类文本里
 * 没有"孕"字的产科急症。
 */
public final class RedFlagRuleMatcher {

    /** 命中的红旗规则：规则名、命中的关键词（脱敏后可用于任务详情）、级别与处置建议。 */
    public record Match(String ruleName, String keyword, int level, String advice) {}

    private static final String OBSTETRIC_ADVICE = "孕期出血或腹痛需要立即由急诊/妇产科医生评估，避免自行用药";
    private static final String POSTPARTUM_ADVICE = "产后出血需要立即由急诊/妇产科医生评估，避免自行用药";

    /** 备孕/孕前语境：不等于已妊娠，判断"孕"字前先剔除，避免"备孕期间有点腹痛"被当成孕期急症。 */
    private static final Pattern PREGNANCY_PREP =
            Pattern.compile("(备孕|孕前|准备怀孕|计划怀孕|打算怀孕|想要孩子|要孩子)");

    /** 既往史从句：以前/曾经/既往/…过/…史 引导的片段不代表当前症状（如"以前产后大出血过，这次只是感冒咳嗽"）。 */
    private static final Pattern HISTORY_CLAUSE =
            Pattern.compile(
                    "(以前|曾经|既往|过去|去年|前年|多年前|几年前|小时候|曾患|有过|得过|[\\u4e00-\\u9fa5]{1,4}史(?!上))");

    private static final Pattern CLAUSE_SPLIT = Pattern.compile("[，,。.；;！!？?、\\n]+");

    private RedFlagRuleMatcher() {}

    /** 仅按文本匹配：规则表关键词 + 文本自述的孕产状态。未命中返回 null。 */
    public static Match firstMatch(Db db, String text) {
        return firstMatch(db, text, false);
    }

    /**
     * 按文本与档案匹配：先判孕产相关红旗（档案妊娠或文本提及怀孕/产后 + 出血/腹痛），再扫规则表。
     *
     * @param pregnantInProfile 患者档案 is_pregnant；预问诊会话可从 patient_profile 解析后传入
     */
    public static Match firstMatch(Db db, String text, boolean pregnantInProfile) {
        if (text == null || text.isBlank()) return null;
        Match obstetric = obstetricMatch(text, pregnantInProfile);
        if (obstetric != null) return obstetric;
        if (db == null) return null;
        List<Map<String, Object>> rules =
                db.query("SELECT id, name, keywords, level, advice FROM red_flag_rule", Map.of());
        if (rules == null || rules.isEmpty()) return null;
        for (Map<String, Object> rule : rules) {
            Object rawKeywords = rule.get("keywords");
            if (rawKeywords == null) continue;
            for (String candidate : String.valueOf(rawKeywords).split(",")) {
                String keyword = candidate.trim();
                if (keyword.isBlank()) continue;
                if (!ColloquialSymptomNormalizer.isPositiveWithSynonyms(text, keyword)) continue;
                int level = rule.get("level") instanceof Number n ? n.intValue() : 1;
                Object name = rule.get("name");
                Object advice = rule.get("advice");
                return new Match(
                        name == null ? "危急征象" : String.valueOf(name),
                        keyword,
                        level,
                        advice == null ? "请立即联系急诊或人工医生" : String.valueOf(advice));
            }
        }
        return null;
    }

    /**
     * 孕产相关红旗：妊娠（档案或文本）合并出血/腹痛；产后（分娩后/剖腹产后/坐月子等）合并出血/腹痛。 文本中的否定与口语同义词（"没有出血""肚子疼"）沿用统一匹配语义。
     *
     * <p>只对"当前症状"生效：先剔除既往史从句（"以前产后大出血过"）与备孕/孕前语境（"备孕期间"）， 避免把历史事件或未妊娠状态误判为当前产科急症。
     */
    private static Match obstetricMatch(String text, boolean pregnantInProfile) {
        String current = currentSymptomText(text);
        if (current.isBlank()) return null;
        boolean pregnantMentioned =
                NegationAwareMatcher.isPositive(current, "怀孕")
                        || NegationAwareMatcher.isPositive(current, "妊娠")
                        || NegationAwareMatcher.isPositive(current, "孕周")
                        || NegationAwareMatcher.isPositive(current, "孕妇")
                        || NegationAwareMatcher.isPositive(current, "孕");
        boolean postpartum =
                NegationAwareMatcher.isPositive(current, "产后")
                        || NegationAwareMatcher.isPositive(current, "分娩后")
                        || NegationAwareMatcher.isPositive(current, "剖腹产后")
                        || NegationAwareMatcher.isPositive(current, "剖宫产后")
                        || NegationAwareMatcher.isPositive(current, "顺产后")
                        || NegationAwareMatcher.isPositive(current, "坐月子")
                        || NegationAwareMatcher.isPositive(current, "月子里");
        if (!pregnantInProfile && !pregnantMentioned && !postpartum) return null;
        String bleeding = positiveSynonym(current, "出血");
        String pain = positiveSynonym(current, "腹痛");
        if (postpartum && bleeding != null) {
            return new Match("产后出血", bleeding, 1, POSTPARTUM_ADVICE);
        }
        if (postpartum && pain != null) {
            return new Match("产后出血腹痛", pain, 1, POSTPARTUM_ADVICE);
        }
        if ((pregnantInProfile || pregnantMentioned) && bleeding != null) {
            return new Match("孕期出血腹痛", bleeding, 1, OBSTETRIC_ADVICE);
        }
        if ((pregnantInProfile || pregnantMentioned) && pain != null) {
            return new Match("孕期出血腹痛", pain, 1, OBSTETRIC_ADVICE);
        }
        return null;
    }

    /** 只保留当前症状相关从句：剔除既往史从句，并去掉备孕/孕前等未妊娠语境。 */
    static String currentSymptomText(String text) {
        if (text == null || text.isBlank()) return "";
        StringBuilder sb = new StringBuilder();
        for (String clause : CLAUSE_SPLIT.split(text)) {
            if (clause.isBlank() || HISTORY_CLAUSE.matcher(clause).find()) continue;
            sb.append(clause).append('，');
        }
        return PREGNANCY_PREP.matcher(sb.toString()).replaceAll("");
    }

    /** 肯定陈述了标准词（含口语同义词）时返回该标准词，否则返回 null。 */
    private static String positiveSynonym(String text, String standardKeyword) {
        return ColloquialSymptomNormalizer.isPositiveWithSynonyms(text, standardKeyword)
                ? standardKeyword
                : null;
    }
}
