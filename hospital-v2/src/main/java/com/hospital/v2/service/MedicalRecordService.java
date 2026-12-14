package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.ColloquialSymptomNormalizer;
import com.hospital.v2.common.InputValidation;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.dao.Db;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 病历七段结构化：① 主诉 ② 现病史 ③ 既往史 ④ 过敏史 ⑤ 辅助检查 ⑥ 诊断 ⑦ 处理意见。
 * DRAFT 草稿可继续编辑且仅医生端可见；SUBMITTED 提交后锁定，患者端与医生端均可查看。
 */
@Service
public class MedicalRecordService {
    private final Db db;
    private final CareEpisodeService episodes;

    public MedicalRecordService(Db db, CareEpisodeService episodes) {
        this.db = db;
        this.episodes = episodes;
    }

    private static final String[] SEGMENTS = {
            "chief_complaint", "present_illness", "past_history",
            "allergy_history", "assistant_exam", "diagnosis", "treatment"
    };

    /** 新建或更新病历（草稿态）。已 SUBMITTED 的病历不可再改。 */
    @Transactional
    public long saveDraft(Map<String, Object> body) {
        return saveDraft(body, null);
    }

    @Transactional
    public long saveDraft(Map<String, Object> body, String operator) {
        Long id = body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        Map<String, Object> m = new LinkedHashMap<>(body);
        for (String segment : SEGMENTS) m.putIfAbsent(segment, "");
        // 七段正文统一上限（与更正说明 8000 对齐），超限明确 400 而非落库失败。
        for (String segment : SEGMENTS) InputValidation.maxLength("病历段落（" + segment + "）", m.get(segment), 8000);
        long registrationId = requiredId(body, "registration_id");
        long patientId = requiredId(body, "patient_id");
        long doctorId = requiredId(body, "doctor_id");
        Map<String, Object> registration = db.queryOne(
                "SELECT id, status, payment_status FROM registration WHERE id=:registration AND patient_id=:patient AND doctor_id=:doctor FOR UPDATE",
                Map.of("registration", registrationId, "patient", patientId, "doctor", doctorId));
        if (registration == null) throw new BizException("病历必须绑定当前医生负责的患者和挂号");
        if (!"PAID".equals(String.valueOf(registration.get("payment_status")))) {
            throw new BizException("挂号费用尚未支付，不能建立正式病历");
        }
        if ("DONE".equals(registration.get("status"))) throw new BizException("已结诊，不能修改病历");
        if (id == null) {
            Map<String, Object> existing = db.queryOne("SELECT id FROM medical_record WHERE registration_id=:id", Map.of("id", registrationId));
            if (existing != null) {
                // 保存按钮可能被快速连续点击；把同一挂号的草稿转为更新，避免重复记录和前端快照竞态。
                id = ((Number) existing.get("id")).longValue();
                m.put("id", id);
                Map<String, Object> existingState = db.queryOne("SELECT status, registration_id, patient_id, doctor_id "
                        + "FROM medical_record WHERE id=:id FOR UPDATE", Map.of("id", id));
                if (!"DRAFT".equals(String.valueOf(existingState.get("status")))) {
                    throw new BizException("病历已提交锁定，不可修改");
                }
                updateDraft(id, registrationId, patientId, doctorId, m);
                audit(operatorOf(operator), "MEDICAL_RECORD_DRAFT_SAVED", "record:" + id,
                        "registration=" + registrationId + ", patient=" + patientId + ", idempotent=true");
                return id;
            }
            long recordId = db.insert("INSERT INTO medical_record (registration_id, patient_id, doctor_id, chief_complaint, "
                    + "present_illness, past_history, allergy_history, assistant_exam, diagnosis, treatment, status) "
                    + "VALUES (:registration_id,:patient_id,:doctor_id,:chief_complaint,:present_illness,:past_history,"
                    + ":allergy_history,:assistant_exam,:diagnosis,:treatment,'DRAFT')", m);
            audit(operatorOf(operator), "MEDICAL_RECORD_CREATED", "record:" + recordId,
                    "registration=" + registrationId + ", patient=" + patientId);
            return recordId;
        }
        Map<String, Object> row = db.queryOne("SELECT status, registration_id, patient_id, doctor_id FROM medical_record WHERE id=:id", Map.of("id", id));
        if (row == null) throw new BizException("病历不存在");
        if ("SUBMITTED".equals(row.get("status"))) throw new BizException("病历已提交锁定，不可修改");
        if (!String.valueOf(row.get("registration_id")).equals(String.valueOf(registrationId))
                || !String.valueOf(row.get("patient_id")).equals(String.valueOf(patientId))
                || !String.valueOf(row.get("doctor_id")).equals(String.valueOf(doctorId))) {
            throw new BizException("病历归属与挂号不一致");
        }
        updateDraft(id, registrationId, patientId, doctorId, m);
        audit(operatorOf(operator), "MEDICAL_RECORD_DRAFT_SAVED", "record:" + id,
                "registration=" + registrationId + ", patient=" + patientId);
        return id;
    }

