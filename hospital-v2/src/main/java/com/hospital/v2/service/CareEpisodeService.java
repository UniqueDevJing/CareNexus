package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 门诊就医任务的唯一状态边界。 页面不再通过多个模块猜测进度；所有关键动作都由本服务写入事件并生成下一步任务。 */
@Service
public class CareEpisodeService {
    public static final String INTAKE = "INTAKE";
    public static final String TRIAGED = "TRIAGED";
    public static final String SLOT_PROPOSED = "SLOT_PROPOSED";
    public static final String WAITING_CONFIRMATION = "WAITING_CONFIRMATION";
    public static final String BOOKED = "BOOKED";
    public static final String CHECKED_IN = "CHECKED_IN";
    public static final String WAITING_DOCTOR = "WAITING_DOCTOR";
    public static final String IN_CONSULTATION = "IN_CONSULTATION";
    public static final String ORDERS_PENDING = "ORDERS_PENDING";
    public static final String WAITING_RESULTS = "WAITING_RESULTS";
    public static final String NEEDS_REVIEW = "NEEDS_REVIEW";
    public static final String COMPLETED = "COMPLETED";
    public static final String CANCELLED = "CANCELLED";
    public static final String FOLLOW_UP = "FOLLOW_UP";
    public static final String EMERGENCY_GUIDANCE = "EMERGENCY_GUIDANCE";

    private final Db db;

    public CareEpisodeService(Db db) {
        this.db = db;
    }

    @Transactional
    public Map<String, Object> open(long patientId) {
        if (patientId <= 0) throw new BizException("患者身份无效，无法开始就诊任务");
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("patient", patientId);
        values.put("action", "COLLECT_SYMPTOMS");
        long episodeId =
                db.insert(
                        "INSERT INTO care_episode (patient_id,status,current_action) "
                                + "VALUES (:patient,'INTAKE',:action)",
                        values);
        appendEvent(
                episodeId,
                null,
                INTAKE,
                "EPISODE_OPENED",
                "PATIENT",
                patientId,
                "episode-opened",
                "患者开始本次就诊任务");
        createTask(
                episodeId,
                "COLLECT_SYMPTOMS",
                "OPEN",
                "NORMAL",
                "补充症状和就诊目标",
                "告诉我最困扰你的症状、持续时间，以及是否想预约门诊。",
                "PATIENT");
        return currentForPatient(episodeId, patientId);
    }

    /** 开始新的预问诊前，归档同一患者尚未完成的旧收集任务。 已预约/已到院的就诊任务不被撤销，避免“开始新咨询”误伤已有预约。 */
    @Transactional
    public Map<String, Object> openFresh(long patientId) {
        if (patientId <= 0) throw new BizException("患者身份无效，无法开始就诊任务");
        List<Map<String, Object>> active =
                db.query(
                        "SELECT s.id AS session_id, s.episode_id, e.status AS episode_status "
                                + "FROM pre_triage_session s LEFT JOIN care_episode e ON e.id=s.episode_id "
                                + "WHERE s.patient_id=:patient AND s.status='ACTIVE' AND s.locked=0 "
                                + "ORDER BY s.id FOR UPDATE",
                        Map.of("patient", patientId));
        for (Map<String, Object> row : active) {
            long sessionId = ((Number) row.get("session_id")).longValue();
            db.update(
                    "UPDATE pre_triage_session SET status='DONE', locked=1, "
                            + "summary=:summary, update_time=CURRENT_TIMESTAMP "
                            + "WHERE id=:id AND patient_id=:patient AND status='ACTIVE' AND locked=0",
                    Map.of("summary", "患者开始新的预问诊", "id", sessionId, "patient", patientId));
            if (!(row.get("episode_id") instanceof Number episodeId)) continue;
            String status = String.valueOf(row.get("episode_status"));
            if (!canAbandonForFreshConsultation(status)) continue;
            int changed =
                    db.update(
                            "UPDATE care_episode SET status=:to,current_action='CANCELLED', "
                                    + "summary=:summary,version=version+1,close_time=CURRENT_TIMESTAMP,update_time=CURRENT_TIMESTAMP "
                                    + "WHERE id=:id AND patient_id=:patient AND status=:from",
                            Map.of(
                                    "to",
                                    CANCELLED,
                                    "summary",
                                    "患者开始新的预问诊",
                                    "id",
                                    episodeId.longValue(),
                                    "patient",
                                    patientId,
                                    "from",
                                    status));
            if (changed > 0) {
                closeOpenTasks(episodeId.longValue());
                appendEvent(
                        episodeId.longValue(),
                        status,
                        CANCELLED,
                        "EPISODE_CANCELLED",
                        "PATIENT",
                        patientId,
                        "new-consultation:" + sessionId,
                        "患者开始新的预问诊，旧的未完成任务已归档");
            }
        }
        return open(patientId);
    }

    private boolean canAbandonForFreshConsultation(String status) {
        return INTAKE.equals(status)
                || TRIAGED.equals(status)
                || SLOT_PROPOSED.equals(status)
                || WAITING_CONFIRMATION.equals(status)
                || NEEDS_REVIEW.equals(status);
    }

    public Map<String, Object> currentForPatient(long episodeId, long patientId) {
        Map<String, Object> episode =
                db.queryOne(
                        "SELECT * FROM care_episode WHERE id=:id AND patient_id=:patient",
                        Map.of("id", episodeId, "patient", patientId));
        if (episode == null) throw new BizException("就诊任务不存在或无权访问");
        Map<String, Object> out = new LinkedHashMap<>(episode);
        // v3 患者证据台：只暴露本次 episode 关联的 runId，前端据此请求受权证据接口。
        Map<String, Object> run =
                db.queryOne(
                        "SELECT ar.id FROM agent_run ar JOIN pre_triage_session ps ON ps.id=ar.session_id "
                                + "WHERE ps.episode_id=:ep ORDER BY ar.id DESC LIMIT 1",
                        Map.of("ep", episodeId));
        if (run != null) out.put("agentRunId", String.valueOf(run.get("id")));
        out.put("next_tasks", openTasks(episodeId));
        out.put("timeline", timeline(episodeId, patientId));
        return out;
    }

