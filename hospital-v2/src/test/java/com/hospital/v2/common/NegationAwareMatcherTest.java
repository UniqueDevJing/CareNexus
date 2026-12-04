package com.hospital.v2.common;

import org.junit.jupiter.api.Test;

import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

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
}
