package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.common.BizException;
import com.hospital.v2.config.RegistrationExpiryScheduler;
import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import com.hospital.v2.security.AuthPrincipal;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** 集成测试：在 H2 零依赖上下文中跑通 ReAct 分诊 + 危急硬拦截 + 挂号乐观锁。 */
@SpringBootTest
class HospitalV2FlowTest {

    @Autowired private PreTriageService preTriage;
    @Autowired private ReActTriageAgent agent;
    @Autowired private RegistrationService registration;
    @Autowired private ManualReviewService manualReviews;
    @Autowired private PaymentService payments;
    @Autowired private ClinicalOrderService orders;
    @Autowired private KnowledgeService knowledge;
    @Autowired private DashboardService dashboard;
    @Autowired private CareEpisodeService episodes;
    @Autowired private CareCaseFactService facts;
    @Autowired private MedicalRecordService records;
    @Autowired private Db db;
    @Autowired private RegistrationExpiryScheduler expiryScheduler;

    @BeforeEach
    void keepFixtureSchedulesInTheFuture() {
        List<Map<String, Object>> schedules =
                db.query("SELECT id FROM doctor_schedule WHERE doctor_id=6 ORDER BY id", Map.of());
        for (int i = 0; i < schedules.size(); i++) {
            db.update(
                    "UPDATE doctor_schedule SET work_date=:date WHERE id=:id",
                    Map.of(
                            "date",
                            LocalDate.now().plusDays(20L + i),
                            "id",
                            schedules.get(i).get("id")));
        }
    }

    @Test
    void dashboard_exposes_patient_effort_and_agent_metrics() {
        Map<String, Object> overview = dashboard.overview();
        assertTrue(overview.containsKey("avgConversationTurns"));
        assertTrue(overview.containsKey("manualInterventionRate"));
        assertTrue(overview.containsKey("avgAgentLatencyMs"));
    }

