package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * 预问诊安全门禁与红旗规则表对齐。
 *
 * <p>回归背景：预问诊只认约 30 个硬编码危机词，而分诊引擎走 red_flag_rule（24 条规则 / 百余关键词 +
 * 口语同义词）。卒中主诉"一边脸歪"在预问诊阶段不命中安全信号，被完备性门禁以"信息尚不完整"挡回，
 * 既拿不到急诊指引，也走不到红旗拦截。本测试锁定：规则表命中的红旗主诉必须通过预问诊安全门禁并进入 分诊红旗处置；否定句与普通主诉不得被误伤；后台新增规则对预问诊立即生效。
 */
@SpringBootTest
@Transactional
class PreTriageSafetyGateAlignmentTest {

    @Autowired PreTriageService preTriage;
    @Autowired ReActTriageAgent agent;
    @Autowired Db db;

    @Test
    void redFlagComplaintsFromRuleTablePassPreTriageSafetyGate() {
        for (String text :
                new String[] {
                    "一边脸歪",
                    "突然口角歪斜、说话含糊、右手拿不住东西",
                    "解大量黑便三次，站起来眼前发黑",
                    "抽风了",
                    "胸口疼得厉害",
                    "刚才突然左侧肢体偏瘫、言语不清",
                    "产后第三天阴道突然大量出血，眼前发黑心慌"
                }) {
            assertTrue(preTriage.hasPrioritySafetySignal(text), "红旗主诉必须被预问诊安全门禁识别：" + text);
        }
    }

    @Test
    void sessionAwareGateUsesProfilePregnancyAndPostpartumContext() {
        long pid =
                db.insert(
                        "INSERT INTO patient_profile (name, gender, age, is_pregnant) "
                                + "VALUES ('孕产妇', '女', 28, 1)",
                        Map.of());
        long sid = preTriage.startSession(pid);
        assertTrue(
                preTriage.hasPrioritySafetySignal(sid, "今天有点出血，没有腹痛"),
                "档案妊娠 + 出血必须通过安全门禁，即使文本没提怀孕");
        assertFalse(preTriage.hasPrioritySafetySignal(sid, "今天有点咳嗽，没有出血"), "档案妊娠但无出血/腹痛不得误触发产科急症");

        TriageResult res = agent.triage(sid, pid, "产后第三天阴道突然大量出血，眼前发黑心慌");
        assertEquals(1, res.suggestion().get("red_flag"), "产后大出血必须命中红旗");
        assertEquals("EMERGENCY", res.suggestion().get("urgency_level"));
    }

    @Test
    void negatedAndRoutineComplaintsAreNotEscalated() {
        for (String text :
                new String[] {
                    "无胸痛",
                    "否认抽搐",
                    "没有口角歪斜，就是有点头晕",
                    "医生给我开了安眠药，按医嘱服用，没有服药过量",
                    "最近视物模糊两天，眼睛干涩",
                    "咳嗽三天，没有胸痛、无发热、否认呼吸困难",
                    "大便后滴鲜血还有点肛周疼痛，怀疑痔疮肛裂"
                }) {
            assertFalse(preTriage.hasPrioritySafetySignal(text), "否定句/普通主诉不得触发危机接管：" + text);
        }
    }

    @Test
    void strokeComplaintIsNotTurnedAwayByReadinessGateAndReachesRedFlagTriage() {
        long sid = preTriage.startSession(1L);
        String complete = preTriage.triageComplaint(sid, "一边脸歪");
        PreTriageService.Readiness readiness = preTriage.assessReadiness(sid, complete);
        assertFalse(readiness.ready(), "单轮只给主诉时确实缺持续时间/伴随症状（完备性门禁仍生效）");
        assertTrue(preTriage.hasPrioritySafetySignal(complete), "但红旗主诉必须放行到分诊，而不是回 400 要求补信息");

        TriageResult res = agent.triage(sid, 1L, complete);
        assertEquals(1, res.suggestion().get("red_flag"), "放行后必须命中红旗并转急诊");
        assertEquals("EMERGENCY", res.suggestion().get("urgency_level"));
        assertFalse((Boolean) res.suggestion().get("can_register"));
    }