    public Map<String, Object> latestForPatient(long patientId) {
        Map<String, Object> episode =
                db.queryOne(
                        "SELECT * FROM care_episode WHERE patient_id=:patient "
                                + "AND status <> 'CANCELLED' ORDER BY CASE WHEN status='COMPLETED' THEN 1 ELSE 0 END, "
                                + "update_time DESC, id DESC LIMIT 1",
                        Map.of("patient", patientId));
        if (episode == null) return null;
        return currentForPatient(((Number) episode.get("id")).longValue(), patientId);
    }

    public List<Map<String, Object>> timeline(long episodeId, long patientId) {
        assertOwner(episodeId, patientId);
        return db.query(
                "SELECT id,event_type,from_status,to_status,actor_role,actor_id,payload_json,create_time "
                        + "FROM care_episode_event WHERE episode_id=:episode ORDER BY id",
                Map.of("episode", episodeId));
    }

    public List<Map<String, Object>> openTasks(long episodeId) {
        return db.query(
                "SELECT id,task_type,status,priority,title,detail,assigned_role,due_time,create_time "
                        + "FROM agent_task WHERE episode_id=:episode AND status='OPEN' ORDER BY "
                        + "CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, id",
                Map.of("episode", episodeId));
    }

    /** 医生只看到分配给自己或尚未认领的临床接管任务。 */
    public List<Map<String, Object>> doctorTasks(long doctorId) {
        return db.query(
                "SELECT t.id task_id,t.episode_id,s.id suggestion_id,t.task_type,t.status,t.priority,t.title,t.detail,"
                        + "t.detail description,t.assigned_id,t.create_time,e.status episode_status,e.patient_id,p.name patient_name,"
                        + "s.red_flag,s.reason,s.confidence FROM agent_task t "
                        + "JOIN care_episode e ON e.id=t.episode_id LEFT JOIN patient_profile p ON p.id=e.patient_id "
                        + "LEFT JOIN pre_triage_session ps ON ps.episode_id=e.id "
                        + "LEFT JOIN triage_suggestion s ON s.session_id=ps.id AND s.id=(SELECT MAX(s2.id) FROM triage_suggestion s2 WHERE s2.session_id=ps.id) "
                        + "WHERE t.assigned_role='DOCTOR' AND t.status IN ('OPEN','IN_PROGRESS') "
                        + "AND (t.assigned_id IS NULL OR t.assigned_id=:doctor) ORDER BY "
                        + "CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END,t.id DESC",
                Map.of("doctor", doctorId));
    }

    /** 危急征象任务必须有可见的临床处理入口，不能只停留在患者端提示。危机任务（URGENT）排序最前。 */
    public List<Map<String, Object>> clinicalTasks() {
        return db.query(
                "SELECT t.id task_id,t.episode_id,t.task_type,t.status,t.priority,t.title,t.detail,t.assigned_id,"
                        + "u.real_name assigned_name,t.claim_time,t.disposition_note,t.complete_time,"
                        + "t.due_time,t.create_time,e.status episode_status,e.patient_id,p.name patient_name "
                        + "FROM agent_task t JOIN care_episode e ON e.id=t.episode_id "
                        + "LEFT JOIN patient_profile p ON p.id=e.patient_id "
                        + "LEFT JOIN user_account u ON u.id=t.assigned_id "
                        + "WHERE t.assigned_role='CLINICAL' AND t.status IN ('OPEN','IN_PROGRESS') "
                        + "ORDER BY CASE WHEN t.task_type='EMERGENCY_ESCALATION' THEN 0 ELSE 1 END, "
                        + "CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, t.due_time, t.id",
                Map.of());
    }

    /**
     * 预问诊阶段命中危机信号（自伤/自杀/危急征象）时的接管闭环，与正式分诊红旗同路： episode 转 EMERGENCY_GUIDANCE + 建 URGENT/CLINICAL 的
     * EMERGENCY_ESCALATION 任务。 幂等：同一 episode 已有 OPEN/IN_PROGRESS 的危机任务时不重复建。 signalSummary
     * 只应传命中的信号类别/关键词（脱敏截断），不得传患者原文全文。 会话无 episode（异常/旧数据）时无法建任务：写 operation_audit 留痕并返回 false，
     * 调用方仍须锁会话并给患者危机提示，不能因此放行继续问诊。
     */
    @Transactional
    public boolean onCrisisSignal(long sessionId, String signalSummary) {
        boolean selfHarm =
                signalSummary != null
                        && signalSummary.matches(".*(自杀|不想活|想死|活不下去|割腕|跳楼|上吊|轻生|自残|伤害自己).*");
        return onCrisisSignal(sessionId, signalSummary, selfHarm);
    }

