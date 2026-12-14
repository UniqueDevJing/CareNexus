package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.time.LocalDate;

/**
 * 临床接管队列：只把异常与不确定情况交给具备权限的临床人员，并支持
 * “向患者补问”后重新入队。该服务保留原有接口名称，避免旧客户端升级时断链。
 *
 * PENDING          临床待处理
 * NEED_MORE_INFO   已向患者发出关键追问，等待患者补充
 * CONFIRMED        已确认，可继续预约
 * REJECTED         已转急诊/人工医生或结束当前建议
 * SUPERSEDED       患者重新分诊后，旧建议不再生效
 */
@Service
public class ManualReviewService {
    private final Db db;
    private final CareEpisodeService episodes;

    public ManualReviewService(Db db, CareEpisodeService episodes) {
        this.db = db;
        this.episodes = episodes;
    }

    public List<Map<String, Object>> queue() {
        List<Map<String, Object>> rows = new ArrayList<>(db.query(
                "SELECT s.id suggestion_id, s.run_id, s.session_id, s.patient_id, s.department_id, s.doctor_id, "
                        + "p.name patient_name, p.gender, p.age, p.past_history, p.allergic_history, "
                        + "dep.name department_name, doc.name doctor_name, s.confidence, s.red_flag, s.red_flag_level, s.red_flag_advice, s.reason, "
                        // urgency_level 必须由后端给出：前端只是渲染层，不该靠占位符兜底临床分诊级别
                        + "COALESCE(s.urgency_level, CASE WHEN s.red_flag=1 THEN 'EMERGENCY' ELSE 'ROUTINE' END) urgency_level, "
                        + "s.status, s.manual_question, s.review_note, s.reviewer, s.reviewer_role, s.review_time, s.create_time, "
                        + "(SELECT MIN(t.due_time) FROM agent_task t WHERE t.episode_id=ps.episode_id "
                        + "AND t.status IN ('OPEN','IN_PROGRESS','WAITING_PATIENT')) due_time "
                        + "FROM triage_suggestion s LEFT JOIN patient_profile p ON p.id=s.patient_id "
                        + "LEFT JOIN department dep ON dep.id=s.department_id LEFT JOIN doctor doc ON doc.id=s.doctor_id "
                        + "LEFT JOIN pre_triage_session ps ON ps.id=s.session_id "
                        + "WHERE s.status IN ('PENDING','NEED_MORE_INFO') AND s.registered=0 "
                        + "ORDER BY CASE WHEN s.status='PENDING' THEN 0 ELSE 1 END, "
                        + "CASE WHEN s.red_flag=1 THEN 0 ELSE 1 END, "
                        + "CASE WHEN s.red_flag=1 THEN COALESCE(s.red_flag_level, 99) ELSE 99 END, "
                        + "s.id DESC LIMIT 200", Map.of()));
        Map<Long, String> lastMessageBySession = lastUserMessages(rows);
        for (Map<String, Object> row : rows) {
            long sessionId = row.get("session_id") instanceof Number n ? n.longValue() : -1;
            row.put("last_user_message", lastMessageBySession.getOrDefault(sessionId, ""));
            row.put("queue_code", queueCode(row.get("suggestion_id")));
            row.put("actionable", "PENDING".equals(String.valueOf(row.get("status"))));
        }
        return rows;
    }

    /** 批量取队列各 session 最新一条患者消息，避免逐行查询（N+1）。 */
    private Map<Long, String> lastUserMessages(List<Map<String, Object>> rows) {
        List<Long> sessionIds = rows.stream().map(r -> r.get("session_id"))
                .filter(Number.class::isInstance).map(v -> ((Number) v).longValue()).distinct().toList();
        if (sessionIds.isEmpty()) return Map.of();
        Map<Long, String> latest = new LinkedHashMap<>();
        for (Map<String, Object> message : db.query(
                "SELECT session_id, content FROM pre_triage_message "
                        + "WHERE session_id IN (:sessions) AND role='user' ORDER BY id ASC",
                Map.of("sessions", sessionIds))) {
            latest.put(((Number) message.get("session_id")).longValue(),
                    message.get("content") == null ? "" : String.valueOf(message.get("content")));
        }
        return latest;
    }