    private void updateDraft(long id, long registrationId, long patientId, long doctorId, Map<String, Object> values) {
        Map<String, Object> params = new LinkedHashMap<>(values);
        params.put("id", id);
        params.put("registration", registrationId);
        params.put("patient", patientId);
        params.put("doctor", doctorId);
        db.update("UPDATE medical_record SET chief_complaint=:chief_complaint, present_illness=:present_illness, "
                + "past_history=:past_history, allergy_history=:allergy_history, assistant_exam=:assistant_exam, "
                + "diagnosis=:diagnosis, treatment=:treatment WHERE id=:id AND registration_id=:registration "
                + "AND patient_id=:patient AND doctor_id=:doctor AND status='DRAFT'", params);
    }

    /** 提交病历：草稿 → SUBMITTED 锁定；同步把对应挂号置为 DONE（完成就诊）。 */
    @Transactional
    public void submit(long recordId, long registrationId) {
        submit(recordId, registrationId, null);
    }

    @Transactional
    public void submit(long recordId, long registrationId, String operator) {
        Map<String, Object> payment = db.queryOne("SELECT payment_status FROM registration WHERE id=:id FOR UPDATE", Map.of("id", registrationId));
        if (payment == null || !"PAID".equals(String.valueOf(payment.get("payment_status")))) {
            throw new BizException("挂号费用尚未支付，不能完成接诊");
        }
        // 与 finishVisit 同口径：签署归档必须有诊断与处理意见，草稿保存不受影响
        Map<String, Object> record = db.queryOne(
                "SELECT diagnosis, treatment FROM medical_record WHERE id=:id AND registration_id=:registration AND status='DRAFT' FOR UPDATE",
                Map.of("id", recordId, "registration", registrationId));
        if (record == null) throw new BizException("病历不存在、挂号不匹配或已提交");
        if (record.get("diagnosis") == null || String.valueOf(record.get("diagnosis")).isBlank()
                || record.get("treatment") == null || String.valueOf(record.get("treatment")).isBlank()) {
            throw new BizException("请补全诊断与处理意见后再签署归档");
        }
        int aff = db.update("UPDATE medical_record SET status='SUBMITTED' WHERE id=:id AND registration_id=:registration AND status='DRAFT'",
                Map.of("id", recordId, "registration", registrationId));
        if (aff == 0) throw new BizException("病历不存在、挂号不匹配或已提交");
        int registrationUpdated = db.update("UPDATE registration SET status='DONE' WHERE id=:registration "
                + "AND status IN ('PAID','CHECKED_IN') AND payment_status='PAID'", Map.of("registration", registrationId));
        if (registrationUpdated == 0) throw new BizException("挂号状态已变化，病历提交未完成");
        completeEpisode(registrationId);
        audit(operatorOf(operator), "MEDICAL_RECORD_SUBMITTED", "record:" + recordId,
                "registration=" + registrationId);
    }