    /** 危机接管闭环（带信号分类）：自伤/自杀提示 120 + 心理援助热线 12356；躯体红旗只提示 120/急诊， 避免给卒中、大出血等急症患者混入心理援助话术而稀释急救指令。 */
    @Transactional
    public boolean onCrisisSignal(long sessionId, String signalSummary, boolean selfHarm) {
        String summary =
                signalSummary == null || signalSummary.isBlank()
                        ? "危机信号"
                        : clip(signalSummary.trim());
        Map<String, Object> row =
                db.queryOne(
                        "SELECT episode_id,patient_id FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        if (row == null || row.get("episode_id") == null) {
            audit(
                    "SYSTEM",
                    "CRISIS_SIGNAL_NO_EPISODE",
                    "session:" + sessionId,
                    "预问诊命中危机信号（" + summary + "）但会话无关联就医事件，未能建临床接管任务；会话已锁定，需人工核查");
            return false;
        }
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        Map<String, Object> episode =
                db.queryOne(
                        "SELECT status FROM care_episode WHERE id=:id FOR UPDATE",
                        Map.of("id", episodeId));
        if (episode == null) {
            audit(
                    "SYSTEM",
                    "CRISIS_SIGNAL_NO_EPISODE",
                    "session:" + sessionId,
                    "预问诊命中危机信号（" + summary + "）但就医事件不存在，未能建临床接管任务；会话已锁定，需人工核查");
            return false;
        }
        String status = String.valueOf(episode.get("status"));
        Map<String, Object> open =
                db.queryOne(
                        "SELECT id FROM agent_task WHERE episode_id=:ep "
                                + "AND task_type='EMERGENCY_ESCALATION' AND status IN ('OPEN','IN_PROGRESS') LIMIT 1",
                        Map.of("ep", episodeId));
        if (open != null) {
            // 已有危机任务在处理中：重复触发不重复建，只留一条事件说明再次命中。
            appendEvent(
                    episodeId,
                    status,
                    status,
                    "CRISIS_SIGNAL_REPEATED",
                    "SYSTEM",
                    null,
                    "crisis-repeat:" + sessionId + ":" + System.currentTimeMillis(),
                    "预问诊再次命中危机信号（" + summary + "），已有危机接管任务处理中");
            return true;
        }
        String detail =
                "预问诊命中危机信号（"
                        + summary
                        + "），请立即联系患者、评估安全并接管处置；"
                        + (selfHarm
                                ? "患者端已提示拨打 120 / 心理援助热线 12356 并锁定会话。"
                                : "患者端已提示立即拨打 120 / 前往急诊并锁定会话。");
        if (EMERGENCY_GUIDANCE.equals(status)) {
            appendEvent(
                    episodeId,
                    status,
                    status,
                    "CRISIS_SIGNAL",
                    "SYSTEM",
                    null,
                    "crisis:" + sessionId,
                    detail);
        } else if (COMPLETED.equals(status) || CANCELLED.equals(status)) {
            // 终态 episode 不回退状态，但危机任务仍须建出并可见，不能因已结诊而丢弃信号。
            appendEvent(
                    episodeId,
                    status,
                    status,
                    "CRISIS_SIGNAL",
                    "SYSTEM",
                    null,
                    "crisis:" + sessionId,
                    detail + "（就医事件已终态，仅建接管任务）");
        } else {
            if (!transition(
                    episodeId,
                    patientId,
                    EMERGENCY_GUIDANCE,
                    "CRISIS_SIGNAL",
                    "SYSTEM",
                    null,
                    "crisis:" + sessionId,
                    detail)) return true;
            closeOpenTasks(episodeId);
        }
        createTask(
                episodeId,
                EMERGENCY_ESCALATION,
                "OPEN",
                "URGENT",
                "危机接管：立即联系患者并评估安全",
                detail,
                "CLINICAL");
        return true;
    }

    /** 临床任务接单：条件更新 OPEN→IN_PROGRESS，重复接单（已被他人接走）抛 409 冲突。 */
    @Transactional
    public void claimClinicalTask(long taskId, long operatorId) {
        int updated =
                db.update(
                        "UPDATE agent_task SET status='IN_PROGRESS',assigned_id=:operator,"
                                + "claim_time=CURRENT_TIMESTAMP WHERE id=:id AND assigned_role='CLINICAL' AND status='OPEN'",
                        Map.of("id", taskId, "operator", operatorId));
        if (updated == 1) {
            audit(
                    String.valueOf(operatorId),
                    "CLINICAL_TASK_CLAIMED",
                    "agent_task:" + taskId,
                    "临床任务已接单");
            return;
        }
        Map<String, Object> task =
                db.queryOne(
                        "SELECT status,assigned_id FROM agent_task "
                                + "WHERE id=:id AND assigned_role='CLINICAL'",
                        Map.of("id", taskId));
        if (task == null) throw new BizException("临床任务不存在或不属于临床接管队列");
        if ("IN_PROGRESS".equals(String.valueOf(task.get("status")))) {
            throw new BizException(409, "该临床任务已被接单，请刷新队列");
        }
        throw new BizException("临床任务已完成或已取消，不能接单");
    }

    public void completeClinicalTaskById(long taskId, long operatorId) {
        completeClinicalTaskById(taskId, operatorId, null);
    }

