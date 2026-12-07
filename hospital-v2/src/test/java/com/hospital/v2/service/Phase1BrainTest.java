package com.hospital.v2.service;

import com.hospital.v2.controller.DoctorController;
import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Phase 1 核心大脑回归：取消 VISIT_GOAL 死板门槛、阳/阴性事实与驳回反哺、儿童/孕产安全护栏、药品目录检索。 */
@SpringBootTest
@Transactional
class Phase1BrainTest {

    @Autowired
    private CareEpisodeService episodes;
    @Autowired
    private PreTriageService preTriage;
    @Autowired
    private CareCaseFactService facts;
    @Autowired
    private ReActTriageAgent agent;
    @Autowired
    private DoctorController doctorController;
    @Autowired
    private Db db;

    @Test
    void preTriageReadyWithoutRigidVisitGoalKeyword() {
        Map<String, Object> episode = episodes.open(1L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sessionId);

        preTriage.appendUser(sessionId, "嗓子疼两天了，没有发热也没有胸痛");
        PreTriageService.Readiness readiness = preTriage.assessReadiness(sessionId, "");
        assertTrue(readiness.ready(), "无需强迫患者说出“挂号/预约”等词即可进入分诊");
    }

    @Test
    void negativeFactExtractionAndRejectionFeedback() {
        Map<String, Object> episode = episodes.open(1L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sessionId);

        preTriage.appendUser(sessionId, "昨晚开始咳嗽，没有发热、没有胸痛");
        List<Map<String, Object>> factRows = facts.list(episodeId, 1L);
        assertTrue(factRows.stream().anyMatch(f -> "primary_symptom".equals(f.get("fact_key"))
                && "POSITIVE".equals(f.get("polarity"))));
        assertTrue(factRows.stream().anyMatch(f -> "negative_symptom".equals(f.get("fact_key"))
                && "NEGATIVE".equals(f.get("polarity"))));

        long symptomFactId = ((Number) factRows.stream()
                .filter(f -> "primary_symptom".equals(f.get("fact_key")))
                .findFirst().orElseThrow().get("id")).longValue();
        facts.confirm(episodeId, 1L, symptomFactId, false, "patient");

        String context = facts.buildAgentFactContext(episodeId);
        assertTrue(context.contains("禁止采信"));
        assertTrue(context.contains("阴性症状"));
    }

    @Test
    void pediatricGuardrailRedirectsUnder14ToPediatrics() {
        // patient_id=5 为 7 岁儿童（陈果果）
        Map<String, Object> episode = episodes.open(5L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(5L, episodeId);
        episodes.attachSession(episodeId, 5L, sessionId);

        // MockChatModel 对“咳嗽”默认返回 department_id=1（呼吸内科 min_age=14），儿童护栏必须自动重定向至儿科（id=7）
        TriageResult result = agent.triage(sessionId, 5L, "咳嗽三天，没有发热");
        assertEquals(7L, ((Number) result.suggestion().get("department_id")).longValue());
        assertEquals("儿科", result.suggestion().get("department_name"));
    }

    @Test
    void pregnantProfileTriggersEmergencyGuardrailOnAbdominalPain() {
        long pregnantId = db.insert("INSERT INTO patient_profile (user_id, name, gender, age, is_pregnant, gestational_weeks) "
                + "VALUES (3,'孕期测试','女',29,1,16)", Map.of());
        Map<String, Object> episode = episodes.open(pregnantId);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(pregnantId, episodeId);
        episodes.attachSession(episodeId, pregnantId, sessionId);

        TriageResult result = agent.triage(sessionId, pregnantId, "下腹痛一小时");
        assertEquals(1, result.suggestion().get("red_flag"));
        assertEquals("EMERGENCY", result.suggestion().get("urgency_level"));
    }

    @Test
    void doctorDrugCatalogSearchWorks() {
        db.update("DELETE FROM drug_catalog WHERE code='TEST-DRUG-01'", Map.of());
        db.insert("INSERT INTO drug_catalog (code, name, ingredient, spec, unit, price, status) "
                + "VALUES ('TEST-DRUG-01','阿莫西林胶囊','阿莫西林','0.25g*24粒','盒',15.50,'ACTIVE')", Map.of());
        var resp = doctorController.searchDrugs("阿莫西林");
        assertEquals(200, resp.code());
        List<?> list = (List<?>) resp.data();
        assertFalse(list.isEmpty());
    }
}
