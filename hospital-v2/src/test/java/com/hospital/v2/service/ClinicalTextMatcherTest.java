package com.hospital.v2.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ClinicalTextMatcherTest {
    @Test
    void ignoresNegatedSymptomsAndKeepsPositiveClause() {
        assertTrue(ClinicalTextMatcher.hasPositive("没有胸痛、呼吸困难", ClinicalTextMatcher.prioritySafetySignals()));
        assertTrue(ClinicalTextMatcher.hasPositive("没有胸痛和呼吸困难", ClinicalTextMatcher.prioritySafetySignals()));
        assertFalse(ClinicalTextMatcher.hasPositive("没有胸痛", ClinicalTextMatcher.prioritySafetySignals()));
        assertTrue(ClinicalTextMatcher.hasPositive("没有胸痛，但后来喘不上气", ClinicalTextMatcher.prioritySafetySignals()));
        assertEquals("喘不上气", ClinicalTextMatcher.firstPositive("没有胸痛，但后来喘不上气", ClinicalTextMatcher.primarySymptoms()));
    }

    @Test
    void supportsColloquialSymptomsAndChineseListPunctuation() {
        assertEquals("肚子疼", ClinicalTextMatcher.firstPositive("昨晚肚子疼、拉肚子", ClinicalTextMatcher.primarySymptoms()));
        assertEquals("发烧", ClinicalTextMatcher.firstPositive("这两天发烧", ClinicalTextMatcher.primarySymptoms()));
    }

    @Test
    void distinguishesCrisisSignalsFromRoutineSymptoms() {
        assertTrue(ClinicalTextMatcher.hasPositive("我吃了安眠药，已经药物过量", ClinicalTextMatcher.prioritySafetySignals()));
        assertFalse(ClinicalTextMatcher.hasPositive("没有呼吸困难", ClinicalTextMatcher.prioritySafetySignals()));
    }
}
