package com.hospital.v2.common;

import static org.junit.jupiter.api.Assertions.*;

import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class NegationAwareMatcherTest {
    private static final Pattern SYMPTOMS = Pattern.compile("胸闷|胸痛|咳嗽|腹痛|头晕|发热|呼吸困难");

    @Test
    void deniedSymptomIsNotExtracted() {
        assertNull(NegationAwareMatcher.firstPositive("我喘不上气两天了，没有胸痛", SYMPTOMS));
        assertNull(NegationAwareMatcher.firstPositive("头晕两天了，没有发热，没有胸痛", Pattern.compile("发热|胸痛")));
    }

    @Test
    void positiveSymptomIsExtractedByPosition() {
        assertEquals("头晕", NegationAwareMatcher.firstPositive("我头晕两天了，没有发热，没有胸痛", SYMPTOMS));
        assertEquals("咳嗽", NegationAwareMatcher.firstPositive("咳嗽三天，没有发热", SYMPTOMS));
    }

    @Test
    void enumeratedDenialCoversEveryItem() {
        // 「没有 A、B」「没有 A 和 B」都否认整组并列项，顿号与连词不能截断否定作用域。
        assertFalse(NegationAwareMatcher.isPositive("咳嗽三天，没有发热、呼吸困难", "呼吸困难"));
        assertFalse(NegationAwareMatcher.isPositive("咳嗽三天，没有发热和呼吸困难", "呼吸困难"));
    }

    @Test
    void contrastAfterNegationRestoresTheMention() {
        assertTrue(NegationAwareMatcher.isPositive("咳嗽三天，没有发热，但呼吸困难", "呼吸困难"));
        assertTrue(NegationAwareMatcher.isPositive("没有胸痛，不过腹痛很明显", "腹痛"));
    }

    @Test
    void denialOnlyAppliesInsideItsOwnClause() {
        assertTrue(NegationAwareMatcher.isPositive("没有发热，胸痛两天了", "胸痛"));
        assertTrue(NegationAwareMatcher.isPositive("无发热；呼吸困难", "呼吸困难"));
    }

    @Test
    void keywordMustActuallyAppear() {
        assertFalse(NegationAwareMatcher.isPositive("我头晕两天了", "胸痛"));
        assertNull(NegationAwareMatcher.firstPositive(null, SYMPTOMS));
    }

    @Test
    void extendedPrefixNegationsAreHandled() {
        assertFalse(NegationAwareMatcher.isPositive("咳嗽三天，并未发热", "发热"));
        assertFalse(NegationAwareMatcher.isPositive("并无胸痛", "胸痛"));
        assertFalse(NegationAwareMatcher.isPositive("尚未出现呼吸困难", "呼吸困难"));
    }

    @Test
    void postNegationSuppressesSymptom() {
        assertFalse(NegationAwareMatcher.isPositive("胸痛已排除，目前只有咳嗽", "胸痛"));
        assertTrue(NegationAwareMatcher.isPositive("胸痛已排除，目前只有咳嗽", "咳嗽"));
        assertFalse(NegationAwareMatcher.isPositive("发热不存在", "发热"));
        assertFalse(NegationAwareMatcher.isPositive("呼吸困难是没有的", "呼吸困难"));
    }

    @Test
    void conditionalAndHypotheticalMentionsAreSuppressed() {
        assertFalse(NegationAwareMatcher.isPositive("如果出现胸痛怎么办", "胸痛"));
        assertFalse(NegationAwareMatcher.isPositive("担心发热", "发热"));
        assertTrue(NegationAwareMatcher.isPositive("如果出现胸痛怎么办，我现在头晕", "头晕"));
    }

    @Test
    void thirdPersonHistoryDoesNotTriggerPatientSymptom() {
        assertFalse(NegationAwareMatcher.isPositive("父亲有胸痛史，我只是咳嗽", "胸痛"));
        assertTrue(NegationAwareMatcher.isPositive("父亲有胸痛史，我只是咳嗽", "咳嗽"));
        assertTrue(NegationAwareMatcher.isPositive("父亲有胸痛史但我现在也胸痛", "胸痛"));
    }

    @Test
    void spousePregnancyDoesNotMarkPatientAsPregnant() {
        // 配偶妊娠不是患者本人妊娠；男性患者自述「我老婆怀孕了」不应触发孕期红旗。
        assertFalse(NegationAwareMatcher.isPositive("我老婆怀孕了，我肚子痛", "怀孕"));
        assertTrue(NegationAwareMatcher.isPositive("我老婆怀孕了，我肚子痛", "肚子痛"));
        assertFalse(NegationAwareMatcher.isPositive("妻子怀孕，我咳嗽", "怀孕"));
        // 本人妊娠仍然阳性
        assertTrue(NegationAwareMatcher.isPositive("我怀孕了，肚子痛", "怀孕"));
    }

    @Test
    void adjacentBuNegatesTheFollowingKeywordOnly() {
        // 「不想死」不是「想死」；但同一句里的其他症状仍按肯定处理。
        assertFalse(NegationAwareMatcher.isPositive("我不想死，只是失眠", "想死"));
        assertFalse(NegationAwareMatcher.isPositive("我并不想自杀", "想自杀"));
        assertTrue(NegationAwareMatcher.isPositive("我不想死，但胸口剧痛", "胸口剧痛"));
        // 「不舒服」这类用法里的「不」不紧贴关键词，不得吞掉后面的症状。
        assertTrue(NegationAwareMatcher.isPositive("不舒服胸痛", "胸痛"));
        // 关键词自身以「不」开头时不受影响。
        assertTrue(NegationAwareMatcher.isPositive("不想活了", "不想活了"));
    }

    @Test
    void childIsTreatedAsThePatientNotAsThirdPerson() {
        // 产品用"儿童档案"承载儿科患者，家长代述时"孩子/宝宝"就是患者本人，
        // 不能当作第三人称史实而把主诉吞掉。
        assertTrue(NegationAwareMatcher.isPositive("孩子高热39.8度突然惊厥抽搐两分钟", "抽搐"));
        assertTrue(NegationAwareMatcher.isPositive("孩子6岁发热38.4度伴流涕咳嗽两天", "发热"));
        assertTrue(NegationAwareMatcher.isPositive("宝宝2岁，轻微腹泻一天，无高热", "腹泻"));
        assertFalse(NegationAwareMatcher.isPositive("孩子8岁轻度咳嗽两天，没有抽搐", "抽搐"));
    }
}
