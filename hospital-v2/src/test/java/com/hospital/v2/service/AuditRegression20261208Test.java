package com.hospital.v2.service;

import com.hospital.v2.controller.PatientController;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class AuditRegression20261208Test {
    @Autowired CareCaseFactService facts;
    @Autowired PreTriageService chat;
    @Autowired PatientController patientController;
    @Autowired Db db;

    @Test void insomniaMustBecomePrimaryFact() {
        var actual = facts.extract("晚上睡不着，持续一个月");
        System.out.println("AUDIT insomnia facts=" + actual);
        assertNotNull(actual.get("primary_symptom"));
    }
    @Test void correctionMustReplaceNegatedDuration() {
        var actual = facts.extract("不是三天，是一个月");
        System.out.println("AUDIT correction facts=" + actual);
        assertEquals("一个月", actual.get("duration"));
    }
    @Test void routineMedicationMentionMustNotTriggerCrisis() {
        boolean actual = chat.hasPrioritySafetySignal("医生给我开了安眠药，按医嘱服用，没有服药过量");
        System.out.println("AUDIT routineMedication priority=" + actual);
        assertFalse(actual);
    }
    @Test void concreteDurationMustSurviveFollowup() {
        long session = chat.startSession(1L);
        chat.appendUser(session, "晚上睡不着，持续一个月，想预约门诊");
        String question = chat.generateReply(session, "晚上睡不着，持续一个月，想预约门诊");
        chat.appendUser(session, "没有");
        var actual = chat.assessReadiness(session, "没有");
        System.out.println("AUDIT followup question=" + question + "; readiness=" + actual);
        assertTrue(actual.ready());
    }
    @Test void emergencySignalsRemainActive() {
        for (String input : new String[]{"服药过量", "过量服用安眠药", "吞服大量安眠药", "安眠药吃了一把", "我现在胸痛"}) {
            assertTrue(chat.hasPrioritySafetySignal(input), input);
        }
        assertFalse(chat.hasPrioritySafetySignal("没有服药过量，也没有胸痛"));
    }
    @Test void correctionsAndNegationsRemainSeparate() {
        assertEquals("一个月", facts.extract("并非三天，而是一个月").get("duration"));
        assertEquals("三天", facts.extract("咳嗽三天，头痛一天").get("duration"));
        assertNull(facts.extract("没有睡不着").get("primary_symptom"));
        assertEquals("睡不着", facts.extract("晚上睡不着一个月").get("primary_symptom"));
    }
    @Test void selfConfirmTriageMustSucceedForPendingSuggestion() {
        long session = chat.startSession(1L);
        long runId = db.insert("INSERT INTO agent_run (session_id, patient_id, status) VALUES (:s, 1, 'DONE')", Map.of("s", session));
        long sugId = db.insert("INSERT INTO triage_suggestion (run_id, session_id, patient_id, department_id, doctor_id, confidence, red_flag, status) VALUES (:r, :s, 1, 1, 1, 0.70, 0, 'PENDING')", Map.of("r", runId, "s", session));
        var res = patientController.selfConfirmTriage(new PatientController.SelfConfirmRequest(sugId, 1L, 1L), new AuthPrincipal(3L, "patient", "patient"));
        assertEquals(200, res.code());
        Map<String, Object> updated = db.queryOne("SELECT status, department_id, doctor_id FROM triage_suggestion WHERE id=:id", Map.of("id", sugId));
        assertEquals("CONFIRMED", updated.get("status"));
        assertNotNull(updated.get("doctor_id"));
    }}