    /**
     * 完成临床任务并落处置结论。 危机任务（EMERGENCY_ESCALATION）必须先接单、仅接单人可完成、处置结论必填； 普通临床任务兼容旧行为（OPEN
     * 可直接完成），但已接单时同样仅接单人可完成。
     */
    @Transactional
    public void completeClinicalTaskById(long taskId, long operatorId, String dispositionNote) {
        Map<String, Object> task =
                db.queryOne(
                        "SELECT id,episode_id,task_type,status,assigned_id FROM agent_task "
                                + "WHERE id=:id AND assigned_role='CLINICAL' FOR UPDATE",
                        Map.of("id", taskId));
        if (task == null
                || !("OPEN".equals(String.valueOf(task.get("status")))
                        || "IN_PROGRESS".equals(String.valueOf(task.get("status"))))) {
            throw new BizException("临床任务不存在、已完成或不属于临床接管队列");
        }
        boolean crisis = EMERGENCY_ESCALATION.equals(String.valueOf(task.get("task_type")));
        String note = dispositionNote == null ? "" : dispositionNote.trim();
        if (crisis && note.isBlank()) {
            throw new BizException("危机接管任务必须填写处置结论后才能完成");
        }
        if (crisis && !"IN_PROGRESS".equals(String.valueOf(task.get("status")))) {
            throw new BizException(409, "危机接管任务须先接单再完成处置");
        }
        if ("IN_PROGRESS".equals(String.valueOf(task.get("status")))
                && task.get("assigned_id") instanceof Number assignee
                && assignee.longValue() != operatorId) {
            throw new BizException(403, "该临床任务已由其他临床人员接单，仅接单人可完成处置");
        }
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("id", taskId);
        values.put("operator", operatorId);
        values.put("note", note.isBlank() ? null : note.substring(0, Math.min(512, note.length())));
        int updated =
                db.update(
                        "UPDATE agent_task SET status='DONE',complete_time=CURRENT_TIMESTAMP,"
                                + "assigned_id=:operator,disposition_note=:note "
                                + "WHERE id=:id AND assigned_role='CLINICAL' AND status IN ('OPEN','IN_PROGRESS')",
                        values);
        if (updated == 0) throw new BizException("临床任务不存在、已完成或不属于临床接管队列");
        audit(
                String.valueOf(operatorId),
                crisis ? "CRISIS_TASK_DISPOSED" : "CLINICAL_TASK_COMPLETED",
                "agent_task:" + taskId,
                note.isBlank() ? "临床任务已完成" : "处置结论：" + clip(note));
        if (EMERGENCY_ESCALATION.equals(String.valueOf(task.get("task_type")))) {
            Map<String, Object> episode =
                    db.queryOne(
                            "SELECT patient_id,status FROM care_episode WHERE id=:id FOR UPDATE",
                            Map.of("id", task.get("episode_id")));
            if (episode != null
                    && EMERGENCY_GUIDANCE.equals(String.valueOf(episode.get("status")))) {
                transition(
                        ((Number) task.get("episode_id")).longValue(),
                        ((Number) episode.get("patient_id")).longValue(),
                        COMPLETED,
                        "EMERGENCY_HANDOFF_COMPLETED",
                        "CLINICAL",
                        operatorId,
                        "emergency-task:" + taskId,
                        "临床人员已确认急诊/人工接管完成");
                closeOpenTasks(((Number) task.get("episode_id")).longValue());
            }
        }
    }

    public static final String EMERGENCY_ESCALATION = "EMERGENCY_ESCALATION";