    private long requiredId(Map<String, Object> body, String key) {
        Object value = body.get(key);
        if (value == null || String.valueOf(value).isBlank()) throw new BizException("缺少病历关联字段：" + key);
        try { return Long.parseLong(String.valueOf(value)); }
        catch (NumberFormatException e) { throw new BizException("病历关联字段格式错误：" + key); }
    }

    /** 完成就诊：必须存在内容完整的草稿，提交病历与结诊在同一事务内完成。 */
    @Transactional
    public void finishVisit(long registrationId) {
        finishVisit(registrationId, null);
    }

    @Transactional
    public void finishVisit(long registrationId, String operator) {
        Map<String, Object> record = db.queryOne("SELECT id, status, diagnosis, treatment FROM medical_record "
                + "WHERE registration_id=:registration ORDER BY id DESC LIMIT 1 FOR UPDATE", Map.of("registration", registrationId));
        if (record == null) throw new BizException("请先保存病历，不能在没有临床记录的情况下结诊");
        if (!"DRAFT".equals(String.valueOf(record.get("status")))) {
            throw new BizException("病历已提交或状态不可变更，请刷新后重试");
        }
        if (record.get("diagnosis") == null || String.valueOf(record.get("diagnosis")).isBlank()
                || record.get("treatment") == null || String.valueOf(record.get("treatment")).isBlank()) {
            throw new BizException("请补全诊断与处理意见后再完成接诊");
        }
        Map<String, Object> registration = db.queryOne("SELECT id FROM registration WHERE id=:id AND status IN ('PAID','CHECKED_IN') AND payment_status='PAID' FOR UPDATE",
                Map.of("id", registrationId));
        if (registration == null) throw new BizException("挂号不存在、费用未支付或已结诊");
        int recordUpdated = db.update("UPDATE medical_record SET status='SUBMITTED' WHERE id=:record AND status='DRAFT'",
                Map.of("record", record.get("id")));
        if (recordUpdated == 0) throw new BizException("病历状态已变化，请刷新后重试");
        int registrationUpdated = db.update("UPDATE registration SET status='DONE' WHERE id=:id AND status IN ('PAID','CHECKED_IN') AND payment_status='PAID'",
                Map.of("id", registrationId));
        if (registrationUpdated == 0) throw new BizException("挂号状态已变化，请刷新后重试");
        completeEpisode(registrationId);
        audit(operatorOf(operator), "MEDICAL_RECORD_FINISHED", "registration:" + registrationId,
                "record=" + record.get("id"));
    }

    private void completeEpisode(long registrationId) {
        Map<String, Object> episode = db.queryOne("SELECT e.id episode_id,e.patient_id,e.status FROM registration r "
                + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                + "JOIN care_episode e ON e.id=ps.episode_id WHERE r.id=:registration LIMIT 1",
                Map.of("registration", registrationId));
        if (episode == null) return;
        String status = String.valueOf(episode.get("status"));
        if (CareEpisodeService.COMPLETED.equals(status) || CareEpisodeService.FOLLOW_UP.equals(status)) return;
        long episodeId = ((Number) episode.get("episode_id")).longValue();
        long patientId = ((Number) episode.get("patient_id")).longValue();
        // 生产挂号必须先由患者/服务台完成签到；医生结诊不能伪造到院事件。
        if (CareEpisodeService.BOOKED.equals(status)) {
            throw new BizException("患者尚未签到，不能完成接诊");
        }
        if (CareEpisodeService.CHECKED_IN.equals(status) || CareEpisodeService.WAITING_DOCTOR.equals(status)) {
            episodes.advance(episodeId, CareEpisodeService.IN_CONSULTATION, "CONSULTATION_STARTED", "DOCTOR", null,
                    "consultation-start:" + registrationId, "医生开始接诊", null);
        }
        episodes.advance(episodeId, CareEpisodeService.COMPLETED,
                "VISIT_COMPLETED", "DOCTOR", null, "registration-complete:" + registrationId,
                "医生已提交病历，门诊事件完成", null);
        episodes.onVisitCompletedWithFollowUp(episodeId, registrationId, patientId);
    }