    @Test
    void supplemental_answer_preserves_persisted_risk_context() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "突发胸痛大汗");
        preTriage.appendUser(sid, "没有发热");
        assertTrue(preTriage.memorySummary(sid).contains("突发胸痛大汗"));
        assertTrue(preTriage.memorySummary(sid).contains("没有发热"));
        String complaint = preTriage.triageComplaint(sid, "没有发热");
        assertEquals("突发胸痛大汗，没有发热", complaint);
        assertEquals(1, agent.triage(sid, 1L, complaint).suggestion().get("red_flag"));
        assertEquals("突发胸痛大汗，没有发热，无过敏史", preTriage.triageComplaint(sid, "无过敏史"));
    }

    @Test
    void triage_requires_explicit_safety_response_not_just_a_risk_symptom() {
        long sid = preTriage.startSession(1L);
        assertFalse(preTriage.assessReadiness(sid, "胸闷").ready());
        preTriage.appendUser(sid, "胸闷");
        preTriage.appendUser(sid, "三天");
        assertFalse(preTriage.assessReadiness(sid, null).ready());
        preTriage.appendUser(sid, "发热三天，想预约门诊");
        assertFalse(preTriage.assessReadiness(sid, null).ready(), "主诉发热不能代替其他风险筛查回答");
        preTriage.appendUser(sid, "没有呼吸困难、胸痛和意识异常");
        assertTrue(preTriage.assessReadiness(sid, null).ready());
    }

    @Test
    void streaming_chat_keeps_incomplete_intake_in_question_state() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "胸闷");
        StringBuilder reply = new StringBuilder();
        boolean handled =
                preTriage.streamReply(
                        sid, "胸闷", reply::append, ignored -> {}, error -> fail(error));

        assertTrue(handled, "未完成事实收集时应由确定性门槛直接处理，不调用模型流");
        assertTrue(reply.toString().contains("从什么时候开始"));
        assertFalse(reply.toString().contains("信息已齐全"));
        assertEquals(2, preTriage.history(sid).size(), "追问必须落库，刷新后仍可恢复");
    }

    @Test
    void ready_chat_explains_the_real_next_step_without_claiming_triage_started() {
        long sid = preTriage.startSession(1L);
        String reply = preTriage.generateReply(sid, "胸闷三天，反复出现，没有发热和呼吸困难，想预约门诊");

        assertTrue(reply.contains("点击「生成分诊与号源建议」"));
        assertFalse(reply.contains("正在为您匹配"), "聊天接口没有调用分诊时不能声称已开始匹配");
        assertFalse(reply.contains("以前有没有类似"), "已满足事实门槛时不能继续返回追问");
    }

    @Test
    void vague_duration_words_do_not_satisfy_the_duration_gate() {
        long sid = preTriage.startSession(1L);
        assertFalse(preTriage.assessReadiness(sid, "失眠，持续，想预约门诊，没有胸痛").ready());
    }

    @Test
    void short_safety_answer_is_accepted_only_after_the_assistant_asked_the_risk_question() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "失眠一个月，想预约门诊");
        String question = preTriage.generateReply(sid, "失眠一个月，想预约门诊");
        assertTrue(question.contains("有没有发热"));
        preTriage.appendUser(sid, "没有");
        assertTrue(preTriage.assessReadiness(sid, null).ready());
    }

    @Test
    void ambiguous_positive_safety_answer_does_not_pass_without_naming_the_symptom() {
        long sid = preTriage.startSession(1L);
        preTriage.appendUser(sid, "失眠一个月，想预约门诊");
        preTriage.generateReply(sid, "失眠一个月，想预约门诊");
        preTriage.appendUser(sid, "有");
        assertFalse(preTriage.assessReadiness(sid, null).ready());
    }

    @Test
    void natural_duration_expression_is_not_asked_again() {
        long sid = preTriage.startSession(1L);
        String reply = preTriage.generateReply(sid, "三个月以来长期晚上睡不着");

        assertFalse(reply.contains("从什么时候开始"), "已表达“三个月以来/长期”时不能重复追问时长");
        assertTrue(reply.contains("发热") && reply.contains("呼吸困难"), "时长已识别后应进入安全伴随症状确认，而不是答非所问");
    }

    @Test
    void last_night_is_a_valid_onset_and_is_not_asked_again() {
        long episodeId = ((Number) episodes.openFresh(1L).get("id")).longValue();
        long sid = preTriage.startSession(1L, episodeId);
        String reply = preTriage.generateReply(sid, "我从昨晚开始胸闷，活动后更明显");

        assertFalse(reply.contains("从什么时候开始"), "“昨晚开始”已经表达发作时间，不应重复追问");
        assertTrue(reply.contains("发热") || reply.contains("呼吸困难"), "下一步应进入安全伴随症状确认");
    }

    @Test
    void patient_text_is_projected_to_confirmable_case_facts() {
        long episodeId = ((Number) episodes.openFresh(1L).get("id")).longValue();
        long sid = preTriage.startSession(1L, episodeId);
        preTriage.appendUser(sid, "我从昨晚开始胸闷，活动后更明显");

        List<Map<String, Object>> rows = facts.list(episodeId, 1L);
        assertTrue(
                rows.stream()
                        .anyMatch(
                                row ->
                                        "onset_time".equals(row.get("fact_key"))
                                                && "昨晚".equals(row.get("fact_value"))));
        Map<String, Object> onset =
                rows.stream()
                        .filter(row -> "onset_time".equals(row.get("fact_key")))
                        .findFirst()
                        .orElseThrow();
        Map<String, Object> confirmed =
                facts.confirm(
                        episodeId,
                        1L,
                        ((Number) onset.get("id")).longValue(),
                        true,
                        "patient-test");
        assertEquals("CONFIRMED", confirmed.get("status"));
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) total FROM operation_audit WHERE action='CASE_FACT_CONFIRMED' AND target=:target",
                                                Map.of(
                                                        "target",
                                                        "care_case_fact:" + onset.get("id")))
                                        .get("total"))
                        .intValue());
        assertThrows(
                BizException.class, () -> facts.list(episodeId, 2L), "事实必须与就医事件和患者双重绑定，不能跨患者读取");
    }

    @Test
    void concrete_duration_wins_over_vague_duration_marker() {
        long episodeId = ((Number) episodes.openFresh(1L).get("id")).longValue();
        long sid = preTriage.startSession(1L, episodeId);
        preTriage.appendUser(sid, "晚上睡不着，持续一个月");

        assertTrue(
                facts.list(episodeId, 1L).stream()
                        .anyMatch(
                                row ->
                                        "duration".equals(row.get("fact_key"))
                                                && "一个月".equals(row.get("fact_value"))),
                "具体时长必须优先于“持续”写入事实台账");
    }

    @Test
    void normal_triage_returns_valid_department() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "咳嗽一周，夜间加重");
        Map<String, Object> sug = r.suggestion();
        assertNotNull(sug);
        assertTrue(((Number) sug.get("department_id")).longValue() > 0, "应给出有效科室");
        assertNotNull(sug.get("doctor_id"));
        assertNotNull(sug.get("suggested_date"));
        assertEquals(0, ((Number) sug.get("red_flag")).intValue(), "普通症状不应触发危急");
    }

    @Test
    void care_episode_links_intake_triage_slots_and_is_idempotent() {
        Map<String, Object> opened = episodes.open(1L);
        long episodeId = ((Number) opened.get("id")).longValue();
        long sessionId = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sessionId);

        TriageResult result = agent.triage(sessionId, 1L, "咳嗽一周，夜间加重");
        long suggestionId = ((Number) result.suggestion().get("suggestion_id")).longValue();
        episodes.onTriage(sessionId, false, false, "症状与科室匹配");
        assertEquals(
                CareEpisodeService.TRIAGED,
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", episodeId))
                        .get("status"));

        // 同一回调重复到达时不得重复创建患者任务或事件。
        episodes.onTriage(sessionId, false, false, "症状与科室匹配");
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) total FROM agent_task WHERE episode_id=:id AND task_type='SELECT_SLOT' AND status='OPEN'",
                                                Map.of("id", episodeId))
                                        .get("total"))
                        .intValue());

        episodes.onSlotsLoaded(suggestionId, 1L, true);
        assertEquals(
                CareEpisodeService.SLOT_PROPOSED,
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", episodeId))
                        .get("status"));
        episodes.onSlotsLoaded(suggestionId, 1L, true);
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) total FROM agent_task WHERE episode_id=:id AND task_type='SELECT_SLOT' AND status='OPEN'",
                                                Map.of("id", episodeId))
                                        .get("total"))
                        .intValue());
        assertTrue(
                episodes.timeline(episodeId, 1L).stream()
                        .anyMatch(row -> "TRIAGE_COMPLETED".equals(row.get("event_type"))));
    }

    @Test
    void care_episode_rejects_illegal_direct_transition() {
        Map<String, Object> opened = episodes.open(2L);
        long episodeId = ((Number) opened.get("id")).longValue();
        assertThrows(
                BizException.class,
                () ->
                        episodes.advance(
                                episodeId,
                                CareEpisodeService.COMPLETED,
                                "TEST_INVALID",
                                "SYSTEM",
                                null,
                                "invalid-transition-" + episodeId,
                                "非法跳转",
                                null));
    }

    @Test
    void care_episode_can_reach_completed_after_doctor_finishes_booked_visit() {
        long episodeId = ((Number) episodes.open(1L).get("id")).longValue();
        episodes.advance(
                episodeId,
                CareEpisodeService.TRIAGED,
                "TEST_TRIAGED",
                "SYSTEM",
                null,
                "flow-triaged-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.SLOT_PROPOSED,
                "TEST_SLOTS",
                "SYSTEM",
                null,
                "flow-slots-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.BOOKED,
                "TEST_BOOKED",
                "PATIENT",
                1L,
                "flow-booked-" + episodeId,
                "",
                null);
        assertThrows(
                BizException.class,
                () ->
                        episodes.advance(
                                episodeId,
                                CareEpisodeService.COMPLETED,
                                "TEST_INVALID_COMPLETED",
                                "DOCTOR",
                                null,
                                "flow-invalid-completed-" + episodeId,
                                "",
                                null));
        episodes.advance(
                episodeId,
                CareEpisodeService.CHECKED_IN,
                "TEST_CHECKED_IN",
                "PATIENT",
                1L,
                "flow-checkin-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.IN_CONSULTATION,
                "TEST_CONSULTATION",
                "DOCTOR",
                null,
                "flow-consultation-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.COMPLETED,
                "TEST_COMPLETED",
                "DOCTOR",
                null,
                "flow-completed-" + episodeId,
                "",
                null);
        assertEquals(
                CareEpisodeService.COMPLETED,
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", episodeId))
                        .get("status"));
    }

    @Test
    void booked_episode_can_be_cancelled_without_reopening_tasks() {
        long episodeId = ((Number) episodes.open(1L).get("id")).longValue();
        episodes.advance(
                episodeId,
                CareEpisodeService.TRIAGED,
                "TEST_TRIAGED",
                "SYSTEM",
                null,
                "cancel-triaged-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.SLOT_PROPOSED,
                "TEST_SLOTS",
                "SYSTEM",
                null,
                "cancel-slots-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.BOOKED,
                "TEST_BOOKED",
                "PATIENT",
                1L,
                "cancel-booked-" + episodeId,
                "",
                null);
        episodes.advance(
                episodeId,
                CareEpisodeService.CANCELLED,
                "TEST_CANCELLED",
                "FRONTDESK",
                null,
                "cancel-done-" + episodeId,
                "",
                null);
        assertEquals(
                CareEpisodeService.CANCELLED,
                db.queryOne("SELECT status FROM care_episode WHERE id=:id", Map.of("id", episodeId))
                        .get("status"));
        assertEquals(
                0,
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) total FROM agent_task WHERE episode_id=:id AND status='OPEN'",
                                                Map.of("id", episodeId))
                                        .get("total"))
                        .intValue());
    }

    @Test
    void fresh_consultation_archives_previous_intake_instead_of_resuming_it() {
        Map<String, Object> oldEpisode = episodes.open(1L);
        long oldEpisodeId = ((Number) oldEpisode.get("id")).longValue();
        long oldSessionId = preTriage.startSession(1L, oldEpisodeId);
        episodes.attachSession(oldEpisodeId, 1L, oldSessionId);
        preTriage.appendUser(oldSessionId, "旧咨询症状");

        Map<String, Object> freshEpisode = episodes.openFresh(1L);
        long freshEpisodeId = ((Number) freshEpisode.get("id")).longValue();

        assertNotEquals(oldEpisodeId, freshEpisodeId);
        assertEquals(
                "DONE",
                db.queryOne(
                                "SELECT status FROM pre_triage_session WHERE id=:id",
                                Map.of("id", oldSessionId))
                        .get("status"));
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT locked FROM pre_triage_session WHERE id=:id",
                                                Map.of("id", oldSessionId))
                                        .get("locked"))
                        .intValue());
        assertEquals(
                CareEpisodeService.CANCELLED,
                db.queryOne(
                                "SELECT status FROM care_episode WHERE id=:id",
                                Map.of("id", oldEpisodeId))
                        .get("status"));
        assertEquals(
                freshEpisodeId, ((Number) episodes.latestForPatient(1L).get("id")).longValue());
    }

    @Test
    void critical_complaint_hard_routes_to_emergency() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "突发胸痛大汗");
        Map<String, Object> sug = r.suggestion();
        assertEquals(5L, ((Number) sug.get("department_id")).longValue(), "危急应硬转急诊科(id=5)");
        assertEquals(1, ((Number) sug.get("red_flag")).intValue());
    }

    @Test
    void negated_red_flag_keywords_do_not_route_to_emergency() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "咳嗽三天，没有发热和呼吸困难，想预约门诊");
        // 「没有发热和呼吸困难」中的并列项都在否定作用域内，不得误转急诊。
        assertEquals(0, ((Number) r.suggestion().get("red_flag")).intValue());
        assertNotEquals("EMERGENCY", r.suggestion().get("availability_status"));
    }

    @Test
    void duplicate_registration_rejected() {
        long sid = preTriage.startSession(2L);
        TriageResult r = agent.triage(sid, 2L, "头痛眩晕");
        long suggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        db.update(
                "UPDATE triage_suggestion SET status='CONFIRMED' WHERE id=:id",
                Map.of("id", suggestionId));
        // 第一次挂号成功
        assertDoesNotThrow(() -> registration.register(suggestionId, 2L));
        // 同一建议重复挂号应抛业务异常（乐观锁 + 唯一约束）
        assertThrows(BizException.class, () -> registration.register(suggestionId, 2L));
    }

    @Test
    void unpaid_registration_expiry_releases_bill_and_slot_atomically() {
        long schedule =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',1,0,1)",
                        Map.of("date", LocalDate.now().plusDays(300)));
        long registrationId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(1,1,1,:schedule,:date,'AM','AWAITING_PAYMENT','UNPAID')",
                        Map.of("schedule", schedule, "date", LocalDate.now().plusDays(300)));
        long billId = payments.createRegistrationBill(registrationId, 1L, new BigDecimal("10.00"));
        db.update(
                "UPDATE registration SET create_time=DATEADD('MINUTE',-20,CURRENT_TIMESTAMP) WHERE id=:id",
                Map.of("id", registrationId));

        expiryScheduler.expireUnpaidRegistrations();

        assertEquals(
                "EXPIRED",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));
        assertEquals(
                "CANCELLED",
                db.queryOne("SELECT status FROM bill WHERE id=:id", Map.of("id", billId))
                        .get("status"));
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT remain_num FROM doctor_schedule WHERE id=:id",
                                                Map.of("id", schedule))
                                        .get("remain_num"))
                        .intValue());
        expiryScheduler.expireUnpaidRegistrations();
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT remain_num FROM doctor_schedule WHERE id=:id",
                                                Map.of("id", schedule))
                                        .get("remain_num"))
                        .intValue(),
                "重复扫描不能重复释放号源");
    }

    @Test
    void finishing_visit_requires_a_complete_record() {
        long registrationId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(1,1,1,1,:date,'AM','PAID','PAID')",
                        Map.of("date", LocalDate.now().plusDays(400)));
        assertThrows(BizException.class, () -> records.finishVisit(registrationId));
        Map<String, Object> body =
                new HashMap<>(
                        Map.of(
                                "registration_id",
                                registrationId,
                                "patient_id",
                                1,
                                "doctor_id",
                                1,
                                "chief_complaint",
                                "胸闷",
                                "present_illness",
                                "三天",
                                "diagnosis",
                                "待排查",
                                "treatment",
                                "观察并复诊"));
        long recordId = records.saveDraft(body);
        records.finishVisit(registrationId);
        assertEquals("SUBMITTED", records.detail(recordId).get("status"));
        assertEquals(
                "DONE",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));
    }

    @Test
    void available_slots_hide_period_already_booked_by_same_patient() {
        LocalDate date = LocalDate.now().plusDays(1);
        long sessionId = preTriage.startSession(1L);
        long doctorId =
                db.insert(
                        "INSERT INTO doctor(name,department_id,title,specialty,good_at) "
                                + "VALUES('预约过滤测试医生',4,'主治医师','测试专科','号源过滤')",
                        Map.of());
        long runId =
                db.insert(
                        "INSERT INTO agent_run(session_id,patient_id,status) VALUES(:session,:patient,'DONE')",
                        Map.of("session", sessionId, "patient", 1L));
        long suggestionId =
                db.insert(
                        "INSERT INTO triage_suggestion(run_id,session_id,patient_id,department_id,doctor_id,confidence,red_flag,reason,status) "
                                + "VALUES(:run,:session,:patient,4,:doctor,0.9,0,'测试分诊','CONFIRMED')",
                        Map.of(
                                "run", runId, "session", sessionId, "patient", 1L, "doctor",
                                doctorId));
        long bookedSlot =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(:doctor,4,:date,'AM',20,20,1)",
                        Map.of("doctor", doctorId, "date", date));
        long openSlot =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(:doctor,4,:date,'PM',20,20,1)",
                        Map.of("doctor", doctorId, "date", date));
        db.insert(
                "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                        + "VALUES(1,4,:doctor,:schedule,:date,'AM','PAID','UNPAID')",
                Map.of("doctor", doctorId, "schedule", bookedSlot, "date", date));

        List<Map<String, Object>> slots = registration.availableSlots(suggestionId, 1L);
        assertTrue(
                slots.stream().noneMatch(row -> ((Number) row.get("id")).longValue() == bookedSlot),
                "已占用的同日同时段不能再次展示为可预约号源");
        assertTrue(
                slots.stream().anyMatch(row -> ((Number) row.get("id")).longValue() == openSlot),
                "患者仍应看到同日未占用的其他时段");
        BizException conflict =
                assertThrows(
                        BizException.class,
                        () -> registration.register(suggestionId, 1L, bookedSlot));
        assertEquals("您已预约该日期该时段，请到就医进展查看现有预约", conflict.getMessage());
    }

    @Test
    @SuppressWarnings("unchecked")
    void available_slots_split_uses_actual_total_quota() {
        LocalDate date = LocalDate.now().plusDays(777);
        long sessionId = preTriage.startSession(1L);
        long doctorId =
                db.insert(
                        "INSERT INTO doctor(name,department_id,title,specialty,good_at) "
                                + "VALUES(:name,4,'主治医师','测试专科','号源配额')",
                        Map.of("name", "配额测试医生" + (System.nanoTime() % 1000000)));
        long runId =
                db.insert(
                        "INSERT INTO agent_run(session_id,patient_id,status) VALUES(:session,:patient,'DONE')",
                        Map.of("session", sessionId, "patient", 1L));
        long suggestionId =
                db.insert(
                        "INSERT INTO triage_suggestion(run_id,session_id,patient_id,department_id,doctor_id,confidence,red_flag,reason,status) "
                                + "VALUES(:run,:session,:patient,4,:doctor,0.9,0,'号源配额测试','CONFIRMED')",
                        Map.of(
                                "run", runId, "session", sessionId, "patient", 1L, "doctor",
                                doctorId));
        long scheduleId =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(:doctor,4,:date,'AM',7,5,1)",
                        Map.of("doctor", doctorId, "date", date));
        Map<String, Object> row =
                registration.availableSlots(suggestionId, 1L).stream()
                        .filter(item -> ((Number) item.get("id")).longValue() == scheduleId)
                        .findFirst()
                        .orElseThrow();
        List<Map<String, Object>> windows = (List<Map<String, Object>>) row.get("time_slots");
        assertEquals(
                7,
                windows.stream().mapToInt(w -> ((Number) w.get("total")).intValue()).sum(),
                "分时段总配额应等于排班真实 total_num，而不是固定 20");
        assertEquals(
                5,
                windows.stream().mapToInt(w -> ((Number) w.get("remain")).intValue()).sum(),
                "分时段余号之和应等于排班真实 remain_num");
        assertTrue(
                windows.stream().allMatch(w -> ((Number) w.get("remain")).intValue() >= 0),
                "余号不得为负");
    }

    @Test
    void nurse_question_waits_for_patient_then_reopens_queue() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "咳嗽一周，信息需要人工核对");
        long suggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        // 让测试明确覆盖人工队列状态，而不是依赖当前 Mock 模型是否返回低置信度。
        db.update(
                "UPDATE triage_suggestion SET status='PENDING' WHERE id=:id",
                Map.of("id", suggestionId));

        Map<String, Object> asked =
                manualReviews.resolve(
                        Map.of(
                                "suggestionId", suggestionId,
                                "action", "REQUEST_INFO",
                                "note", "请补充症状开始时间以及是否伴随发热"),
                        new AuthPrincipal(99L, "nurse-test", "nurse"));
        assertEquals("NEED_MORE_INFO", asked.get("status"));
        assertEquals(
                "NEED_MORE_INFO",
                db.queryOne(
                                "SELECT status FROM triage_suggestion WHERE id=:id",
                                Map.of("id", suggestionId))
                        .get("status"));

        preTriage.appendUser(sid, "从昨晚开始，没有发热");
        manualReviews.reopenAfterPatientReply(sid);
        assertEquals(
                "PENDING",
                db.queryOne(
                                "SELECT status FROM triage_suggestion WHERE id=:id",
                                Map.of("id", suggestionId))
                        .get("status"));
    }

    @Test
    void manual_review_persists_reviewer_role_feedback_and_time() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "咳嗽一周，信息需要人工核对");
        long suggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        db.update(
                "UPDATE triage_suggestion SET status='PENDING' WHERE id=:id",
                Map.of("id", suggestionId));

        Map<String, Object> resolved =
                manualReviews.resolve(
                        Map.of(
                                "suggestionId", suggestionId,
                                "action", "REQUEST_INFO",
                                "note", "请补充症状开始时间以及是否伴随发热"),
                        new AuthPrincipal(99L, "nurse-test", "triage_nurse"));
        assertEquals("NEED_MORE_INFO", resolved.get("status"));

        Map<String, Object> row =
                db.queryOne(
                        "SELECT reviewer, reviewer_role, review_note, review_time FROM triage_suggestion WHERE id=:id",
                        Map.of("id", suggestionId));
        assertEquals("nurse-test", row.get("reviewer"));
        assertEquals("triage_nurse", row.get("reviewer_role"));
        assertTrue(String.valueOf(row.get("review_note")).contains("请补充症状开始时间"));
        assertNotNull(row.get("review_time"));
    }

    @Test
    void nurse_rejection_locks_session_and_ends_ambiguous_flow() {
        long sid = preTriage.startSession(1L);
        TriageResult r = agent.triage(sid, 1L, "信息无法确认，需要人工服务");
        long suggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        db.update(
                "UPDATE triage_suggestion SET status='PENDING' WHERE id=:id",
                Map.of("id", suggestionId));

        Map<String, Object> rejected =
                manualReviews.resolve(
                        Map.of(
                                "suggestionId", suggestionId,
                                "action", "REJECT",
                                "note", "无法安全确认普通预约，转门诊人工服务"),
                        new AuthPrincipal(99L, "nurse-test", "nurse"));
        assertEquals("REJECTED", rejected.get("status"));
        Map<String, Object> session =
                db.queryOne(
                        "SELECT status, locked FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sid));
        assertEquals("LOCKED", session.get("status"));
        assertEquals(1, ((Number) session.get("locked")).intValue());
    }

    @Test
    void red_flag_review_requires_escalation_and_keeps_emergency_task_open() {
        long episodeId = ((Number) episodes.open(1L).get("id")).longValue();
        long sid = preTriage.startSession(1L, episodeId);
        episodes.attachSession(episodeId, 1L, sid);
        TriageResult r = agent.triage(sid, 1L, "突发胸痛并伴有呼吸困难");
        episodes.onTriage(sid, true, false, String.valueOf(r.suggestion().get("reason")));
        long suggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        db.update(
                "UPDATE triage_suggestion SET status='PENDING' WHERE id=:id",
                Map.of("id", suggestionId));

        Map<String, Object> escalated =
                manualReviews.resolve(
                        Map.of(
                                "suggestionId", suggestionId,
                                "action", "ESCALATE",
                                "note", "已联系急诊团队，等待临床人员完成交接"),
                        new AuthPrincipal(99L, "nurse-test", "nurse"));
        assertEquals("ESCALATED", escalated.get("status"));
        assertEquals(
                "ESCALATED",
                db.queryOne(
                                "SELECT status FROM triage_suggestion WHERE id=:id",
                                Map.of("id", suggestionId))
                        .get("status"));
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT COUNT(*) total FROM agent_task WHERE task_type='EMERGENCY_ESCALATION' AND status='OPEN' "
                                                        + "AND episode_id=(SELECT episode_id FROM pre_triage_session WHERE id=:session)",
                                                Map.of("session", sid))
                                        .get("total"))
                        .intValue());
    }

    @Test
    void evidence_retrieval_exposes_source_and_blocks_unreviewed_uploads() {
        Map<String, Object> asthma =
                knowledge.listDocs(1L).stream()
                        .filter(row -> "支气管哮喘诊疗要点".equals(row.get("title")))
                        .findFirst()
                        .orElseThrow();
        assertEquals("SOURCE_VERIFIED", asthma.get("review_status"));
        assertEquals("OFFICIAL_GUIDELINE", asthma.get("authority_level"));
        assertTrue(String.valueOf(asthma.get("source_url")).startsWith("https://"));

        long uploadId = knowledge.addDoc(1L, "未核验测试资料", "这是一段未登记来源的测试内容");
        assertEquals(
                "PENDING_REVIEW",
                db.queryOne(
                                "SELECT review_status FROM knowledge_doc WHERE id=:id",
                                Map.of("id", uploadId))
                        .get("review_status"));

        List<Map<String, Object>> hits = knowledge.retrieve("哮喘如何评估和管理", 1L, 10);
        assertFalse(hits.isEmpty());
        assertTrue(
                hits.stream()
                        .allMatch(
                                hit ->
                                        Set.of("SOURCE_VERIFIED", "CLINICIAN_APPROVED")
                                                        .contains(hit.get("review_status"))
                                                && String.valueOf(hit.get("source_url"))
                                                        .startsWith("https://")
                                                && hit.get("source_notice") != null));
        assertTrue(
                hits.stream()
                        .noneMatch(hit -> uploadId == ((Number) hit.get("doc_id")).longValue()));

        List<Map<String, Object>> capped = knowledge.retrieve("哮喘如何评估和管理", 1L, 10000);
        assertTrue(capped.size() <= 20, "RAG retrieval must enforce an absolute topK cap");
    }

    @Test
    void knowledge_review_persists_provenance_and_rejects_unverified_promotion() {
        long uploadId = knowledge.addDoc(1L, "来源闭环测试资料", "用于验证来源登记与审核状态流转");

        assertThrows(
                BizException.class,
                () -> knowledge.reviewDoc(uploadId, "SOURCE_VERIFIED", "缺少来源", "admin", Map.of()));

        // 来源登记与审核通过分离：先登记，再单独核验。
        knowledge.reviewDoc(
                uploadId,
                "PENDING_REVIEW",
                "登记来源",
                "admin",
                Map.of(
                        "sourceOrganization",
                        "国家卫生健康委",
                        "sourceUrl",
                        "https://www.nhc.gov.cn/example-guideline",
                        "sourceVersion",
                        "2025版"));
        Map<String, Object> verified =
                knowledge.reviewDoc(uploadId, "SOURCE_VERIFIED", "管理员核验", "admin", Map.of());
        assertEquals("SOURCE_VERIFIED", verified.get("review_status"));
        assertEquals("国家卫生健康委", verified.get("source_organization"));
        assertEquals("https://www.nhc.gov.cn/example-guideline", verified.get("source_url"));
        assertEquals("2025版", verified.get("source_version"));

        Map<String, Object> approved =
                knowledge.reviewDoc(uploadId, "CLINICIAN_APPROVED", "医生复核通过", "doctor", Map.of());
        assertEquals("CLINICIAN_APPROVED", approved.get("review_status"));
        assertEquals("国家卫生健康委", approved.get("source_organization"));
    }

    @Test
    void balance_payment_is_atomic_and_refundable() {
        db.update(
                "UPDATE patient_profile SET balance=:balance WHERE id=:id",
                Map.of("balance", new BigDecimal("100.00"), "id", 1L));
        LocalDate date = LocalDate.now().plusDays(80);
        long scheduleId =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',1,1,1)",
                        Map.of("date", date));
        long registrationId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(1,1,1,:schedule,:date,'AM','AWAITING_PAYMENT','UNPAID')",
                        Map.of("schedule", scheduleId, "date", date));
        long billId = payments.createRegistrationBill(registrationId, 1L, new BigDecimal("12.50"));

        payments.payBill(billId, 1L, "BALANCE", null);
        assertEquals(
                "PAID",
                db.queryOne("SELECT status FROM bill WHERE id=:id", Map.of("id", billId))
                        .get("status"));
        assertEquals(
                new BigDecimal("87.50"),
                db.queryOne("SELECT balance FROM patient_profile WHERE id=1", Map.of())
                        .get("balance"));
        assertThrows(BizException.class, () -> payments.payBill(billId, 1L, "BALANCE", null));

        payments.refundBill(billId, "测试退费");
        assertEquals(
                "REFUNDED",
                db.queryOne("SELECT status FROM bill WHERE id=:id", Map.of("id", billId))
                        .get("status"));
        assertEquals(
                new BigDecimal("100.00"),
                db.queryOne("SELECT balance FROM patient_profile WHERE id=1", Map.of())
                        .get("balance"));
        assertEquals(
                "CANCELLED",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));
        assertEquals(
                1,
                ((Number)
                                db.queryOne(
                                                "SELECT remain_num FROM doctor_schedule WHERE id=:id",
                                                Map.of("id", scheduleId))
                                        .get("remain_num"))
                        .intValue());
    }

    @Test
    void unsupported_third_party_payment_is_rejected_before_any_ledger_write() {
        long billId = payments.createExaminationBill(9001L, 1L, new BigDecimal("8.00"));
        assertThrows(
                BizException.class,
                () -> payments.payBill(billId, 1L, "WECHAT", "client-forged-trade-no"));
        assertEquals(
                "UNPAID",
                db.queryOne("SELECT status FROM bill WHERE id=:id", Map.of("id", billId))
                        .get("status"));
        assertTrue(
                db.query("SELECT id FROM payment_record WHERE bill_id=:id", Map.of("id", billId))
                        .isEmpty());
    }

    @Test
    void paid_clinical_orders_reach_pharmacy_and_are_dispensed_once() {
        db.update("UPDATE patient_profile SET balance=100.00 WHERE id=1", Map.of());
        LocalDate date = LocalDate.now().plusDays(40);
        while (db.queryOne(
                        "SELECT id FROM registration WHERE patient_id=1 AND work_date=:d AND period='AM' "
                                + "AND status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')",
                        Map.of("d", date))
                != null) {
            date = date.plusDays(1);
        }
        long registrationId =
                db.insert(
                        "INSERT INTO registration(suggestion_id,patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(NULL,1,1,1,1,:date,'AM','PAID','PAID')",
                        Map.of("date", date));
        Map<String, Object> exam =
                orders.createExam(
                        Map.of(
                                "registrationId",
                                registrationId,
                                "patientId",
                                1L,
                                "itemName",
                                "血常规",
                                "itemCode",
                                "CBC",
                                "fee",
                                "0.01"),
                        1L);
        assertEquals(
                new BigDecimal("20.00"),
                new BigDecimal(String.valueOf(exam.get("fee"))),
                "检查费用必须取服务端目录价，忽略客户端传入金额");
        long examBill = ((Number) exam.get("bill_id")).longValue();
        payments.payBill(examBill, 1L, "BALANCE", null);
        assertEquals(
                "PAID",
                db.queryOne("SELECT status FROM bill WHERE id=:id", Map.of("id", examBill))
                        .get("status"));

        Map<String, Object> prescription =
                orders.createPrescription(
                        Map.of(
                                "registrationId",
                                registrationId,
                                "patientId",
                                1L,
                                "items",
                                List.of(
                                        Map.of(
                                                "drugCode",
                                                "CEFTRIAXONE",
                                                "drugName",
                                                "示例药品",
                                                "dosage",
                                                "1片",
                                                "frequency",
                                                "每日一次",
                                                "days",
                                                3,
                                                "quantity",
                                                "2.00",
                                                "unitPrice",
                                                "0.01"))),
                        1L);
        assertEquals(
                new BigDecimal("24.00"),
                new BigDecimal(String.valueOf(prescription.get("total_amount"))),
                "处方金额必须取药品目录价，忽略客户端单价");
        long prescriptionId = ((Number) prescription.get("id")).longValue();
        long prescriptionBill = ((Number) prescription.get("bill_id")).longValue();
        assertTrue(
                orders.pharmacyQueue().stream()
                        .noneMatch(
                                row ->
                                        ((Number) row.get("prescription_id")).longValue()
                                                == prescriptionId));
        assertThrows(BizException.class, () -> orders.dispense(prescriptionId, 5L));
        payments.payBill(prescriptionBill, 1L, "BALANCE", null);
        assertTrue(
                orders.pharmacyQueue().stream()
                        .anyMatch(
                                row ->
                                        ((Number) row.get("prescription_id")).longValue()
                                                == prescriptionId));
        orders.dispense(prescriptionId, 5L);
        assertEquals(
                "DISPENSED",
                db.queryOne(
                                "SELECT status FROM prescription WHERE id=:id",
                                Map.of("id", prescriptionId))
                        .get("status"));
        assertThrows(BizException.class, () -> orders.dispense(prescriptionId, 5L));
    }
}