    @Test
    void preTriageChatEscalatesStrokeComplaintToCrisisTakeover() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "一边脸歪");
        String reply = preTriage.generateReply(sid, "一边脸歪");
        assertTrue(reply.contains("120") && reply.contains("急诊"), reply);
        assertFalse(reply.contains("12356"), "卒中属于躯体急症，不得输出心理援助热线：" + reply);
        assertTrue(preTriage.isLocked(sid), "红旗主诉命中危机信号后必须锁会话并交临床接管");
        String summary =
                String.valueOf(
                        db.queryOne(
                                        "SELECT summary FROM pre_triage_session WHERE id=:id",
                                        Map.of("id", sid))
                                .get("summary"));
        assertTrue(summary.contains("120"), summary);
        assertFalse(summary.contains("12356"), "锁会话原因同样不得混入心理援助热线：" + summary);
    }

    @Test
    void selfHarmComplaintStillGetsPsychologicalHotlineAndCrisisTask() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "我不想活了");
        String reply = preTriage.generateReply(sid, "我不想活了");
        assertTrue(reply.contains("120") && reply.contains("12356"), reply);
        assertTrue(preTriage.isLocked(sid));
        String summary =
                String.valueOf(
                        db.queryOne(
                                        "SELECT summary FROM pre_triage_session WHERE id=:id",
                                        Map.of("id", sid))
                                .get("summary"));
        assertTrue(summary.contains("12356"), summary);
    }

    @Test
    void obstetricRedFlagsRespectPreparationAndPastHistoryScope() {
        // 备孕 ≠ 妊娠：不得把备孕期间的腹痛当成孕期急症
        assertFalse(preTriage.hasPrioritySafetySignal("备孕期间有点腹痛"), "备孕语境不得触发产科急症");
        assertFalse(preTriage.hasPrioritySafetySignal("备孕很久了，最近月经推迟十二天想做早孕检查"));
        // 既往史从句不代表当前症状
        assertFalse(
                preTriage.hasPrioritySafetySignal("以前产后大出血过，这次只是感冒咳嗽"), "既往产后出血史 + 当前无关主诉不得触发危机接管");
        // 第三人称亲属妊娠与患者本人症状无关
        assertFalse(preTriage.hasPrioritySafetySignal("我爱人怀孕了，我有点头痛"));
        // 当前真实的孕期/产后出血腹痛仍必须命中
        assertTrue(preTriage.hasPrioritySafetySignal("怀孕了，今天有点腹痛和出血"));
        assertTrue(preTriage.hasPrioritySafetySignal("产后三个月，今天突然大量出血"));
    }

    @Test
    void broadSeedKeywordsNoLongerFlagRoutineComplaintsAtTriage() {
        long sid = preTriage.startSession(1L);
        TriageResult routine = agent.triage(sid, 1L, "医生开了安眠药，按医嘱每晚一片，睡眠还行");
        assertEquals(0, routine.suggestion().get("red_flag"), "按医嘱服安眠药不是中毒急症");

        long sid2 = preTriage.startSession(1L);
        TriageResult overdose = agent.triage(sid2, 1L, "刚误服了一大把安眠药，现在嗜睡叫不醒");
        assertEquals(1, overdose.suggestion().get("red_flag"), "过量服药必须仍命中红旗");

        long sid3 = preTriage.startSession(1L);
        TriageResult blurred = agent.triage(sid3, 1L, "最近视物模糊两天，眼睛干涩");
        assertEquals(0, blurred.suggestion().get("red_flag"), "单纯视物模糊不是高血压急症");

        long sid4 = preTriage.startSession(1L);
        TriageResult hypertensive = agent.triage(sid4, 1L, "突然血压骤升到210，视物模糊伴剧烈头痛呕吐");
        assertEquals(1, hypertensive.suggestion().get("red_flag"), "高血压急症组合征象必须仍命中红旗");
    }

    @Test
    void adminAddedRedFlagRuleTakesEffectInPreTriageWithoutCodeChange() {
        db.update(
                "INSERT INTO red_flag_rule (name, keywords, level, advice) VALUES (:name,:keywords,:level,:advice)",
                Map.of(
                        "name", "测试危象",
                        "keywords", "测试危象甲乙丙",
                        "level", 1,
                        "advice", "测试处置建议"));
        assertTrue(preTriage.hasPrioritySafetySignal("我今天出现了测试危象甲乙丙"));
        Map<String, Object> row =
                db.queryOne(
                        "SELECT name FROM red_flag_rule WHERE keywords=:k", Map.of("k", "测试危象甲乙丙"));
        assertNotNull(row);
    }
}
