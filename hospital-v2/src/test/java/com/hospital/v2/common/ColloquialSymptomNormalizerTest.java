package com.hospital.v2.common;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class ColloquialSymptomNormalizerTest {

    @Test
    void detectsColloquialRedFlagsAndRespectsNegation() {
        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("刚才突然胸口疼得厉害，还出冷汗", "胸痛"));
        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("老人突然喘不上气，嘴唇发紫", "呼吸困难"));
        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("早上在厕所晕过去了", "意识障碍"));
        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("这两天拉黑便，头晕乏力", "黑便"));

        assertFalse(
                ColloquialSymptomNormalizer.isPositiveWithSynonyms("没有胸口疼，也没有喘不上气，只是有点咳嗽", "胸痛"));
        assertFalse(
                ColloquialSymptomNormalizer.isPositiveWithSynonyms("没有胸口疼，也没有喘不上气，只是有点咳嗽", "呼吸困难"));
        assertFalse(
                ColloquialSymptomNormalizer.isPositiveWithSynonyms("怀孕20周，没有出血，也没有腹痛，来常规产检", "出血"));
        assertFalse(
                ColloquialSymptomNormalizer.isPositiveWithSynonyms("怀孕20周，没有出血，也没有腹痛，来常规产检", "腹痛"));

        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("大便后肛周疼痛怀疑肛裂", "痔疮"));
        assertTrue(ColloquialSymptomNormalizer.isPositiveWithSynonyms("背部皮下肿物半年", "肿物"));
        assertFalse(ColloquialSymptomNormalizer.isPositiveWithSynonyms("无肛裂，无肛周疼痛", "痔疮"));
    }
}