    /** 患者回复临床追问后，原建议回到临床待处理队列。 */
    public void reopenAfterPatientReply(long sessionId) {
        db.update("UPDATE triage_suggestion SET status='PENDING', manual_question=NULL "
                        + "WHERE session_id=:session AND status='NEED_MORE_INFO' AND registered=0",
                Map.of("session", sessionId));
    }

    @Transactional
    public Map<String, Object> resolve(Map<String, Object> body, AuthPrincipal principal) {
        long suggestionId = Long.parseLong(String.valueOf(body.get("suggestionId")));
        String action = String.valueOf(body.getOrDefault("action", "")).toUpperCase(java.util.Locale.ROOT);
        Map<String, Object> suggestion = db.queryOne(
                "SELECT id, session_id, department_id, doctor_id, red_flag, status, reason FROM triage_suggestion WHERE id=:id",
                Map.of("id", suggestionId));
        if (suggestion == null) throw new BizException("分诊建议不存在");
        if (!"PENDING".equals(String.valueOf(suggestion.get("status")))) {
            throw new BizException("该分诊建议当前不在临床待处理状态");
        }
        String note = text(body.get("note"));
        if (note.isBlank()) note = "临床接管处理";
        if (note.length() > 220) note = note.substring(0, 220);
        String oldReason = text(suggestion.get("reason"));
        String reason = oldReason.isBlank() ? note : oldReason + "（" + note + "）";
        if (reason.length() > 500) reason = reason.substring(0, 500);
        String reviewer = principal == null ? "manual-review" : principal.username();
        String reviewerRole = principal == null ? "triage_nurse" : principal.role();

        if ("CONFIRM".equals(action)) {
            if (Integer.valueOf(String.valueOf(suggestion.getOrDefault("red_flag", 0))) == 1) {
                Long targetDept = body.get("departmentId") == null
                        ? (suggestion.get("department_id") instanceof Number n ? n.longValue() : null)
                        : parseId(body.get("departmentId"), "科室编号无效");
                Map<String, Object> emerg = targetDept == null ? null
                        : db.queryOne("SELECT code FROM department WHERE id=:id", Map.of("id", targetDept));
                if (emerg == null || !"emerg".equalsIgnoreCase(String.valueOf(emerg.get("code")))) {
                    throw new BizException("命中风险规则的患者不能确认普通门诊，请选择急诊科或转人工医生处理");
                }
            }
            long dept = body.get("departmentId") == null
                    ? numberOrFail(suggestion.get("department_id"), "当前建议缺少科室，无法确认")
                    : parseId(body.get("departmentId"), "科室编号无效");
            long doctor = body.get("doctorId") == null
                    ? numberOrFail(suggestion.get("doctor_id"), "当前建议缺少医生，无法确认")
                    : parseId(body.get("doctorId"), "医生编号无效");
            Map<String, Object> doctorRow = db.queryOne(
                    "SELECT id FROM doctor WHERE id=:doctor AND department_id=:dept",
                    Map.of("doctor", doctor, "dept", dept));
            if (doctorRow == null) throw new BizException("医生不属于所选科室");
            List<Map<String, Object>> slots = db.query(
                    "SELECT id, work_date, period FROM doctor_schedule WHERE doctor_id=:doctor AND status=1 AND remain_num>0 "
                            + "AND work_date>=:today ORDER BY work_date, period",
                    Map.of("doctor", doctor, "today", LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString()));
            Map<String, Object> slot = slots.stream()
                    .filter(candidate -> ScheduleAvailabilityPolicy.isBookable(candidate.get("work_date"), candidate.get("period")))
                    .findFirst().orElse(null);
            if (slot == null && body.get("doctorId") == null) {
                List<Map<String, Object>> altSlots = db.query(
                        "SELECT s.id, s.doctor_id, s.work_date, s.period FROM doctor_schedule s "
                                + "JOIN doctor d ON d.id=s.doctor_id "
                                + "WHERE d.department_id=:dept AND s.status=1 AND s.remain_num>0 "
                                + "AND s.work_date>=:today ORDER BY s.work_date, s.period, s.doctor_id",
                        Map.of("dept", dept, "today", LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString()));
                Map<String, Object> altSlot = altSlots.stream()
                        .filter(candidate -> ScheduleAvailabilityPolicy.isBookable(candidate.get("work_date"), candidate.get("period")))
                        .findFirst().orElse(null);
                if (altSlot != null) {
                    doctor = ((Number) altSlot.get("doctor_id")).longValue();
                    slot = altSlot;
                    reason = (reason + "（原医生暂无号源，已自动改派本科室有号源医生）");
                    if (reason.length() > 500) reason = reason.substring(0, 500);
                }
            }
            if (slot == null) throw new BizException("当前科室及医生暂无可用号源，请联系排班或服务台");
            Map<String, Object> update = new LinkedHashMap<>();
            update.put("dept", dept); update.put("doctor", doctor); update.put("reason", reason);
            update.put("reviewer", reviewer); update.put("reviewerRole", reviewerRole); update.put("id", suggestionId);
            int updated = db.update("UPDATE triage_suggestion SET department_id=:dept, doctor_id=:doctor, status='CONFIRMED', "
                            + "manual_question=NULL, review_note=:reason, reviewer=:reviewer, reviewer_role=:reviewerRole, "
                            + "review_time=CURRENT_TIMESTAMP, reason=:reason WHERE id=:id AND status='PENDING'", update);
            if (updated == 0) throw new BizException("该分诊建议刚刚被其他临床人员处理，请刷新队列");
            if (suggestion.get("session_id") != null) {
                db.update("UPDATE pre_triage_session SET locked=1, status='LOCKED', summary=:summary WHERE id=:id",
                        Map.of("summary", "临床复核已确认，可继续预约", "id", suggestion.get("session_id")));
            }
            episodes.onManualReviewConfirmed(suggestionId, reviewer, principal == null ? null : principal.userId());
        } else if ("REQUEST_INFO".equals(action)) {
            if (Integer.valueOf(String.valueOf(suggestion.getOrDefault("red_flag", 0))) == 1) {
                throw new BizException("命中危急征象时不能等待患者补充，请转急诊或人工医生处理");
            }
            if (note.length() < 6) throw new BizException("请写清楚需要患者补充的关键问题");
            Map<String, Object> update = new LinkedHashMap<>();
            update.put("question", note); update.put("reason", reason); update.put("reviewer", reviewer); update.put("reviewerRole", reviewerRole);
            update.put("id", suggestionId);
            int updated = db.update("UPDATE triage_suggestion SET status='NEED_MORE_INFO', manual_question=:question, "
                            + "review_note=:reason, reviewer=:reviewer, reviewer_role=:reviewerRole, review_time=CURRENT_TIMESTAMP, reason=:reason "
                            + "WHERE id=:id AND status='PENDING'", update);
            if (updated == 0) throw new BizException("该分诊建议刚刚被其他临床人员处理，请刷新队列");
            if (suggestion.get("session_id") != null) {
                db.update("UPDATE pre_triage_session SET summary=:summary WHERE id=:id",
                        Map.of("summary", "临床团队需要补充关键信息：" + note, "id", suggestion.get("session_id")));
            }
            if (suggestion.get("session_id") instanceof Number sessionId) {
                episodes.markReviewWaitingForPatient(sessionId.longValue());
            }
        } else if ("ESCALATE".equals(action)) {
            if (Integer.valueOf(String.valueOf(suggestion.getOrDefault("red_flag", 0))) != 1) {
                throw new BizException("只有命中危急征象的建议才能升级急诊处置");
            }
            Map<String, Object> update = new LinkedHashMap<>();
            update.put("reason", reason); update.put("reviewer", reviewer); update.put("reviewerRole", reviewerRole); update.put("id", suggestionId);
            int updated = db.update("UPDATE triage_suggestion SET status='ESCALATED', manual_question=NULL, review_note=:reason, "
                            + "reviewer=:reviewer, reviewer_role=:reviewerRole, review_time=CURRENT_TIMESTAMP, reason=:reason "
                            + "WHERE id=:id AND status='PENDING'", update);
            if (updated == 0) throw new BizException("该分诊建议刚刚被其他临床人员处理，请刷新队列");
            if (suggestion.get("session_id") != null) {
                db.update("UPDATE pre_triage_session SET locked=1, status='LOCKED', summary=:summary WHERE id=:id",
                        Map.of("summary", "危急患者已升级急诊/人工医生处置，等待临床任务完成", "id", suggestion.get("session_id")));
            }
            // 不关闭 EMERGENCY_ESCALATION：临床人员完成急诊交接后，必须在任务入口显式确认，
            // 由 CareEpisodeService.completeClinicalTaskById 记录最终转归并关闭就医事件。
        } else if ("REJECT".equals(action)) {
            if (Integer.valueOf(String.valueOf(suggestion.getOrDefault("red_flag", 0))) == 1) {
                throw new BizException("命中危急征象的建议不能直接驳回，请转急诊或人工医生处理");
            }
            Map<String, Object> update = new LinkedHashMap<>();
            update.put("reason", reason); update.put("reviewer", reviewer); update.put("reviewerRole", reviewerRole); update.put("id", suggestionId);
            int updated = db.update("UPDATE triage_suggestion SET status='REJECTED', manual_question=NULL, review_note=:reason, "
                            + "reviewer=:reviewer, reviewer_role=:reviewerRole, review_time=CURRENT_TIMESTAMP, reason=:reason "
                            + "WHERE id=:id AND status='PENDING'", update);
            if (updated == 0) throw new BizException("该分诊建议刚刚被其他临床人员处理，请刷新队列");
            if (suggestion.get("session_id") != null) {
                db.update("UPDATE pre_triage_session SET locked=1, status='LOCKED', summary=:summary WHERE id=:id",
                        Map.of("summary", "当前分诊建议已转人工处理，请联系门诊服务台", "id", suggestion.get("session_id")));
            }
            episodes.completeClinicalTask(suggestionId);
        } else {
            throw new BizException("只支持 CONFIRM、REQUEST_INFO、ESCALATE 或 REJECT");
        }

        db.insert("INSERT INTO operation_audit (operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", reviewer,
                        "action", "MANUAL_TRIAGE_" + action, "target", "triage_suggestion:" + suggestionId,
                        "detail", reason));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("suggestionId", suggestionId);
        result.put("queueCode", queueCode(suggestionId));
        result.put("status", "CONFIRM".equals(action) ? "CONFIRMED"
                : "REQUEST_INFO".equals(action) ? "NEED_MORE_INFO"
                : "ESCALATE".equals(action) ? "ESCALATED" : "REJECTED");
        result.put("nextAction", "CONFIRM".equals(action) ? "PATIENT_CAN_BOOK"
                : "REQUEST_INFO".equals(action) ? "WAIT_FOR_PATIENT" : "ESCALATE_OR_END");
        return result;
    }

    private String queueCode(Object id) {
        try { return "TRIAGE-" + String.format("%06d", Long.parseLong(String.valueOf(id))); }
        catch (Exception e) { return "TRIAGE-UNKNOWN"; }
    }

    private String text(Object value) { return value == null ? "" : String.valueOf(value).trim(); }

    private long numberOrFail(Object value, String message) {
        if (!(value instanceof Number number)) throw new BizException(message);
        return number.longValue();
    }

    private long parseId(Object value, String message) {
        try {
            long id = Long.parseLong(String.valueOf(value));
            if (id <= 0) throw new NumberFormatException();
            return id;
        } catch (RuntimeException e) {
            throw new BizException(message);
        }
    }
}
