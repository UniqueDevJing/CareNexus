package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 回归测试：模型不得自行断言危急征象。
 *
 * <p>背景：真实模型模式下，患者只说「头痛两天，没有发热、呼吸困难、胸痛、意识异常」，
 * 规则引擎判定 red_flag=0、推荐神经内科，模型却写出
 * 「头痛持续两天且存在蛛网膜下腔出血等危急征象风险，需优先急诊科评估」——
 * 患者端会看到这句没有上下文依据、且与推荐科室自相矛盾的描述。
 */
class CriticalClaimGuardTest {

    @Test
    @DisplayName("规则未命中时，断言危急征象的句子必须被去掉")
    void removesCriticalAssertionWhenNoRedFlag() {
        String reason = "头痛持续两天且存在蛛网膜下腔出血等危急征象风险，需优先急诊科评估，神经内科副主任医师号源暂无，故改挂神经内科主治医师";
        String out = CriticalClaimGuard.sanitize(reason, false, "神经内科");
        assertFalse(out.contains("蛛网膜下腔出血"), "不应保留危急征象断言：" + out);
        assertFalse(out.contains("优先急诊科"), "不应保留急诊建议：" + out);
        assertTrue(out.contains("神经内科"), "应保留正常的科室说明：" + out);
    }

    @Test
    @DisplayName("整句都是危急断言时，用只陈述事实的模板兜底，不能留空")
    void fallsBackToFactualTemplate() {
        String reason = "存在蛛网膜下腔出血等危急征象风险，需优先急诊科评估。";
        String out = CriticalClaimGuard.sanitize(reason, false, "神经内科");
        assertFalse(out.contains("蛛网膜"), out);
        assertFalse(out.contains("急诊"), out);
        assertTrue(out.contains("神经内科"), out);
    }

    @Test
    @DisplayName("规则命中红旗时原样保留，急诊指引不能被删掉")
    void keepsTextWhenRedFlagHit() {
        String reason = "出现胸痛压榨感，存在急性冠脉综合征等危急征象风险，需优先急诊科评估。";
        String out = CriticalClaimGuard.sanitize(reason, true, "急诊科");
        assertTrue(out.contains("急诊科评估"), "红旗命中时不得改写：" + out);
    }

    @Test
    @DisplayName("没有危急断言的正常理由原样通过")
    void passesThroughNormalReason() {
        String reason = "根据已核验的工具结果，推荐症状[头痛]对应的科室与医生。";
        assertTrue(CriticalClaimGuard.sanitize(reason, false, "神经内科").equals(reason));
    }

    @Test
    @DisplayName("免责类提示（症状加重需就医）不应被误删")
    void keepsGenericSafetyAdvice() {
        String reason = "头痛持续两天，建议神经内科就诊；如症状加重请及时就医。";
        String out = CriticalClaimGuard.sanitize(reason, false, "神经内科");
        assertTrue(out.contains("及时就医"), out);
    }

    @Test
    @DisplayName("否定式表述（无危急征象）必须保留，不能当成断言删掉")
    void keepsNegatedCriticalStatement() {
        String reason = "患者主诉为非特异性头痛，无危急征象，符合神经内科常规就诊指征。";
        String out = CriticalClaimGuard.sanitize(reason, false, "神经内科");
        assertTrue(out.contains("无危急征象"), "否定式表述应保留：" + out);
        assertTrue(out.contains("神经内科"), out);
    }

    @Test
    @DisplayName("否定与断言混在一句时，只删断言部分")
    void removesOnlyAssertivePartInMixedSentence() {
        String reason = "无发热，但存在蛛网膜下腔出血等危急征象风险，需优先急诊科评估。";
        String out = CriticalClaimGuard.sanitize(reason, false, "神经内科");
        assertFalse(out.contains("蛛网膜"), out);
        assertFalse(out.contains("优先急诊"), out);
    }

    @Test
    @DisplayName("未命中规则时，提示词必须明确禁止模型断言危急征象")
    void promptForbidsCriticalAssertionWhenNoRuleHit() {
        String prompt = CriticalClaimGuard.promptDirective(null);
        assertTrue(prompt.contains("未命中任何危急征象规则"), prompt);
        assertTrue(prompt.contains("禁止"), prompt);
    }

    @Test
    @DisplayName("命中规则时，提示词必须要求直接转急诊")
    void promptDemandsEmergencyWhenRuleHit() {
        String prompt = CriticalClaimGuard.promptDirective("急性胸痛");
        assertTrue(prompt.contains("急性胸痛"), prompt);
        assertTrue(prompt.contains("立即转急诊科"), prompt);
    }
}