    /** 医生开立医嘱后推进同一就医事件，避免状态永远停在接诊中。 */
    @Transactional
    public void onOrdersIssued(long registrationId, String actorRole, Long actorId) {
        Map<String, Object> row = registrationEpisode(registrationId);
        if (row == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        String status = String.valueOf(row.get("status"));
        if (IN_CONSULTATION.equals(status)) {
            transition(
                    episodeId,
                    patientId,
                    ORDERS_PENDING,
                    "ORDERS_ISSUED",
                    actorRole,
                    actorId,
                    "orders-issued:" + registrationId,
                    "医生已开立检查或处方，等待执行");
        }
    }

    /** 首个检查结果回填后进入等待结果/复核阶段；若全部检查结果出齐，自动生成患者回诊与医生复核任务。 */
    @Transactional
    public void onExamResultRecorded(long registrationId, String actorRole, Long actorId) {
        onExamResultRecorded(registrationId, actorRole, actorId, false);
    }

    @Transactional
    public void onExamResultRecorded(
            long registrationId, String actorRole, Long actorId, boolean allReady) {
        Map<String, Object> row = registrationEpisode(registrationId);
        if (row == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        String status = String.valueOf(row.get("status"));
        if (ORDERS_PENDING.equals(status) || IN_CONSULTATION.equals(status)) {
            transition(
                    episodeId,
                    patientId,
                    WAITING_RESULTS,
                    "EXAM_RESULT_RECORDED",
                    actorRole,
                    actorId,
                    "exam-result:" + registrationId,
                    allReady ? "全部检查报告已出齐，请返回诊室找医生复诊" : "检查结果已回填，等待其余检查完成");
        }
        if (allReady) {
            Map<String, Object> existingTask =
                    db.queryOne(
                            "SELECT id FROM agent_task WHERE episode_id=:ep AND task_type='RETURN_FOR_REVIEW' AND status='OPEN' LIMIT 1",
                            Map.of("ep", episodeId));
            if (existingTask == null) {
                createTask(
                        episodeId,
                        "RETURN_FOR_REVIEW",
                        "OPEN",
                        "HIGH",
                        "检查报告已出齐，请返回诊室回诊",
                        "您本次开立的检查项目已全部出结果，请携带报告或在线查看结果后返回对应诊室找接诊医生复诊。",
                        "PATIENT");
                Map<String, Object> reg =
                        db.queryOne(
                                "SELECT doctor_id FROM registration WHERE id=:id",
                                Map.of("id", registrationId));
                Long doctorId =
                        reg != null && reg.get("doctor_id") instanceof Number n
                                ? n.longValue()
                                : null;
                createTask(
                        episodeId,
                        "REVIEW_EXAM_RESULTS",
                        "OPEN",
                        "HIGH",
                        "患者检查结果已全部出齐",
                        "挂号单 #" + registrationId + " 的检查结果已全部回填，可查看并完成结诊。",
                        "DOCTOR",
                        doctorId);
            }
        }
    }

    /** 结诊后自动汇总处方用药时间表，并创建 3 天后诊后随访任务。 */
    @Transactional
    public void onVisitCompletedWithFollowUp(long episodeId, long registrationId, long patientId) {
        List<Map<String, Object>> rxItems =
                db.query(
                        "SELECT pi.drug_name, pi.dosage, pi.frequency, pi.days FROM prescription p "
                                + "JOIN prescription_item pi ON pi.prescription_id=p.id "
                                + "WHERE p.registration_id=:reg AND p.status<>'CANCELLED' ORDER BY pi.id",
                        Map.of("reg", registrationId));
        StringBuilder detail = new StringBuilder();
        if (!rxItems.isEmpty()) {
            detail.append("本次用药时间表：");
            for (int i = 0; i < rxItems.size(); i++) {
                Map<String, Object> item = rxItems.get(i);
                if (i > 0) detail.append("；");
                detail.append(item.get("drug_name"))
                        .append("（")
                        .append(item.get("dosage"))
                        .append("，")
                        .append(item.get("frequency"))
                        .append("，连用 ")
                        .append(item.get("days"))
                        .append(" 天）");
            }
            detail.append("。请按医嘱规律服药，勿自行增减剂量；");
        }
        detail.append("请在 3 天后反馈恢复情况，如症状加重请及时复诊或线上导诊。");

        Map<String, Object> values = new LinkedHashMap<>();
        values.put("episode", episodeId);
        values.put("type", "POST_VISIT_FOLLOW_UP");
        values.put("status", "OPEN");
        values.put("priority", "NORMAL");
        values.put("title", "诊后用药与 3 天恢复随访");
        values.put("detail", clip(detail.toString()));
        values.put("role", "PATIENT");
        values.put("assigned", null);
        values.put("due", LocalDateTime.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(3));
        db.insert(
                "INSERT INTO agent_task (episode_id,task_type,status,priority,title,detail,assigned_role,assigned_id,due_time) "
                        + "VALUES (:episode,:type,:status,:priority,:title,:detail,:role,:assigned,:due)",
                values);
    }

    /** 患者提交诊后随访反馈；若症状加重，自动触发高优复诊建议。 */
    @Transactional
    public Map<String, Object> submitFollowUp(
            long episodeId, long patientId, String outcome, String note) {
        assertOwner(episodeId, patientId);
        Map<String, Object> ep =
                db.queryOne(
                        "SELECT status FROM care_episode WHERE id=:id FOR UPDATE",
                        Map.of("id", episodeId));
        if (ep == null) throw new BizException("就医事件不存在");
        String status = String.valueOf(ep.get("status"));
        if (!COMPLETED.equals(status) && !FOLLOW_UP.equals(status)) {
            throw new BizException("仅已结诊的就医事件可提交诊后随访");
        }
        String normalizedOutcome =
                outcome == null ? "IMPROVING" : outcome.trim().toUpperCase(java.util.Locale.ROOT);
        if (!java.util.Set.of("RECOVERED", "IMPROVING", "WORSENED").contains(normalizedOutcome)) {
            throw new BizException("随访状态仅支持 RECOVERED、IMPROVING 或 WORSENED");
        }
        String detail =
                "随访结果："
                        + normalizedOutcome
                        + (note == null || note.isBlank() ? "" : "（" + note.trim() + "）");
        if (COMPLETED.equals(status)) {
            transition(
                    episodeId,
                    patientId,
                    FOLLOW_UP,
                    "FOLLOW_UP_SUBMITTED",
                    "PATIENT",
                    patientId,
                    "follow-up:" + episodeId + ":" + System.currentTimeMillis(),
                    detail);
        } else {
            appendEvent(
                    episodeId,
                    FOLLOW_UP,
                    FOLLOW_UP,
                    "FOLLOW_UP_SUBMITTED",
                    "PATIENT",
                    patientId,
                    "follow-up:" + episodeId + ":" + System.currentTimeMillis(),
                    detail);
        }
        db.update(
                "UPDATE agent_task SET status='DONE', complete_time=CURRENT_TIMESTAMP "
                        + "WHERE episode_id=:ep AND task_type='POST_VISIT_FOLLOW_UP' AND status='OPEN'",
                Map.of("ep", episodeId));
        if ("WORSENED".equals(normalizedOutcome)) {
            createTask(
                    episodeId,
                    "RECONSULT_RECOMMENDED",
                    "OPEN",
                    "URGENT",
                    "症状加重，建议立即复诊",
                    "您反馈症状有所加重，建议点击「开始新咨询」重新快速分诊或前往线下医院复诊。",
                    "PATIENT");
        }
        return currentForPatient(episodeId, patientId);
    }

    private Map<String, Object> registrationEpisode(long registrationId) {
        return db.queryOne(
                "SELECT e.id episode_id,e.patient_id,e.status FROM registration r "
                        + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                        + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                        + "JOIN care_episode e ON e.id=ps.episode_id WHERE r.id=:registration LIMIT 1",
                Map.of("registration", registrationId));
    }

    public void completeClinicalTask(long suggestionId) {
        db.update(
                "UPDATE agent_task SET status='DONE',complete_time=CURRENT_TIMESTAMP WHERE task_type='CLINICAL_REVIEW' "
                        + "AND status IN ('OPEN','IN_PROGRESS') AND episode_id=(SELECT ps.episode_id FROM triage_suggestion s "
                        + "JOIN pre_triage_session ps ON ps.id=s.session_id WHERE s.id=:suggestion)",
                Map.of("suggestion", suggestionId));
    }

    public void markReviewWaitingForPatient(long sessionId) {
        updateReviewTask(sessionId, "WAITING_PATIENT");
    }

    public void reopenReviewAfterPatientReply(long sessionId) {
        updateReviewTask(sessionId, "OPEN");
    }

    private void updateReviewTask(long sessionId, String status) {
        db.update(
                "UPDATE agent_task SET status=:status WHERE task_type='CLINICAL_REVIEW' "
                        + "AND episode_id=(SELECT episode_id FROM pre_triage_session WHERE id=:session)",
                Map.of("status", status, "session", sessionId));
    }

    @Transactional
    public void attachSession(long episodeId, long patientId, long sessionId) {
        assertOwner(episodeId, patientId);
        db.update(
                "UPDATE pre_triage_session SET episode_id=:episode WHERE id=:session AND patient_id=:patient",
                Map.of("episode", episodeId, "session", sessionId, "patient", patientId));
        appendEvent(
                episodeId,
                INTAKE,
                INTAKE,
                "SESSION_ATTACHED",
                "SYSTEM",
                null,
                "session:" + sessionId,
                "已关联预问诊会话");
    }

    @Transactional
    public void onTriage(long sessionId, boolean redFlag, boolean needsReview, String reason) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT episode_id,patient_id FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        if (row == null || row.get("episode_id") == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        if (redFlag) {
            if (!transition(
                    episodeId,
                    patientId,
                    EMERGENCY_GUIDANCE,
                    "RISK_DETECTED",
                    "SYSTEM",
                    null,
                    "triage-risk:" + sessionId,
                    reason)) return;
            closeOpenTasks(episodeId);
            createTask(
                    episodeId,
                    "EMERGENCY_ESCALATION",
                    "OPEN",
                    "URGENT",
                    "优先联系急诊或人工医生",
                    reason,
                    "CLINICAL");
            return;
        }
        if (needsReview) {
            if (!transition(
                    episodeId,
                    patientId,
                    NEEDS_REVIEW,
                    "CLINICAL_HANDOFF",
                    "SYSTEM",
                    null,
                    "triage-review:" + sessionId,
                    reason)) return;
            closeOpenTasks(episodeId);
            Map<String, Object> suggestion =
                    db.queryOne(
                            "SELECT doctor_id FROM triage_suggestion WHERE session_id=:session "
                                    + "ORDER BY id DESC LIMIT 1",
                            Map.of("session", sessionId));
            Long doctorId =
                    suggestion == null || suggestion.get("doctor_id") == null
                            ? null
                            : ((Number) suggestion.get("doctor_id")).longValue();
            createTask(
                    episodeId,
                    "CLINICAL_REVIEW",
                    "OPEN",
                    "HIGH",
                    "临床人员确认就诊方向",
                    reason,
                    "DOCTOR",
                    doctorId);
            return;
        }
        if (!transition(
                episodeId,
                patientId,
                TRIAGED,
                "TRIAGE_COMPLETED",
                "SYSTEM",
                null,
                "triage-complete:" + sessionId,
                reason)) return;
        closeOpenTasks(episodeId);
        createTask(
                episodeId,
                "SELECT_SLOT",
                "OPEN",
                "NORMAL",
                "选择就诊时间",
                "系统已经匹配到就诊方向，请选择可用号源。",
                "PATIENT");
    }

    @Transactional
    public void onBooked(long suggestionId, long patientId, long registrationId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT s.session_id, p.episode_id FROM triage_suggestion s "
                                + "JOIN pre_triage_session p ON p.id=s.session_id WHERE s.id=:suggestion AND s.patient_id=:patient",
                        Map.of("suggestion", suggestionId, "patient", patientId));
        if (row == null || row.get("episode_id") == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        if (!transition(
                episodeId,
                patientId,
                BOOKED,
                "APPOINTMENT_BOOKED",
                "PATIENT",
                patientId,
                "registration:" + registrationId,
                "预约已确认")) return;
        closeOpenTasks(episodeId);
        createTask(
                episodeId,
                "ARRIVAL_CHECKIN",
                "OPEN",
                "NORMAL",
                "到院后完成签到",
                "请按预约时间提前到达并完成签到。",
                "PATIENT");
    }

    @Transactional
    public void onSlotsLoaded(long suggestionId, long patientId, boolean hasSlots) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT p.episode_id FROM triage_suggestion s "
                                + "JOIN pre_triage_session p ON p.id=s.session_id WHERE s.id=:suggestion AND s.patient_id=:patient",
                        Map.of("suggestion", suggestionId, "patient", patientId));
        if (row == null || row.get("episode_id") == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        if (!transition(
                episodeId,
                patientId,
                hasSlots ? SLOT_PROPOSED : WAITING_CONFIRMATION,
                hasSlots ? "SLOTS_MATCHED" : "SLOTS_UNAVAILABLE",
                "SYSTEM",
                null,
                "slots:" + suggestionId + ":" + hasSlots,
                hasSlots ? "已找到可预约号源" : "当前暂无可用号源")) return;
        closeOpenTasks(episodeId);
        createTask(
                episodeId,
                "SELECT_SLOT",
                "OPEN",
                hasSlots ? "NORMAL" : "HIGH",
                hasSlots ? "选择就诊时间" : "等待号源或调整安排",
                hasSlots ? "请选择一个可用时间完成预约。" : "当前没有可用号源，稍后可重试或调整医生。",
                "PATIENT");
    }

    /** 预约被服务台取消时同步关闭对应就医事件，避免患者端继续看到 BOOKED。 */
    @Transactional
    public void cancelForRegistration(long registrationId, String actor, Long actorId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT e.id episode_id,e.patient_id,e.status FROM registration r "
                                + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id WHERE r.id=:registration LIMIT 1",
                        Map.of("registration", registrationId));
        if (row == null) return;
        String status = String.valueOf(row.get("status"));
        if (!BOOKED.equals(status)) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        if (transition(
                episodeId,
                patientId,
                CANCELLED,
                "APPOINTMENT_CANCELLED",
                actor == null ? "SYSTEM" : actor,
                actorId,
                "registration-cancel:" + registrationId,
                "预约已取消，就医事件已关闭")) {
            closeOpenTasks(episodeId);
        }
    }

