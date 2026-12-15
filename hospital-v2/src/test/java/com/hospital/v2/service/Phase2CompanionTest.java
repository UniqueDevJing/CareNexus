package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/** Phase 2 回归：混合 RAG 切片与检索、口语同义词工具检索、报告出齐回诊、诊后用药随访闭环。 */
@SpringBootTest
@Transactional
class Phase2CompanionTest {

    @Autowired private KnowledgeService knowledge;
    @Autowired private ToolCenter tools;
    @Autowired private CareEpisodeService episodes;
    @Autowired private PreTriageService preTriage;
    @Autowired private ClinicalOrderService orders;
    @Autowired private PaymentService payments;
    @Autowired private MedicalRecordService records;
    @Autowired private Db db;

    @Test
    void knowledgeAutoChunkingAndHybridRetrieval() {
        String longDoc = "支气管哮喘急性发作评估：".repeat(35) + "核心关键指标：呼气峰流速低于预计值 50%。";
        long docId = knowledge.addDoc(1L, "哮喘长文档测试", longDoc);
        List<Map<String, Object>> segments =
                db.query(
                        "SELECT id, section_ref FROM knowledge_segment WHERE doc_id=:d ORDER BY id",
                        Map.of("d", docId));
        assertTrue(segments.size() >= 2, "长文档应自动切片为多条知识片段");

        List<Map<String, Object>> hits = knowledge.retrieve("呼气峰流速", 1L, 3);
        assertFalse(hits.isEmpty(), "已审核指南应通过混合 RRF 检索命中");
    }

    @Test
    void toolCenterExpandsColloquialSynonyms() {
        String deptRes =
                tools.execute("department_query", "{\"keyword\":\"嗓子疼\"}", null, null, "manual");
        assertTrue(deptRes.contains("耳鼻喉科"), "口语“嗓子疼”应通过同义词自动匹配到耳鼻喉科");

        String sympRes =
                tools.execute("symptom_tag_search", "{\"keyword\":\"拉稀\"}", null, null, "manual");
        assertTrue(sympRes.contains("腹泻"), "口语“拉稀”应通过同义词自动匹配到腹泻标签");
    }

    @Test
    void allExamsReadyAndPostVisitFollowUpFlow() {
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
                                + "VALUES (:r,:s,1,1,2,0.95,0,'咳嗽','CONFIRMED')",
                        Map.of("r", runId, "s", sessionId));
        episodes.onTriage(sessionId, false, false, "咳嗽");

        LocalDate slotDate = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(40);
        while (db.queryOne(
                                "SELECT id FROM registration WHERE patient_id=1 AND work_date=:d AND period='AM' "
                                        + "AND status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')",
                                Map.of("d", slotDate))
                        != null
                || db.queryOne(
                                "SELECT id FROM doctor_schedule WHERE doctor_id=2 AND work_date=:d AND period='AM'",
                                Map.of("d", slotDate))
                        != null) {
            slotDate = slotDate.plusDays(1);
        }
        String date = slotDate.toString();
        long schedId =
                db.insert(
                        "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                                + "VALUES (2,1,:d,'AM',10,10,1)",
                        Map.of("d", date));
        long regId =
                db.insert(
                        "INSERT INTO registration (suggestion_id, patient_id, department_id, doctor_id, schedule_id, work_date, period, status, payment_status) "
                                + "VALUES (:sug,1,1,2,:sched,:d,'AM','PAID','PAID')",
                        Map.of("sug", sugId, "sched", schedId, "d", date));
        episodes.onBooked(sugId, 1L, regId);
        episodes.advance(
                episodeId,
                CareEpisodeService.CHECKED_IN,
                "PATIENT_CHECKED_IN",
                "PATIENT",
                1L,
                "ci:" + regId,
                "签到",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.IN_CONSULTATION,
                "CONSULTATION_STARTED",
                "DOCTOR",
                2L,
                "cs:" + regId,
                "接诊",
                null);

        Map<String, Object> exam =
                orders.createExam(
                        Map.of(
                                "registrationId",
                                regId,
                                "patientId",
                                1L,
                                "itemName",
                                "血常规",
                                "itemCode",
                                "CBC"),
                        2L);
        payments.payBill(
                ((Number) exam.get("bill_id")).longValue(), 1L, "BALANCE", null, "patient");
        orders.recordExamResult(((Number) exam.get("id")).longValue(), "白细胞正常", 5L, "triage_nurse");

        List<Map<String, Object>> tasksAfterExam = episodes.openTasks(episodeId);
        assertTrue(
                tasksAfterExam.stream()
                        .anyMatch(t -> "RETURN_FOR_REVIEW".equals(t.get("task_type"))));

        long recordId =
                records.saveDraft(
                        Map.of(
                                "registration_id",
                                regId,
                                "patient_id",
                                1L,
                                "doctor_id",
                                2L,
                                "chief_complaint",
                                "咳嗽3天",
                                "diagnosis",
                                "急性支气管炎",
                                "treatment",
                                "对症止咳"));
        records.submit(recordId, regId);

        List<Map<String, Object>> followUpTasks = episodes.openTasks(episodeId);
        assertTrue(
                followUpTasks.stream()
                        .anyMatch(t -> "POST_VISIT_FOLLOW_UP".equals(t.get("task_type"))));

        Map<String, Object> afterFollowUp =
                episodes.submitFollowUp(episodeId, 1L, "WORSENED", "夜间体温升至38.8℃");
        assertEquals(CareEpisodeService.FOLLOW_UP, afterFollowUp.get("status"));
        assertTrue(
                episodes.openTasks(episodeId).stream()
                        .anyMatch(t -> "RECONSULT_RECOMMENDED".equals(t.get("task_type"))));
    }
}