    /** 患者端病历详情：DRAFT 草稿对患者不可见，仅已签署/归档（SUBMITTED）可查看。 */
    public Map<String, Object> detailForPatient(long recordId) {
        Map<String, Object> detail = detail(recordId);
        if (detail == null || !"SUBMITTED".equals(String.valueOf(detail.get("status")))) {
            throw new BizException(403, "病历尚未签署归档，暂不可查看");
        }
        return detail;
    }

    private static String operatorOf(String operator) {
        return operator == null || operator.isBlank() ? "doctor-service" : operator.trim();
    }

    private void audit(String operator, String action, String target, String detail) {
        db.insert("INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", operator, "action", action, "target", target, "detail", detail));
    }

    /** 按挂号单号找病历 id：医生手上拿到的是挂号单，不是病历号。 */
    public Long recordIdByRegistration(long registrationId) {
        Map<String, Object> row = db.queryOne("SELECT id FROM medical_record WHERE registration_id=:reg",
                Map.of("reg", registrationId));
        return row == null ? null : ((Number) row.get("id")).longValue();
    }

    public Map<String, Object> detail(long recordId) {
        Map<String, Object> detail = db.queryOne("SELECT r.*, d.name doctor_name, p.name patient_name, reg.work_date, reg.period, "
                + "reg.status registration_status, reg.payment_status, reg.department_id, dep.name department_name "
                + "FROM medical_record r "
                + "LEFT JOIN doctor d ON d.id=r.doctor_id LEFT JOIN patient_profile p ON p.id=r.patient_id "
                + "LEFT JOIN registration reg ON reg.id=r.registration_id "
                + "LEFT JOIN department dep ON dep.id=reg.department_id "
                + "WHERE r.id=:id", Map.of("id", recordId));
        if (detail != null) {
            detail.put("addenda", db.query("SELECT id, author, reason, content, create_time FROM medical_record_addendum "
                    + "WHERE record_id=:record ORDER BY id", Map.of("record", recordId)));
        }
        return detail;
    }

    /** 已提交病历只能追加更正说明，原始正文不可覆盖，满足临床留痕要求。 */
    @Transactional
    public Map<String, Object> amend(long recordId, String reason, String content, String author) {
        String safeReason = text(reason);
        String safeContent = text(content);
        if (safeReason.isBlank() || safeReason.length() > 256) throw new BizException("请填写更正原因（不超过 256 个字符）");
        if (safeContent.isBlank() || safeContent.length() > 8000) throw new BizException("请填写更正内容（不超过 8000 个字符）");
        Map<String, Object> record = db.queryOne("SELECT id, registration_id, status FROM medical_record WHERE id=:id FOR UPDATE",
                Map.of("id", recordId));
        if (record == null) throw new BizException("病历不存在");
        if (!"SUBMITTED".equals(String.valueOf(record.get("status")))) {
            throw new BizException("仅已提交病历可以追加更正说明");
        }
        String operator = text(author);
        if (operator.isBlank()) operator = "doctor";
        long addendumId = db.insert("INSERT INTO medical_record_addendum(record_id,registration_id,author,reason,content) "
                        + "VALUES(:record,:registration,:author,:reason,:content)",
                Map.of("record", recordId, "registration", record.get("registration_id"), "author", operator,
                        "reason", safeReason, "content", safeContent));
        audit(operator, "MEDICAL_RECORD_AMENDED", "record:" + recordId,
                "addendum=" + addendumId + ", reason=" + safeReason);
        return Map.of("addendumId", addendumId, "recordId", recordId, "status", "APPENDED");
    }

    public List<Map<String, Object>> myRecords(Long patientId) {
        return (List<Map<String, Object>>) myRecords(patientId, Pagination.of(null, Pagination.MAX_SIZE)).get("rows");
    }

    public Map<String, Object> myRecords(Long patientId, Pagination.Page page) {
        Map<String, Object> params = new LinkedHashMap<>(page.params());
        params.put("p", patientId);
        List<Map<String, Object>> rows = db.query("SELECT r.*, d.name doctor_name, reg.work_date, reg.period, reg.status registration_status, "
                        + "reg.payment_status, reg.department_id, dep.name department_name "
                        + "FROM medical_record r LEFT JOIN doctor d ON d.id=r.doctor_id "
                        + "LEFT JOIN registration reg ON reg.id=r.registration_id "
                        + "LEFT JOIN department dep ON dep.id=reg.department_id "
                        + "WHERE r.patient_id=:p AND r.status='SUBMITTED' ORDER BY reg.work_date DESC, r.id DESC LIMIT :limit OFFSET :offset",
                params);
        long total = Pagination.total(db.queryOne(
                "SELECT COUNT(*) c FROM medical_record WHERE patient_id=:p AND status='SUBMITTED'",
                Map.of("p", patientId)));
        return Pagination.envelope(rows, total, page);
    }

    /** 医生名下待接诊/已接诊挂号列表（含是否已写病历）。 */
    public List<Map<String, Object>> doctorRegistrations(long doctorId) {
        return (List<Map<String, Object>>) doctorRegistrations(doctorId, Pagination.of(null, Pagination.MAX_SIZE)).get("rows");
    }

    public Map<String, Object> doctorRegistrations(long doctorId, Pagination.Page page) {
        Map<String, Object> params = new LinkedHashMap<>(page.params());
        params.put("doc", doctorId);
        List<Map<String, Object>> rows = db.query("SELECT r.id registration_id, r.patient_id, r.work_date, r.period, r.status, r.payment_status, "
                + "p.name patient_name, p.gender, p.age, p.past_history, p.allergic_history, "
                + "(SELECT m.content FROM pre_triage_message m WHERE m.session_id=s.session_id AND m.role='user' "
                + "ORDER BY m.id ASC LIMIT 1) first_user_message, ps.episode_id, s.reason, s.red_flag, "
                // urgency_level 由后端兜底：红旗为急诊，其余为常规分诊，前端不应看到空值
                + "COALESCE(s.urgency_level, CASE WHEN s.red_flag=1 THEN 'EMERGENCY' ELSE 'ROUTINE' END) urgency_level, "
                + "dep.name department, dep.name department_name, mr.id record_id, mr.status record_status, mr.present_illness, mr.assistant_exam, "
                + "mr.diagnosis, mr.treatment, "
                + "(SELECT ar.id FROM agent_run ar WHERE ar.session_id=s.session_id ORDER BY ar.id DESC LIMIT 1) agent_run_id "
                + "FROM registration r LEFT JOIN patient_profile p ON p.id=r.patient_id "
                + "LEFT JOIN department dep ON dep.id=r.department_id "
                + "LEFT JOIN medical_record mr ON mr.registration_id=r.id "
                + "LEFT JOIN triage_suggestion s ON s.id=r.suggestion_id LEFT JOIN pre_triage_session ps ON ps.id=s.session_id "
                + "WHERE r.doctor_id=:doc ORDER BY r.id DESC LIMIT :limit OFFSET :offset", params);
        Map<Long, List<Map<String, Object>>> factsByEpisode = factsByEpisode(rows);
        for (Map<String, Object> row : rows) {
            if (row.get("episode_id") instanceof Number episodeId) {
                List<Map<String, Object>> factRows = factsByEpisode.getOrDefault(episodeId.longValue(), List.of());
                row.put("facts", factRows);
                if (factRows.isEmpty() && !text(row.get("first_user_message")).isBlank()) {
                    String firstMsg = text(row.get("first_user_message"));
                    java.util.Set<String> normalized = ColloquialSymptomNormalizer.expandPositiveTerms(firstMsg);
                    if (!normalized.isEmpty()) {
                        Map<String, Object> inferredFact = new LinkedHashMap<>();
                        inferredFact.put("fact_key", "primary_symptom");
                        inferredFact.put("fact_value", firstMsg);
                        inferredFact.put("normalized_value", String.join("、", normalized));
                        inferredFact.put("polarity", "POSITIVE");
                        inferredFact.put("status", "EXTRACTED");
                        factRows = List.of(inferredFact);
                        row.put("facts", factRows);
                    }
                }
                if (text(row.get("chief_complaint")).isBlank()) {
                    String symptom = factRows.stream()
                            .filter(f -> "primary_symptom".equals(f.get("fact_key")))
                            .map(f -> text(f.get("normalized_value")).isBlank() ? text(f.get("fact_value")) : text(f.get("normalized_value")))
                            .findFirst().orElse("");
                    String duration = factRows.stream()
                            .filter(f -> "duration".equals(f.get("fact_key")) || "onset_time".equals(f.get("fact_key")))
                            .map(f -> text(f.get("fact_value")))
                            .findFirst().orElse("");
                    String synthesized = (symptom + (duration.isBlank() ? "" : " " + duration)).trim();
                    row.put("chief_complaint", synthesized.isBlank() ? text(row.get("first_user_message")) : synthesized);
                }
                if (text(row.get("present_illness")).isBlank() && !factRows.isEmpty()) {
                    List<String> pos = new java.util.ArrayList<>();
                    List<String> neg = new java.util.ArrayList<>();
                    for (Map<String, Object> f : factRows) {
                        String val = text(f.get("normalized_value")).isBlank() ? text(f.get("fact_value")) : text(f.get("normalized_value"));
                        if ("NEGATIVE".equals(String.valueOf(f.get("polarity")))) neg.add(val);
                        else pos.add(val);
                    }
                    StringBuilder hpi = new StringBuilder();
                    if (!pos.isEmpty()) hpi.append("患者主诉：").append(String.join("，", pos)).append("。");
                    if (!neg.isEmpty()) hpi.append(" ").append(String.join("；", neg)).append("。");
                    row.put("present_illness_draft", hpi.toString().trim());
                }
            } else if (text(row.get("chief_complaint")).isBlank()) {
                row.put("chief_complaint", text(row.get("first_user_message")));
            }
        }
        long total = Pagination.total(db.queryOne(
                "SELECT COUNT(*) c FROM registration WHERE doctor_id=:doc", Map.of("doc", doctorId)));
        return Pagination.envelope(rows, total, page);
    }

    /** 批量取本页全部 episode 的 facts，避免逐行查询（N+1）。 */
    private Map<Long, List<Map<String, Object>>> factsByEpisode(List<Map<String, Object>> rows) {
        List<Long> episodeIds = rows.stream()
                .map(r -> r.get("episode_id"))
                .filter(Number.class::isInstance)
                .map(v -> ((Number) v).longValue())
                .distinct()
                .toList();
        if (episodeIds.isEmpty()) return Map.of();
        Map<Long, List<Map<String, Object>>> grouped = new LinkedHashMap<>();
        for (Map<String, Object> fact : db.query(
                "SELECT episode_id, fact_key, fact_value, normalized_value, polarity, status FROM care_case_fact "
                        + "WHERE episode_id IN (:eps) AND status IN ('EXTRACTED','CONFIRMED') ORDER BY id",
                Map.of("eps", episodeIds))) {
            long episodeId = ((Number) fact.remove("episode_id")).longValue();
            grouped.computeIfAbsent(episodeId, k -> new java.util.ArrayList<>()).add(fact);
        }
        return grouped;
    }

    private String text(Object value) { return value == null ? "" : String.valueOf(value).trim(); }
}