    /** 挂号超时未支付释放号源后，回退就医事件至 SLOT_PROPOSED，允许患者重新选号。 */
    @Transactional
    public void onRegistrationExpired(long registrationId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT e.id episode_id,e.patient_id,e.status FROM registration r "
                                + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id WHERE r.id=:registration LIMIT 1",
                        Map.of("registration", registrationId));
        if (row == null) return;
        String status = String.valueOf(row.get("status"));
        if (!BOOKED.equals(status)) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        if (transition(
                episodeId,
                patientId,
                SLOT_PROPOSED,
                "REGISTRATION_EXPIRED",
                "SYSTEM",
                null,
                "registration-expire:" + registrationId,
                "挂号支付超时，号源已释放，请重新选择就诊时间")) {
            closeOpenTasks(episodeId);
            createTask(
                    episodeId,
                    "SELECT_SLOT",
                    "OPEN",
                    "HIGH",
                    "重新选择就诊时间",
                    "原预约因超时未支付已自动取消，请重新选择可用号源。",
                    "PATIENT");
        }
    }

    /** 临床人员确认分诊建议后，将就医事件从 NEEDS_REVIEW 推进到 TRIAGED 并生成选号任务。 */
    @Transactional
    public void onManualReviewConfirmed(long suggestionId, String reviewer, Long reviewerId) {
        completeClinicalTask(suggestionId);
        Map<String, Object> row =
                db.queryOne(
                        "SELECT p.episode_id, p.patient_id, e.status FROM triage_suggestion s "
                                + "JOIN pre_triage_session p ON p.id=s.session_id "
                                + "JOIN care_episode e ON e.id=p.episode_id "
                                + "WHERE s.id=:suggestion LIMIT 1",
                        Map.of("suggestion", suggestionId));
        if (row == null || row.get("episode_id") == null) return;
        long episodeId = ((Number) row.get("episode_id")).longValue();
        long patientId = ((Number) row.get("patient_id")).longValue();
        String status = String.valueOf(row.get("status"));
        if (NEEDS_REVIEW.equals(status)) {
            if (transition(
                    episodeId,
                    patientId,
                    TRIAGED,
                    "CLINICAL_REVIEW_CONFIRMED",
                    "CLINICAL",
                    reviewerId,
                    "manual-confirm:" + suggestionId,
                    "临床复核已确认就诊方向（复核人：" + (reviewer == null ? "临床人员" : reviewer) + "），可继续选择号源")) {
                closeOpenTasks(episodeId);
                createTask(
                        episodeId,
                        "SELECT_SLOT",
                        "OPEN",
                        "NORMAL",
                        "选择就诊时间",
                        "临床团队已确认您的分诊方向，请选择可用号源完成预约。",
                        "PATIENT");
            }
        }
    }

    @Transactional
    public Map<String, Object> advance(
            long episodeId,
            String targetStatus,
            String eventType,
            String actorRole,
            Long actorId,
            String idempotencyKey,
            String detail,
            AuthPrincipal principal) {
        Map<String, Object> episode =
                db.queryOne(
                        "SELECT patient_id,status FROM care_episode WHERE id=:id FOR UPDATE",
                        Map.of("id", episodeId));
        if (episode == null) throw new BizException("就诊任务不存在");
        if (principal != null && "patient".equals(principal.role())) {
            Map<String, Object> patient =
                    db.queryOne(
                            "SELECT id FROM patient_profile WHERE id=:patient AND user_id=:user",
                            Map.of(
                                    "patient",
                                    episode.get("patient_id"),
                                    "user",
                                    principal.userId()));
            if (patient == null) {
                throw new BizException("无权推进其他患者的就诊任务");
            }
        }
        long patientId = ((Number) episode.get("patient_id")).longValue();
        boolean changed =
                transition(
                        episodeId,
                        patientId,
                        targetStatus,
                        eventType,
                        actorRole,
                        actorId,
                        idempotencyKey,
                        detail);
        // 所有取消入口都必须关闭待处理任务，避免事件已终止但任务仍可被继续执行。
        if (changed && (CANCELLED.equals(targetStatus) || COMPLETED.equals(targetStatus)))
            closeOpenTasks(episodeId);
        return currentForPatient(episodeId, patientId);
    }

    private boolean transition(
            long episodeId,
            long patientId,
            String toStatus,
            String eventType,
            String actorRole,
            Long actorId,
            String idempotencyKey,
            String detail) {
        Map<String, Object> current =
                db.queryOne(
                        "SELECT status FROM care_episode WHERE id=:id AND patient_id=:patient",
                        Map.of("id", episodeId, "patient", patientId));
        if (current == null) throw new BizException("就诊任务不存在或无权访问");
        String from = String.valueOf(current.get("status"));
        if (from.equals(toStatus)) return false;
        if (!allowed(from, toStatus)) throw new BizException("不允许从 " + from + " 直接进入 " + toStatus);
        int updated =
                db.update(
                        "UPDATE care_episode SET status=:to,current_action=:action,summary=:summary,"
                                + "version=version+1,update_time=CURRENT_TIMESTAMP WHERE id=:id AND patient_id=:patient AND status=:from",
                        Map.of(
                                "to",
                                toStatus,
                                "action",
                                nextAction(toStatus),
                                "summary",
                                detail == null ? "" : clip(detail),
                                "id",
                                episodeId,
                                "patient",
                                patientId,
                                "from",
                                from));
        if (updated == 0) throw new BizException("就诊任务状态已被其他操作更新，请刷新后重试");
        appendEvent(
                episodeId, from, toStatus, eventType, actorRole, actorId, idempotencyKey, detail);
        return true;
    }

    private boolean allowed(String from, String to) {
        if (CANCELLED.equals(to)) {
            return INTAKE.equals(from)
                    || TRIAGED.equals(from)
                    || SLOT_PROPOSED.equals(from)
                    || WAITING_CONFIRMATION.equals(from)
                    || BOOKED.equals(from)
                    || NEEDS_REVIEW.equals(from)
                    || EMERGENCY_GUIDANCE.equals(from);
        }
        if (EMERGENCY_GUIDANCE.equals(to)) return !COMPLETED.equals(from);
        if (EMERGENCY_GUIDANCE.equals(from)) return COMPLETED.equals(to);
        return switch (from) {
            case INTAKE -> TRIAGED.equals(to) || NEEDS_REVIEW.equals(to);
            case TRIAGED ->
                    SLOT_PROPOSED.equals(to)
                            || WAITING_CONFIRMATION.equals(to)
                            || BOOKED.equals(to);
            case SLOT_PROPOSED, WAITING_CONFIRMATION ->
                    BOOKED.equals(to)
                            || NEEDS_REVIEW.equals(to)
                            || SLOT_PROPOSED.equals(to)
                            || WAITING_CONFIRMATION.equals(to);
            case BOOKED ->
                    CHECKED_IN.equals(to) || WAITING_DOCTOR.equals(to) || SLOT_PROPOSED.equals(to);
            case CHECKED_IN, WAITING_DOCTOR -> IN_CONSULTATION.equals(to);
            case IN_CONSULTATION -> ORDERS_PENDING.equals(to) || COMPLETED.equals(to);
            case ORDERS_PENDING -> WAITING_RESULTS.equals(to) || COMPLETED.equals(to);
            case WAITING_RESULTS -> NEEDS_REVIEW.equals(to) || COMPLETED.equals(to);
            case NEEDS_REVIEW ->
                    TRIAGED.equals(to) || IN_CONSULTATION.equals(to) || COMPLETED.equals(to);
            case COMPLETED -> FOLLOW_UP.equals(to);
            default -> false;
        };
    }

    private String nextAction(String status) {
        return switch (status) {
            case INTAKE -> "COLLECT_SYMPTOMS";
            case TRIAGED, SLOT_PROPOSED, WAITING_CONFIRMATION -> "SELECT_SLOT";
            case BOOKED -> "ARRIVAL_CHECKIN";
            case CHECKED_IN, WAITING_DOCTOR -> "WAIT_FOR_DOCTOR";
            case IN_CONSULTATION -> "DOCTOR_REVIEW";
            case ORDERS_PENDING -> "COMPLETE_ORDERS";
            case WAITING_RESULTS -> "WAIT_FOR_RESULTS";
            case NEEDS_REVIEW -> "CLINICAL_REVIEW";
            case COMPLETED -> "FOLLOW_UP";
            case FOLLOW_UP -> "FOLLOW_UP";
            case EMERGENCY_GUIDANCE -> "CONTACT_EMERGENCY";
            default -> "CONTACT_CLINICAL_TEAM";
        };
    }

    private void appendEvent(
            long episodeId,
            String from,
            String to,
            String type,
            String role,
            Long actor,
            String idempotencyKey,
            String detail) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("detail", clip(detail));
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("episode", episodeId);
        values.put("type", type);
        values.put("from", from);
        values.put("to", to);
        values.put("role", role == null ? "SYSTEM" : role);
        values.put("actor", actor);
        values.put("payload", com.hospital.v2.common.JsonUtils.toJson(p));
        values.put("key", idempotencyKey);
        try {
            db.insert(
                    "INSERT INTO care_episode_event (episode_id,event_type,from_status,to_status,actor_role,actor_id,payload_json,idempotency_key) "
                            + "VALUES (:episode,:type,:from,:to,:role,:actor,:payload,:key)",
                    values);
        } catch (RuntimeException duplicate) {
            if (idempotencyKey == null) throw duplicate;
            if (!(duplicate instanceof org.springframework.dao.DuplicateKeyException)
                    && !isDuplicateKey(duplicate)) {
                throw duplicate;
            }
        }
    }

    private boolean isDuplicateKey(Throwable ex) {
        for (Throwable cur = ex; cur != null; cur = cur.getCause()) {
            if (cur instanceof java.sql.SQLIntegrityConstraintViolationException) return true;
            if (cur instanceof org.springframework.dao.DataIntegrityViolationException) return true;
            if (cur instanceof java.sql.SQLException sql) {
                if ("23000".equals(sql.getSQLState()) || sql.getErrorCode() == 1062) return true;
            }
        }
        return false;
    }

    private void createTask(
            long episodeId,
            String type,
            String status,
            String priority,
            String title,
            String detail,
            String assignedRole) {
        createTask(episodeId, type, status, priority, title, detail, assignedRole, null);
    }

    private void createTask(
            long episodeId,
            String type,
            String status,
            String priority,
            String title,
            String detail,
            String assignedRole,
            Long assignedId) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("episode", episodeId);
        values.put("type", type);
        values.put("status", status);
        values.put("priority", priority);
        values.put("title", title);
        values.put("detail", clip(detail));
        values.put("role", assignedRole);
        values.put("assigned", assignedId);
        values.put(
                "due",
                "URGENT".equals(priority)
                        ? LocalDateTime.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                                .plusMinutes(10)
                        : "HIGH".equals(priority)
                                ? LocalDateTime.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                                        .plusHours(2)
                                : null);
        db.insert(
                "INSERT INTO agent_task (episode_id,task_type,status,priority,title,detail,assigned_role,assigned_id,due_time) "
                        + "VALUES (:episode,:type,:status,:priority,:title,:detail,:role,:assigned,:due)",
                values);
    }

    private void closeOpenTasks(long episodeId) {
        db.update(
                "UPDATE agent_task SET status='CANCELLED',complete_time=CURRENT_TIMESTAMP "
                        + "WHERE episode_id=:episode AND status='OPEN'",
                Map.of("episode", episodeId));
    }

    private void assertOwner(long episodeId, long patientId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id FROM care_episode WHERE id=:id AND patient_id=:patient",
                        Map.of("id", episodeId, "patient", patientId));
        if (row == null) throw new BizException("就诊任务不存在或无权访问");
    }

    private void audit(String operator, String action, String target, String detail) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("operator", operator);
        values.put("action", action);
        values.put("target", target);
        values.put("detail", clip(detail));
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) "
                        + "VALUES (:operator,:action,:target,:detail)",
                values);
    }

    private String clip(String text) {
        if (text == null) return "";
        String normalized = text.trim();
        return normalized.length() > 1000 ? normalized.substring(0, 1000) : normalized;
    }
}
