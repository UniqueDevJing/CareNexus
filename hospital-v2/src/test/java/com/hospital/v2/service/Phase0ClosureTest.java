package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.CurrentUserService;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/** Phase 0 闭环回归：状态机断链修复、成分级过敏原阻断、家庭多就诊人归属隔离。 */
@SpringBootTest
@Transactional
class Phase0ClosureTest {

    @Autowired private CareEpisodeService episodes;
    @Autowired private PreTriageService preTriage;
    @Autowired private ManualReviewService manualReviews;
    @Autowired private RegistrationService registration;
    @Autowired private PaymentService payments;
    @Autowired private ClinicalOrderService orders;
    @Autowired private CurrentUserService currentUser;
    @Autowired private Db db;

    @Test
    void manualReviewConfirmAdvancesEpisodeToTriaged() {
        Map<String, Object> episode = episodes.open(1L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sessionId);

        long runId =
                db.insert(
                        "INSERT INTO agent_run (session_id, patient_id, status) VALUES (:s,1,'DONE')",
                        Map.of("s", sessionId));
        long sugId =
                db.insert(
                        "INSERT INTO triage_suggestion (run_id, session_id, patient_id, department_id, doctor_id, confidence, red_flag, reason, status) "
                                + "VALUES (:r,:s,1,1,2,0.75,0,'需复核','PENDING')",
                        Map.of("r", runId, "s", sessionId));
        episodes.onTriage(sessionId, false, true, "低置信度待复核");

        manualReviews.resolve(
                Map.of("suggestionId", sugId, "action", "CONFIRM", "note", "确认呼吸内科"),
                new AuthPrincipal(5L, "nurse", "triage_nurse"));

        Map<String, Object> updated = episodes.currentForPatient(episodeId, 1L);
        assertEquals(CareEpisodeService.TRIAGED, updated.get("status"));
        List<?> tasks = (List<?>) updated.get("next_tasks");
        assertFalse(tasks.isEmpty());
    }

    @Test
    void refundCancelsBookedEpisode() {
        Map<String, Object> episode = episodes.open(1L);
        long episodeId = ((Number) episode.get("id")).longValue();
        long sessionId = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sessionId);
        long runId =
                db.insert(
                        "INSERT INTO agent_run (session_id, patient_id, status) VALUES (:s,1,'DONE')",
                        Map.of("s", sessionId));
        long sugId =
                db.insert(
                        "INSERT INTO triage_suggestion (run_id, session_id, patient_id, department_id, doctor_id, confidence, red_flag, reason, status) "
                                + "VALUES (:r,:s,1,1,2,0.95,0,'明确咳嗽','CONFIRMED')",
                        Map.of("r", runId, "s", sessionId));
        episodes.onTriage(sessionId, false, false, "明确咳嗽");

        String workDate =
                LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(35).toString();
        long schedId =
                db.insert(
                        "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                + "VALUES (2,1,:d,'AM',10,10,1)",
                        Map.of("d", workDate));

        Map<String, Object> reg = registration.register(sugId, 1L, schedId);
        long regId = ((Number) reg.get("registration_id")).longValue();
        long billId = ((Number) reg.get("bill_id")).longValue();
        episodes.onBooked(sugId, 1L, regId);

        payments.payBill(billId, 1L, "BALANCE", null, "patient");
        payments.refundBill(billId, "患者改期", "admin");

        Map<String, Object> after = episodes.currentForPatient(episodeId, 1L);
        assertEquals(CareEpisodeService.CANCELLED, after.get("status"));
    }

    @Test
    void drugAllergenTableBlocksCrossAllergy() {
        long patientId =
                db.insert(
                        "INSERT INTO patient_profile (user_id, name, gender, age, allergic_history, balance) "
                                + "VALUES (3,'测试家属','女',60,'阿司匹林过敏',100.00)",
                        Map.of());
        String examDate =
                LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(36).toString();
        long schedId =
                db.insert(
                        "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                + "VALUES (2,1,:d,'PM',10,10,1)",
                        Map.of("d", examDate));
        long regId =
                db.insert(
                        "INSERT INTO registration (patient_id, department_id, doctor_id, schedule_id, work_date, period, status, payment_status) "
                                + "VALUES (:p,1,2,:s,:d,'PM','PAID','PAID')",
                        Map.of("p", patientId, "s", schedId, "d", examDate));

        db.insert(
                "INSERT INTO drug_catalog (code, name, ingredient, spec, unit, price, status) "
                        + "VALUES ('ASPIRIN_TEST','阿司匹林肠溶片','阿司匹林','100mg*30','盒',18.00,'ACTIVE')",
                Map.of());
        BizException ex =
                assertThrows(
                        BizException.class,
                        () ->
                                orders.createPrescription(
                                        Map.of(
                                                "registrationId", regId,
                                                "patientId", patientId,
                                                "items",
                                                        List.of(
                                                                Map.of(
                                                                        "drugCode", "ASPIRIN_TEST",
                                                                        "dosage", "0.3g",
                                                                        "frequency", "bid",
                                                                        "days", 3,
                                                                        "quantity", 1))),
                                        2L));
        assertTrue(ex.getMessage().contains("过敏史"));
    }

    @Test
    void familyProfileOwnershipAndIsolation() {
        long childId =
                db.insert(
                        "INSERT INTO patient_profile (user_id, name, gender, age, relation, is_default) "
                                + "VALUES (3,'张小宝','男',6,'CHILD',0)",
                        Map.of());
        AuthPrincipal user3 = new AuthPrincipal(3L, "patient", "patient");
        assertEquals(childId, currentUser.patientId(user3, childId));
        assertThrows(BizException.class, () -> currentUser.patientId(user3, 2L));
    }
}
