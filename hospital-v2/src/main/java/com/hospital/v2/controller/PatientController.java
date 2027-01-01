package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.InputValidation;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.common.Result;
import com.hospital.v2.domain.TriageResult;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.CurrentUserService;
import com.hospital.v2.security.SensitiveDataCrypto;
import com.hospital.v2.service.AgentEvidenceService;
import com.hospital.v2.service.CareEpisodeService;
import com.hospital.v2.service.ClinicalOrderService;
import com.hospital.v2.service.MedicalRecordService;
import com.hospital.v2.service.PreTriageService;
import com.hospital.v2.service.ReActTriageAgent;
import com.hospital.v2.service.RegistrationService;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** 患者端：智能预问诊（SSE 流式）、发起分诊、预约挂号、病历查看。 */
@RestController
@RequestMapping("/api/patient")
public class PatientController {
    private static final ExecutorService SSE_EXECUTOR = Executors.newVirtualThreadPerTaskExecutor();
    private final PreTriageService preTriage;
    private final ReActTriageAgent agent;
    private final RegistrationService registration;
    private final MedicalRecordService records;
    private final com.hospital.v2.dao.Db db;
    private final CurrentUserService currentUser;
    private final com.hospital.v2.service.ManualReviewService manualReviews;
    private final SensitiveDataCrypto crypto;
    private final ClinicalOrderService orders;
    private final com.hospital.v2.service.CareEpisodeService episodes;
    private final com.hospital.v2.service.CareCaseFactService facts;
    private final com.hospital.v2.service.PaymentService payments;
    private final com.hospital.v2.service.WaitlistService waitlist;
    private final AgentEvidenceService evidenceService;

    /** 校准置信度自助确认门槛（hospital.triage.self-confirm-min-confidence，默认保守 0.60）。 */
    @org.springframework.beans.factory.annotation.Value(
            "${hospital.triage.self-confirm-min-confidence:0.60}")
    private double selfConfirmMinConfidence = 0.60;

    public PatientController(
            PreTriageService preTriage,
            ReActTriageAgent agent,
            RegistrationService registration,
            MedicalRecordService records,
            com.hospital.v2.dao.Db db,
            CurrentUserService currentUser,
            com.hospital.v2.service.ManualReviewService manualReviews,
            SensitiveDataCrypto crypto,
            ClinicalOrderService orders,
            com.hospital.v2.service.CareEpisodeService episodes,
            com.hospital.v2.service.CareCaseFactService facts,
            com.hospital.v2.service.PaymentService payments,
            com.hospital.v2.service.WaitlistService waitlist,
            AgentEvidenceService evidenceService) {
        this.evidenceService = evidenceService;
        this.preTriage = preTriage;
        this.agent = agent;
        this.registration = registration;
        this.records = records;
        this.db = db;
        this.currentUser = currentUser;
        this.manualReviews = manualReviews;
        this.crypto = crypto;
        this.orders = orders;
        this.episodes = episodes;
        this.facts = facts;
        this.payments = payments;
        this.waitlist = waitlist;
    }

    /** v3 患者证据：仅本人 run；服务端已完成患者视角脱敏投影（剥离原始 tool JSON 与疾病推断词）。 */
    @GetMapping("/runs/{runId}/evidence")
    public Result<?> runEvidence(
            @PathVariable long runId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long own = currentUser.patientId(principal, patientId);
        Map<String, Object> owned =
                db.queryOne(
                        "SELECT id FROM agent_run WHERE id=:id AND patient_id=:pid",
                        Map.of("id", runId, "pid", own));
        if (owned == null) throw new BizException(403, "无权访问该运行记录");
        return Result.ok(evidenceService.evidenceForPatient(runId));
    }

    @PostMapping("/session")
    public Result<?> session(
            @RequestParam(required = false) Long patientId,
            @RequestParam(defaultValue = "false") boolean forceNew,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        Map<String, Object> existing = forceNew ? null : preTriage.resumableSession(ownPatientId);
        if (existing != null) {
            Map<String, Object> resumed = new LinkedHashMap<>();
            resumed.put("sessionId", existing.get("session_id"));
            resumed.put("episodeId", existing.get("episode_id"));
            resumed.put("episodeStatus", existing.get("episode_status"));
            resumed.put("sessionStatus", existing.get("session_status"));
            resumed.put("resumed", true);
            return Result.ok(resumed);
        }
        Map<String, Object> episode =
                forceNew ? episodes.openFresh(ownPatientId) : episodes.open(ownPatientId);
        long sessionId =
                preTriage.startSession(ownPatientId, ((Number) episode.get("id")).longValue());
        episodes.attachSession(((Number) episode.get("id")).longValue(), ownPatientId, sessionId);
        return Result.ok(
                Map.of(
                        "sessionId",
                        sessionId,
                        "episodeId",
                        episode.get("id"),
                        "episodeStatus",
                        episode.get("status"),
                        "nextAction",
                        episode.get("current_action"),
                        "resumed",
                        false));
    }

    /** 服务端会话索引：即使浏览器缓存被清理，也能找回正在推进的预约会话。 */
    @GetMapping("/session/current")
    public Result<?> currentSession(
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long own = currentUser.patientId(principal, patientId);
        // 先找还能继续聊的会话；没有就退回最近一次（可能已锁定），
        // 否则患者刷新页面后 session_id 直接消失，对话历史与挂号上下文全部读不到。
        Map<String, Object> current = preTriage.resumableSession(own);
        if (current == null) current = preTriage.latestSession(own);
        return Result.ok(current == null ? Map.of("status", "EMPTY") : current);
    }

    /** 当前患者最近一条未完成的门诊任务，供刷新和跨页面恢复使用。 */
    @GetMapping("/episode/current")
    public Result<?> currentEpisode(
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Map<String, Object> episode =
                episodes.latestForPatient(currentUser.patientId(principal, patientId));
        return Result.ok(episode == null ? Map.of("status", "EMPTY") : episode);
    }

    @GetMapping("/episode/timeline")
    public Result<?> episodeTimeline(
            @RequestParam long episodeId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "episode:" + episodeId, "resource=episode_timeline");
        return Result.ok(episodes.currentForPatient(episodeId, ownPatientId));
    }

    /** 患者确认 Agent 从原话提取出的事实；原始聊天不会被覆盖。 */
    @GetMapping("/episode/facts")
    public Result<?> episodeFacts(
            @RequestParam long episodeId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "episode:" + episodeId, "resource=episode_facts");
        return Result.ok(facts.list(episodeId, ownPatientId));
    }

    @PostMapping("/episode/facts/confirm")
    public Result<?> confirmFact(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long requested =
                body.get("patientId") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        long episodeId = Long.parseLong(String.valueOf(body.get("episodeId")));
        long factId = Long.parseLong(String.valueOf(body.get("factId")));
        boolean accepted =
                Boolean.parseBoolean(String.valueOf(body.getOrDefault("accepted", true)));
        return Result.ok(
                facts.confirm(
                        episodeId,
                        patientId,
                        factId,
                        accepted,
                        principal == null ? "patient" : principal.username()));
    }

    /** 患者提交诊后随访反馈（RECOVERED / IMPROVING / WORSENED）。 */
    @PostMapping("/episode/follow-up")
    public Result<?> submitFollowUp(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long requested =
                body.get("patientId") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        long episodeId = Long.parseLong(String.valueOf(body.get("episodeId")));
        String outcome = String.valueOf(body.getOrDefault("outcome", "IMPROVING"));
        String note = body.get("note") == null ? "" : String.valueOf(body.get("note"));
        InputValidation.maxLength("随访结果", outcome, 32);
        InputValidation.maxLength("随访备注", note, 1000);
        audit(principal, "FOLLOW_UP_SUBMITTED", "episode:" + episodeId, "outcome=" + outcome);
        return Result.ok(episodes.submitFollowUp(episodeId, patientId, outcome, note));
    }

    /** 患者上传化验单/药盒图片或附注，解析后写入待确认事实账本。 */
    @PostMapping("/attachment/analyze")
    public Result<?> analyzeAttachment(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long requested =
                body.get("patientId") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        long episodeId = Long.parseLong(String.valueOf(body.get("episodeId")));
        String fileName = body.get("fileName") == null ? "" : String.valueOf(body.get("fileName"));
        String note = body.get("note") == null ? "" : String.valueOf(body.get("note"));
        InputValidation.maxLength("文件名", fileName, 255);
        InputValidation.maxLength("附件附注", note, 2000);
        audit(principal, "ATTACHMENT_ANALYZED", "episode:" + episodeId, "file=" + fileName);
        return Result.ok(facts.analyzeAttachment(episodeId, patientId, fileName, note));
    }

    /** 恢复患者刷新页面前的会话，避免前端看似“失忆”。 */
    @GetMapping("/session/history")
    public Result<?> sessionHistory(
            @RequestParam long sessionId, @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertPatientOwnsSession(principal, sessionId);
        audit(principal, "PHI_READ", "session:" + sessionId, "resource=session_history");
        Map<String, Object> session =
                db.queryOne(
                        "SELECT id, patient_id, episode_id, status, locked, summary, memory_summary FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        if (session == null) throw new BizException("预问诊会话不存在或已失效");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sessionId", sessionId);
        out.put("status", session.get("status"));
        out.put("locked", session.get("locked"));
        out.put("summary", session.get("summary"));
        out.put("memorySummary", preTriage.memorySummary(sessionId));
        out.put("episodeId", session.get("episode_id"));
        if (session.get("episode_id") instanceof Number episodeId) {
            out.put(
                    "episode",
                    episodes.currentForPatient(
                            episodeId.longValue(),
                            ((Number) session.get("patient_id")).longValue()));
        }
        out.put("messages", preTriage.history(sessionId));

        // 将最近一次分诊建议和预约结果一并恢复，刷新后仍可继续完成预约。
        Map<String, Object> suggestion =
                db.queryOne(
                        "SELECT s.id AS suggestion_id, s.run_id, s.department_id, dep.name AS department_name, dep.location_guide, "
                                + "s.doctor_id, doc.name AS doctor_name, s.confidence, s.red_flag, s.red_flag_level, s.red_flag_advice, "
                                + "COALESCE(s.urgency_level, CASE WHEN s.red_flag=1 THEN 'EMERGENCY' ELSE 'ROUTINE' END) urgency_level, "
                                + "s.alt_department_id, alt.name AS alt_department_name, s.alt_condition, s.pre_visit_advice, "
                                + "s.reason, s.status, s.registered, s.manual_question, s.review_note, s.reviewer, s.reviewer_role, s.review_time "
                                + "FROM triage_suggestion s "
                                + "LEFT JOIN department dep ON dep.id=s.department_id "
                                + "LEFT JOIN department alt ON alt.id=s.alt_department_id "
                                + "LEFT JOIN doctor doc ON doc.id=s.doctor_id "
                                + "WHERE s.session_id=:session AND s.patient_id=:patient "
                                + "ORDER BY s.id DESC LIMIT 1",
                        Map.of("session", sessionId, "patient", session.get("patient_id")));
        if (suggestion != null) {
            Map<String, Object> registration =
                    db.queryOne(
                            "SELECT id AS registration_id, work_date, period, status, payment_status FROM registration "
                                    + "WHERE suggestion_id=:suggestion AND patient_id=:patient ORDER BY id DESC LIMIT 1",
                            Map.of(
                                    "suggestion",
                                    suggestion.get("suggestion_id"),
                                    "patient",
                                    session.get("patient_id")));
            List<Map<String, Object>> schedules = List.of();
            if (suggestion.get("doctor_id") instanceof Number doctorId) {
                Map<String, Object> scheduleParams = new LinkedHashMap<>();
                scheduleParams.put("doctor", doctorId.longValue());
                scheduleParams.put("patient", session.get("patient_id"));
                scheduleParams.put(
                        "today",
                        LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString());
                schedules =
                        db.query(
                                "SELECT work_date, period FROM doctor_schedule WHERE doctor_id=:doctor AND status=1 "
                                        + "AND remain_num>0 AND work_date>=:today "
                                        + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                                        + "AND r.work_date=doctor_schedule.work_date AND r.period=doctor_schedule.period "
                                        + "AND r.status NOT IN ('CANCEL','CANCELLED','EXPIRED')) "
                                        + "ORDER BY work_date, period",
                                scheduleParams);
            }
            Map<String, Object> schedule =
                    schedules.stream()
                            .filter(
                                    candidate ->
                                            ScheduleAvailabilityPolicy.isBookable(
                                                    candidate.get("work_date"),
                                                    candidate.get("period")))
                            .findFirst()
                            .orElse(null);
            Map<String, Object> slot = registration != null ? registration : schedule;
            suggestion.put(
                    "suggested_date",
                    slot == null
                            ? ""
                            : String.valueOf(slot.get("work_date"))
                                    + " "
                                    + String.valueOf(slot.get("period")));
            String reviewStatus = String.valueOf(suggestion.get("status"));
            boolean pendingReview =
                    "PENDING".equals(reviewStatus) || "NEED_MORE_INFO".equals(reviewStatus);
            boolean confirmed =
                    "CONFIRMED".equals(reviewStatus)
                            || "REGISTERED".equals(reviewStatus)
                            || registration != null;
            suggestion.put("needs_confirmation", pendingReview);
            suggestion.put("can_register", registration == null && confirmed && schedule != null);
            suggestion.put("manual_review", pendingReview);
            suggestion.put("queue_code", queueCode(suggestion.get("suggestion_id")));
            suggestion.put(
                    "next_action",
                    pendingReview
                            ? "WAIT_FOR_CLINICAL_REVIEW"
                            : confirmed ? "PATIENT_CAN_BOOK" : "CONTACT_HUMAN");
            out.put("suggestion", suggestion);
            if (registration != null) out.put("registration", registration);
        }
        return Result.ok(out);
    }

    /** Sensitive patient text travels in the request body, not in URL/query logs. */
    @PostMapping(
            value = "/chat",
            consumes = MediaType.APPLICATION_JSON_VALUE,
            produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter chatPost(
            @RequestBody ChatRequest request, @AuthenticationPrincipal AuthPrincipal principal) {
        return streamChat(request.sessionId(), request.msg(), principal);
    }

    private SseEmitter streamChat(long sessionId, String msg, AuthPrincipal principal) {
        if (msg != null && msg.length() > 4000) throw new BizException("单条主诉不能超过 4000 个字符");
        currentUser.assertPatientOwnsSession(principal, sessionId);
        if (preTriage.isLocked(sessionId)) throw new BizException("本次预问诊已结束，请开始新的咨询");
        SseEmitter em = new SseEmitter(60000L);
        CompletableFuture.runAsync(
                () -> {
                    try {
                        if (msg != null && !msg.isBlank()) {
                            preTriage.appendUser(sessionId, msg);
                            manualReviews.reopenAfterPatientReply(sessionId);
                            episodes.reopenReviewAfterPatientReply(sessionId);
                            sendEvent(
                                    em,
                                    "step",
                                    "{\"phase\":\"memory\",\"label\":\"已提取症状记忆与阴性排除项\",\"factSync\":true}");
                        }
                        sendEvent(em, "step", "{\"phase\":\"streaming\",\"label\":\"正在生成临床导诊回复\"}");
                        boolean realStreaming =
                                preTriage.streamReply(
                                        sessionId,
                                        msg == null ? "" : msg,
                                        token -> send(em, token),
                                        full -> {
                                            send(em, "[DONE]");
                                            em.complete();
                                        },
                                        em::completeWithError);
                        if (realStreaming) return;
                        String reply = preTriage.generateReply(sessionId, msg == null ? "" : msg);
                        for (String chunk : chunk(reply)) {
                            em.send(SseEmitter.event().data(chunk));
                            Thread.sleep(35);
                        }
                        em.send(SseEmitter.event().data("[DONE]"));
                        em.complete();
                    } catch (Exception e) {
                        em.completeWithError(e);
                    }
                },
                SSE_EXECUTOR);
        return em;
    }

    public record ChatRequest(long sessionId, String msg) {}

    private void send(SseEmitter emitter, String data) {
        try {
            emitter.send(SseEmitter.event().data(data));
        } catch (java.io.IOException e) {
            emitter.completeWithError(e);
        }
    }

    private void sendEvent(SseEmitter emitter, String name, String data) {
        try {
            emitter.send(SseEmitter.event().name(name).data(data));
        } catch (java.io.IOException e) {
            emitter.completeWithError(e);
        }
    }

    public record TriageRequest(long sessionId, String complaint, Long patientId) {}

    /** 发起 ReAct 分诊并锁定会话。主诉只允许进入 JSON body，避免出现在 URL/代理访问日志。 */
    @PostMapping(value = "/triage", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Result<?> triage(
            @RequestBody TriageRequest request, @AuthenticationPrincipal AuthPrincipal principal) {
        long sessionId = request.sessionId();
        Long patientId = request.patientId();
        String complaint = request.complaint();
        if (complaint == null || complaint.isBlank() || complaint.length() > 4000) {
            throw new BizException("主诉不能为空且不能超过 4000 个字符");
        }
        long ownPatientId = currentUser.patientId(principal, patientId);
        currentUser.assertPatientOwnsSession(principal, sessionId);
        if (preTriage.isLocked(sessionId)) throw new BizException("本次会话已完成，请开始新的预问诊");
        String completeComplaint = preTriage.triageComplaint(sessionId, complaint);
        PreTriageService.Readiness readiness =
                preTriage.assessReadiness(sessionId, completeComplaint);
        if (!readiness.ready()
                && !preTriage.hasPrioritySafetySignal(sessionId, completeComplaint)) {
            throw new BizException("信息尚不完整，请先补充：" + String.join("、", readiness.missing()));
        }
        TriageResult r = agent.triage(sessionId, ownPatientId, completeComplaint);
        audit(
                principal,
                "TRIAGE_DECISION",
                "session:" + sessionId,
                "patient=" + ownPatientId + ", complaint_length=" + completeComplaint.length());
        boolean needsReview = Boolean.TRUE.equals(r.suggestion().get("needs_confirmation"));
        boolean redFlag =
                Integer.valueOf(String.valueOf(r.suggestion().getOrDefault("red_flag", 0))) == 1;
        long newSuggestionId = ((Number) r.suggestion().get("suggestion_id")).longValue();
        db.update(
                "UPDATE triage_suggestion SET status='SUPERSEDED' WHERE session_id=:session AND patient_id=:patient "
                        + "AND id<>:current AND status IN ('PENDING','NEED_MORE_INFO') AND registered=0",
                Map.of("session", sessionId, "patient", ownPatientId, "current", newSuggestionId));
        r.suggestion().put("status", needsReview ? "PENDING" : "CONFIRMED");
        r.suggestion().put("review_status", needsReview ? "PENDING" : "CONFIRMED");
        r.suggestion().put("queue_code", queueCode(newSuggestionId));
        r.suggestion().put("manual_review", needsReview);
        // 危急征象优先级高于人工审核和预约：客户端必须进入急诊指引，不能把红旗结果
        // 显示成普通“等待审核”，否则患者会误以为可以继续排号。
        r.suggestion()
                .put(
                        "next_action",
                        redFlag
                                ? "CONTACT_EMERGENCY"
                                : (needsReview ? "WAIT_FOR_CLINICAL_REVIEW" : "PATIENT_CAN_BOOK"));
        episodes.onTriage(
                sessionId,
                redFlag,
                needsReview,
                String.valueOf(r.suggestion().getOrDefault("reason", "")));
        if (!needsReview || redFlag) {
            preTriage.lock(
                    sessionId,
                    redFlag
                            ? "命中风险规则，已转人工/急诊处理"
                            : "分诊完成，建议科室(id=" + r.suggestion().get("department_id") + ")");
        }
        return Result.ok(r.suggestion());
    }

    /** 自助兜底：列出可自主选择的门诊科室（非危急征象且暂无人复核时，患者可自助选科室继续挂号）。 */
    @GetMapping("/departments")
    public Result<?> departments() {
        return Result.ok(
                db.query(
                        "SELECT id, name, code, min_age, max_age, allowed_gender, location_guide FROM department ORDER BY id",
                        Map.of()));
    }

    public record SelfConfirmRequest(long suggestionId, long departmentId, Long patientId) {}

    /**
     * 非红旗待复核分诊的患者自助确认通道：避免后台无人值守时患者流程卡死。 仅限常规紧急度、已有有效置信度证据、且选择建议科室（含备选科室）的 PENDING 建议；
     * NEED_MORE_INFO、紧急/急诊、置信度为 0（模型降级/兜底）一律等待人工复核，不得自助放行。
     */
    @PostMapping(value = "/triage/self-confirm", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Transactional
    public Result<?> selfConfirmTriage(
            @RequestBody SelfConfirmRequest request,
            @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertPatientOwnsSuggestion(principal, request.suggestionId());
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT id, session_id, patient_id, department_id, alt_department_id, confidence, urgency_level, "
                                + "red_flag, status, registered FROM triage_suggestion WHERE id=:id",
                        Map.of("id", request.suggestionId()));
        if (sug == null) throw new BizException("分诊建议不存在");
        int redFlag = asFlag(sug.get("red_flag"));
        if (redFlag == 1) {
            throw new BizException("当前命中高危红旗征象，禁止自助绕过安全边界，请立即前往急诊或联系医护");
        }
        if (asFlag(sug.get("registered")) == 1) {
            throw new BizException("该分诊建议已完成挂号");
        }
        String status = String.valueOf(sug.getOrDefault("status", ""));
        if ("NEED_MORE_INFO".equals(status)) {
            throw new BizException(403, "当前分诊需要补充信息并经人工复核，不能自助确认，请按复核问题补充后等待医护处理");
        }
        if (!"PENDING".equals(status)) {
            throw new BizException("当前分诊状态无需自助确认");
        }
        String urgency = String.valueOf(sug.getOrDefault("urgency_level", "ROUTINE"));
        if (!"ROUTINE".equalsIgnoreCase(urgency)) {
            throw new BizException(403, "当前分诊紧急度为 " + urgency + "，必须由医护人工复核，不能自助确认");
        }
        double confidence = sug.get("confidence") instanceof Number n ? n.doubleValue() : 0;
        if (!(confidence >= selfConfirmMinConfidence)) {
            throw new BizException(403, "当前分诊校准置信度未达到自助确认门槛（证据不足或模型降级），必须等待人工复核");
        }
        Long suggestedDept = sug.get("department_id") instanceof Number n ? n.longValue() : null;
        Long altDept = sug.get("alt_department_id") instanceof Number n ? n.longValue() : null;
        if (suggestedDept == null
                || (request.departmentId() != suggestedDept
                        && (altDept == null || request.departmentId() != altDept))) {
            throw new BizException(403, "自助确认只能选择系统建议科室或备选科室，其他科室需经人工复核调整");
        }
        Map<String, Object> dept =
                db.queryOne(
                        "SELECT id, name, min_age, max_age, allowed_gender FROM department WHERE id=:id",
                        Map.of("id", request.departmentId()));
        if (dept == null) throw new BizException("所选科室不存在");

        long ownPatientId = ((Number) sug.get("patient_id")).longValue();
        long sessionId = ((Number) sug.get("session_id")).longValue();
        Map<String, Object> patient =
                db.queryOne(
                        "SELECT age, gender FROM patient_profile WHERE id=:id",
                        Map.of("id", ownPatientId));
        Integer age =
                patient != null && patient.get("age") instanceof Number n ? n.intValue() : null;
        String gender =
                patient == null || patient.get("gender") == null
                        ? ""
                        : String.valueOf(patient.get("gender")).trim();
        if (age == null || gender.isBlank() || "未知".equals(gender)) {
            throw new BizException(403, "患者年龄/性别未记录，无法核验科室人群适配，必须等待人工复核");
        }
        int minAge = dept.get("min_age") instanceof Number n ? n.intValue() : 0;
        int maxAge = dept.get("max_age") instanceof Number n ? n.intValue() : 150;
        String allowedGender = String.valueOf(dept.getOrDefault("allowed_gender", "ALL"));
        if (("F".equalsIgnoreCase(allowedGender) && "男".equals(gender))
                || ("M".equalsIgnoreCase(allowedGender) && "女".equals(gender))) {
            throw new BizException("患者性别与所选专科不符，请选择其他科室");
        }
        if (age < minAge || age > maxAge) {
            throw new BizException("患者年龄与所选科室接诊范围不符，请选择合适科室");
        }

        List<Map<String, Object>> availDocs =
                db.query(
                        "SELECT d.id FROM doctor d JOIN doctor_schedule s ON s.doctor_id=d.id "
                                + "WHERE d.department_id=:dept AND s.status=1 AND s.remain_num>0 "
                                + "AND s.work_date >= :today "
                                + "ORDER BY s.work_date, CASE WHEN d.user_id IS NULL THEN 1 ELSE 0 END, d.id LIMIT 1",
                        Map.of(
                                "dept",
                                request.departmentId(),
                                "today",
                                LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                                        .toString()));
        Long doctorId =
                availDocs.isEmpty() ? null : ((Number) availDocs.get(0).get("id")).longValue();
        if (doctorId == null) {
            List<Map<String, Object>> anyDocs =
                    db.query(
                            "SELECT id FROM doctor WHERE department_id=:dept "
                                    + "ORDER BY CASE WHEN user_id IS NULL THEN 1 ELSE 0 END, id LIMIT 1",
                            Map.of("dept", request.departmentId()));
            if (!anyDocs.isEmpty()) doctorId = ((Number) anyDocs.get(0).get("id")).longValue();
        }
        if (doctorId == null) throw new BizException("所选科室暂无接诊医生，请选择其他科室");

        // 保留 manual_question 与复核原因留痕；带原状态条件更新，护士并发复核时以先到者为准。
        int updated =
                db.update(
                        "UPDATE triage_suggestion SET department_id=:dept, doctor_id=:doc, status='CONFIRMED', "
                                + "reviewer='患者自助确认', reviewer_role='patient', review_time=CURRENT_TIMESTAMP, "
                                + "review_note='临床复核暂未接单，患者已自助确认建议科室并继续挂号（原复核问题保留留痕）' "
                                + "WHERE id=:id AND status='PENDING' AND registered=0 AND red_flag=0",
                        Map.of(
                                "dept",
                                request.departmentId(),
                                "doc",
                                doctorId,
                                "id",
                                request.suggestionId()));
        if (updated == 0) {
            throw new BizException(409, "该分诊建议状态已变化（可能已被医护复核处理），请刷新后查看最新结果");
        }
        episodes.onManualReviewConfirmed(request.suggestionId(), "患者自助确认", principal.userId());
        preTriage.lock(sessionId, "患者已自助确认科室：" + dept.get("name"));
        audit(
                principal,
                "PATIENT_SELF_CONFIRM",
                "suggestion:" + request.suggestionId(),
                "patient="
                        + ownPatientId
                        + ", department="
                        + request.departmentId()
                        + ", doctor="
                        + doctorId);
        return Result.ok(
                Map.of(
                        "suggestion_id", request.suggestionId(),
                        "department_id", request.departmentId(),
                        "department_name", String.valueOf(dept.get("name")),
                        "doctor_id", doctorId,
                        "status", "CONFIRMED"));
    }

    private static int asFlag(Object value) {
        if (value instanceof Boolean b) return b ? 1 : 0;
        if (value instanceof Number n) return n.intValue() == 1 ? 1 : 0;
        String s = String.valueOf(value);
        return ("1".equals(s) || "true".equalsIgnoreCase(s)) ? 1 : 0;
    }

    @GetMapping("/available-slots")
    public Result<?> availableSlots(
            @RequestParam long suggestionId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertPatientOwnsSuggestion(principal, suggestionId);
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT patient_id FROM triage_suggestion WHERE id=:id",
                        Map.of("id", suggestionId));
        Long sugPatient =
                sug != null && sug.get("patient_id") instanceof Number n
                        ? n.longValue()
                        : patientId;
        long ownPatientId = currentUser.patientId(principal, sugPatient);
        List<Map<String, Object>> slots = registration.availableSlots(suggestionId, ownPatientId);
        episodes.onSlotsLoaded(suggestionId, ownPatientId, !slots.isEmpty());
        return Result.ok(slots);
    }

    @PostMapping("/register")
    @Transactional
    public Result<?> register(
            @RequestParam long suggestionId,
            @RequestParam(required = false) Long scheduleId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertPatientOwnsSuggestion(principal, suggestionId);
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT patient_id FROM triage_suggestion WHERE id=:id",
                        Map.of("id", suggestionId));
        Long sugPatient =
                sug != null && sug.get("patient_id") instanceof Number n
                        ? n.longValue()
                        : patientId;
        long ownPatientId = currentUser.patientId(principal, sugPatient);
        Map<String, Object> result = registration.register(suggestionId, ownPatientId, scheduleId);
        audit(
                principal,
                "REGISTRATION_CREATED",
                "suggestion:" + suggestionId,
                "patient=" + ownPatientId + ", schedule=" + scheduleId);
        Object registrationId = result.get("registration_id");
        if (registrationId instanceof Number id)
            episodes.onBooked(suggestionId, ownPatientId, id.longValue());
        return Result.ok(result);
    }

    /** 患者自助取消未就诊预约并释放号源（已支付挂号费走统一退费事务并同步取消病程）。 */
    @PostMapping("/registration/cancel")
    @Transactional
    public Result<?> cancelRegistration(
            @RequestParam long registrationId, @AuthenticationPrincipal AuthPrincipal principal) {
        // 与支付/服务台保持同一锁顺序：先锁账单，再锁挂号，避免死锁。
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT id, status FROM bill WHERE bill_type='REGISTRATION' AND source_id=:id FOR UPDATE",
                        Map.of("id", registrationId));
        Map<String, Object> reg =
                db.queryOne(
                        "SELECT r.id, r.patient_id, r.schedule_id, r.suggestion_id, r.status, r.payment_status, pp.user_id "
                                + "FROM registration r JOIN patient_profile pp ON pp.id=r.patient_id "
                                + "WHERE r.id=:id FOR UPDATE",
                        Map.of("id", registrationId));
        if (reg == null) throw new BizException("挂号单不存在");
        if (!"admin".equals(principal.role())
                && !Long.valueOf(principal.userId())
                        .equals(((Number) reg.get("user_id")).longValue())) {
            throw new BizException("无权取消其他患者的预约");
        }
        String status = String.valueOf(reg.getOrDefault("status", ""));
        Map<String, Object> episodeRow =
                db.queryOne(
                        "SELECT e.status FROM registration r JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id WHERE r.id=:id",
                        Map.of("id", registrationId));
        String episodeStatus = episodeRow == null ? "" : String.valueOf(episodeRow.get("status"));
        if ("DONE".equals(status)
                || "CHECKED_IN".equals(status)
                || CareEpisodeService.CHECKED_IN.equals(episodeStatus)
                || CareEpisodeService.WAITING_DOCTOR.equals(episodeStatus)
                || CareEpisodeService.IN_CONSULTATION.equals(episodeStatus)) {
            throw new BizException("已到院签到或已接诊的挂号单无法自助取消，请联系门诊服务台");
        }
        if ("CANCEL".equals(status) || "CANCELLED".equals(status) || "EXPIRED".equals(status)) {
            throw new BizException("该挂号单已取消或已过期");
        }
        long ownPatientId = ((Number) reg.get("patient_id")).longValue();
        String billStatus = bill == null ? "NONE" : String.valueOf(bill.get("status"));
        if ("PAID".equals(billStatus)) {
            payments.refundBill(
                    ((Number) bill.get("id")).longValue(), "患者自助取消预约", principal.username());
        } else {
            int updated =
                    db.update(
                            "UPDATE registration SET status='CANCELLED' WHERE id=:id AND status IN ('AWAITING_PAYMENT','PAID')",
                            Map.of("id", registrationId));
            if (updated == 0) throw new BizException("挂号单状态已变更，请刷新后重试");
            if (reg.get("schedule_id") != null) {
                db.update(
                        "UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id",
                        Map.of("id", reg.get("schedule_id")));
            }
            if ("UNPAID".equals(billStatus)) {
                db.update(
                        "UPDATE bill SET status='CANCELLED' WHERE id=:id AND status='UNPAID'",
                        Map.of("id", bill.get("id")));
            }
        }
        if (reg.get("suggestion_id") instanceof Number suggestionId) {
            db.update(
                    "UPDATE triage_suggestion SET registered=0, status='CONFIRMED' "
                            + "WHERE id=:id AND status='REGISTERED'",
                    Map.of("id", suggestionId.longValue()));
        }
        if (reg.get("schedule_id") != null) {
            Map<String, Object> schedInfo =
                    db.queryOne(
                            "SELECT department_id, work_date, period FROM doctor_schedule WHERE id=:id",
                            Map.of("id", reg.get("schedule_id")));
            if (schedInfo != null && schedInfo.get("department_id") instanceof Number deptNum) {
                waitlist.promoteNextIfWaiting(
                        deptNum.longValue(), schedInfo.get("work_date"), schedInfo.get("period"));
            }
        }
        episodes.cancelForRegistration(registrationId, principal.role(), principal.userId());
        audit(
                principal,
                "PATIENT_CANCEL_REGISTRATION",
                "registration:" + registrationId,
                "patient=" + ownPatientId);
        return Result.ok(Map.of("registration_id", registrationId, "status", "CANCELLED"));
    }

    /** 患者查询本人候补队列状态。 */
    @GetMapping("/waitlist")
    public Result<?> listWaitlist(
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        return Result.ok(waitlist.forPatient(ownPatientId));
    }

    /** 目标科室/时段满号时加入智能候补队列。 */
    @PostMapping("/waitlist/join")
    public Result<?> joinWaitlist(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long patientId = body.get("patientId") instanceof Number n ? n.longValue() : null;
        long ownPatientId = currentUser.patientId(principal, patientId);
        Long suggestionId = body.get("suggestionId") instanceof Number n ? n.longValue() : null;
        if (suggestionId != null) {
            currentUser.assertPatientOwnsSuggestion(principal, suggestionId);
        }
        long departmentId = Long.parseLong(String.valueOf(body.get("departmentId")));
        Long doctorId = body.get("doctorId") instanceof Number n ? n.longValue() : null;
        String workDate = String.valueOf(body.get("workDate"));
        String period = String.valueOf(body.get("period"));
        // priority 由服务端按分诊紧急度决定，客户端传入值一律忽略（兼容旧前端传参）。
        return Result.ok(
                waitlist.join(
                        ownPatientId, suggestionId, departmentId, doctorId, workDate, period));
    }

    /** 患者主动取消候补。 */
    @PostMapping("/waitlist/cancel")
    public Result<?> cancelWaitlist(
            @RequestParam long waitlistId,
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        return Result.ok(waitlist.cancel(ownPatientId, waitlistId));
    }

    /** 到院签到：预约只能先进入 CHECKED_IN，不能由患者或医生直接跳到完成。 */
    @PostMapping("/registration/check-in")
    @Transactional
    public Result<?> checkIn(
            @RequestParam long registrationId, @AuthenticationPrincipal AuthPrincipal principal) {
        long patientId = currentUser.registrationPatientId(principal, registrationId);
        Map<String, Object> row =
                db.queryOne(
                        "SELECT r.id, r.status, r.payment_status, r.work_date, r.period, e.id episode_id, e.status episode_status "
                                + "FROM registration r JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id "
                                + "WHERE r.id=:registration AND r.patient_id=:patient FOR UPDATE",
                        Map.of("registration", registrationId, "patient", patientId));
        if (row == null) throw new BizException("预约不存在或不属于当前患者");
        if (!"PAID".equals(String.valueOf(row.get("payment_status")))) {
            throw new BizException("请先完成挂号缴费后再签到");
        }
        if (!"PAID".equals(String.valueOf(row.get("status")))
                && !"CHECKED_IN".equals(String.valueOf(row.get("status")))) {
            throw new BizException("当前预约状态不可签到：" + row.get("status"));
        }
        if (!ScheduleAvailabilityPolicy.isCheckInOpen(row.get("work_date"), row.get("period"))) {
            throw new BizException("签到仅限预约当日且在该时段结束前办理，请联系服务台处理");
        }
        long episodeId = ((Number) row.get("episode_id")).longValue();
        String episodeStatus = String.valueOf(row.get("episode_status"));
        if (CareEpisodeService.CHECKED_IN.equals(episodeStatus)
                || CareEpisodeService.WAITING_DOCTOR.equals(episodeStatus)) {
            // 幂等路径同样回填 registration 状态，消除双状态源不一致。
            db.update(
                    "UPDATE registration SET status='CHECKED_IN' WHERE id=:id AND status='PAID'",
                    Map.of("id", registrationId));
            return Result.ok(
                    Map.of(
                            "registrationId",
                            registrationId,
                            "episodeId",
                            episodeId,
                            "status",
                            episodeStatus,
                            "idempotent",
                            true));
        }
        episodes.advance(
                episodeId,
                CareEpisodeService.CHECKED_IN,
                "PATIENT_CHECKED_IN",
                "PATIENT",
                patientId,
                "check-in:" + registrationId,
                "患者已到院签到",
                principal);
        // 签到同步推进 registration：已签到挂号单不可再自助取消（cancel 已拦截 CHECKED_IN）。
        int regUpdated =
                db.update(
                        "UPDATE registration SET status='CHECKED_IN' WHERE id=:id AND status='PAID'",
                        Map.of("id", registrationId));
        if (regUpdated == 0) throw new BizException("挂号状态已变化，请刷新后重试");
        audit(principal, "CHECK_IN", "registration:" + registrationId, "episode=" + episodeId);
        return Result.ok(
                Map.of(
                        "registrationId",
                        registrationId,
                        "episodeId",
                        episodeId,
                        "status",
                        CareEpisodeService.CHECKED_IN));
    }

    @GetMapping("/registrations")
    public Result<?> registrations(
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "patient:" + ownPatientId, "resource=registrations");
        return Result.ok(
                Pagination.requested(page, size)
                        ? registration.myRegistrations(ownPatientId, Pagination.of(page, size))
                        : registration.myRegistrations(ownPatientId));
    }

    @GetMapping("/records")
    public Result<?> records(
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "patient:" + ownPatientId, "resource=medical_records");
        return Result.ok(
                Pagination.requested(page, size)
                        ? records.myRecords(ownPatientId, Pagination.of(page, size))
                        : records.myRecords(ownPatientId));
    }

    @GetMapping("/exam-orders")
    public Result<?> examOrders(
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "patient:" + ownPatientId, "resource=exam_orders");
        return Result.ok(
                Pagination.requested(page, size)
                        ? orders.patientExams(ownPatientId, Pagination.of(page, size))
                        : orders.patientExams(ownPatientId));
    }

    @GetMapping("/prescriptions")
    public Result<?> prescriptions(
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "patient:" + ownPatientId, "resource=prescriptions");
        return Result.ok(
                Pagination.requested(page, size)
                        ? orders.patientPrescriptions(ownPatientId, Pagination.of(page, size))
                        : orders.patientPrescriptions(ownPatientId));
    }

    @GetMapping("/record/detail")
    public Result<?> recordDetail(
            @RequestParam long recordId, @AuthenticationPrincipal AuthPrincipal principal) {
        currentUser.assertPatientOwnsRecord(principal, recordId);
        return Result.ok(records.detailForPatient(recordId));
    }

    /** 家庭就诊人列表（支持本人、父母、子女等多成员切换）。 */
    @GetMapping("/profiles")
    public Result<?> profiles(@AuthenticationPrincipal AuthPrincipal principal) {
        if ("admin".equals(principal.role())) {
            List<Map<String, Object>> rows =
                    db.query(
                            "SELECT * FROM patient_profile ORDER BY is_default DESC, id ASC LIMIT 50",
                            Map.of());
            rows.forEach(this::maskSensitiveFields);
            return Result.ok(rows);
        }
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT * FROM patient_profile WHERE user_id=:u ORDER BY is_default DESC, id ASC",
                        Map.of("u", principal.userId()));
        rows.forEach(this::maskSensitiveFields);
        return Result.ok(rows);
    }

    /** 新增家庭就诊人档案（最多绑定 10 名成员）。 */
    @PostMapping("/profiles")
    @Transactional
    public Result<?> createFamilyProfile(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        if (principal == null || !"patient".equals(principal.role())) {
            throw new BizException("仅患者账号可添加家庭就诊人");
        }
        Map<String, Object> countRow =
                db.queryOne(
                        "SELECT COUNT(*) cnt FROM patient_profile WHERE user_id=:u",
                        Map.of("u", principal.userId()));
        if (countRow != null && ((Number) countRow.get("cnt")).longValue() >= 10) {
            throw new BizException("单个账号最多绑定 10 位家庭就诊人");
        }
        String name = textOrNull(body.get("name"));
        if (name == null || name.length() > 32) throw new BizException("请填写就诊人姓名（不超过 32 个字符）");
        String relation = textOrNull(body.get("relation"));
        if (relation == null) relation = "OTHER";
        String gender = textOrNull(body.get("gender"));
        InputValidation.maxLength("关系", relation, 16);
        InputValidation.maxLength("性别", gender, 4);
        InputValidation.maxLength("过敏史", body.get("allergic_history"), 255);
        InputValidation.maxLength("既往史", body.get("past_history"), 255);
        InputValidation.optionalPhone(body.get("phone"));
        InputValidation.optionalIdCard(body.get("id_card"));
        Integer age =
                body.get("age") == null || String.valueOf(body.get("age")).isBlank()
                        ? null
                        : Integer.parseInt(String.valueOf(body.get("age")));
        if (age != null && (age < 0 || age > 130)) throw new BizException("年龄范围必须在 0-130 之间");
        int isPregnant =
                Boolean.TRUE.equals(body.get("is_pregnant"))
                                || "1".equals(String.valueOf(body.get("is_pregnant")))
                        ? 1
                        : 0;
        Integer gestationalWeeks =
                body.get("gestational_weeks") == null
                                || String.valueOf(body.get("gestational_weeks")).isBlank()
                        ? null
                        : Integer.parseInt(String.valueOf(body.get("gestational_weeks")));

        Map<String, Object> p = new LinkedHashMap<>();
        p.put("user_id", principal.userId());
        p.put("name", name);
        p.put("gender", gender == null ? "" : gender);
        p.put("age", age);
        p.put("relation", relation.toUpperCase(java.util.Locale.ROOT));
        p.put(
                "allergic_history",
                textOrNull(body.get("allergic_history")) == null
                        ? ""
                        : textOrNull(body.get("allergic_history")));
        p.put(
                "past_history",
                textOrNull(body.get("past_history")) == null
                        ? ""
                        : textOrNull(body.get("past_history")));
        p.put("is_pregnant", isPregnant);
        p.put("gestational_weeks", gestationalWeeks);
        String phone = plainSensitive(body.get("phone"));
        String idCard = plainSensitive(body.get("id_card"));
        p.put("phone", phone == null ? null : crypto.encrypt(phone));
        p.put("id_card", idCard == null ? null : crypto.encrypt(idCard));
        p.put("id_card_hash", idCard == null ? null : crypto.sha256(idCard));
        long id =
                db.insert(
                        "INSERT INTO patient_profile (user_id, name, gender, age, relation, is_default, "
                                + "allergic_history, past_history, is_pregnant, gestational_weeks, phone, id_card, id_card_hash) "
                                + "VALUES (:user_id,:name,:gender,:age,:relation,0,:allergic_history,:past_history,:is_pregnant,:gestational_weeks,:phone,:id_card,:id_card_hash)",
                        p);
        audit(
                principal,
                "FAMILY_PROFILE_CREATED",
                "patient:" + id,
                "relation=" + p.get("relation"));
        Map<String, Object> created =
                db.queryOne("SELECT * FROM patient_profile WHERE id=:id", Map.of("id", id));
        if (created != null) maskSensitiveFields(created);
        return Result.ok(created);
    }

    /** 切换当前默认就诊人。 */
    @PostMapping("/profiles/default")
    @Transactional
    public Result<?> setDefaultProfile(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long requested = Long.parseLong(String.valueOf(body.get("patientId")));
        long ownPatientId = currentUser.patientId(principal, requested);
        db.update(
                "UPDATE patient_profile SET is_default=0 WHERE user_id=:u",
                Map.of("u", principal.userId()));
        db.update(
                "UPDATE patient_profile SET is_default=1 WHERE id=:id AND user_id=:u",
                Map.of("id", ownPatientId, "u", principal.userId()));
        return Result.ok(Map.of("defaultPatientId", ownPatientId));
    }

    // ---- 个人档案（查看/维护性别、年龄、慢病史、过敏史） ----
    @GetMapping("/profile")
    public Result<?> profile(
            @RequestParam(required = false) Long patientId,
            @AuthenticationPrincipal AuthPrincipal principal) {
        long ownPatientId = currentUser.patientId(principal, patientId);
        audit(principal, "PHI_READ", "patient:" + ownPatientId, "resource=profile");
        Map<String, Object> row =
                db.queryOne(
                        "SELECT * FROM patient_profile WHERE id=:id", Map.of("id", ownPatientId));
        if (row == null) throw new BizException("患者档案不存在");
        maskSensitiveFields(row);
        return Result.ok(row);
    }

    @PostMapping("/profile/save")
    public Result<?> profileSave(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long requested =
                body.get("id") == null ? null : Long.valueOf(String.valueOf(body.get("id")));
        long id = currentUser.patientId(principal, requested);
        InputValidation.maxLengths(
                body,
                Map.of(
                        "name", InputValidation.limit("姓名", 32),
                        "gender", InputValidation.limit("性别", 4),
                        "allergic_history", InputValidation.limit("过敏史", 255),
                        "past_history", InputValidation.limit("既往史", 255)));
        if (body.get("age") != null && !String.valueOf(body.get("age")).isBlank()) {
            int age = Integer.parseInt(String.valueOf(body.get("age")));
            if (age < 0 || age > 130) throw new BizException("年龄范围必须在 0-130 之间");
        }
        // 脱敏回显值（含 *）不是新录入，不做格式校验；plainSensitive 已将其识别为未修改。
        InputValidation.optionalPhone(plainSensitive(body.get("phone")));
        InputValidation.optionalIdCard(plainSensitive(body.get("id_card")));
        Map<String, Object> safe = new LinkedHashMap<>(body);
        safe.put("id", id);
        String phone = plainSensitive(body.get("phone"));
        String idCard = plainSensitive(body.get("id_card"));
        if (phone != null) {
            safe.put("phone", crypto.encrypt(phone));
        }
        if (idCard != null) {
            safe.put("id_card", crypto.encrypt(idCard));
            safe.put("id_card_hash", crypto.sha256(idCard));
        }
        String sql =
                "UPDATE patient_profile SET name=:name, gender=:gender, age=:age, "
                        + "allergic_history=:allergic_history, past_history=:past_history";
        if (body.containsKey("is_pregnant")) {
            safe.put(
                    "is_pregnant",
                    Boolean.TRUE.equals(body.get("is_pregnant"))
                                    || "1".equals(String.valueOf(body.get("is_pregnant")))
                            ? 1
                            : 0);
            sql += ", is_pregnant=:is_pregnant";
        }
        if (body.containsKey("gestational_weeks")) {
            safe.put(
                    "gestational_weeks",
                    body.get("gestational_weeks") == null
                                    || String.valueOf(body.get("gestational_weeks")).isBlank()
                            ? null
                            : Integer.parseInt(String.valueOf(body.get("gestational_weeks"))));
            sql += ", gestational_weeks=:gestational_weeks";
        }
        if (phone != null) sql += ", phone=:phone";
        if (idCard != null) sql += ", id_card=:id_card, id_card_hash=:id_card_hash";
        db.update(sql + " WHERE id=:id", safe);
        return Result.ok();
    }

    @PostMapping("/payment/recharge")
    @Transactional
    public Result<?> recharge(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal principal) {
        Long requested =
                body.get("patientId") == null
                        ? null
                        : Long.valueOf(String.valueOf(body.get("patientId")));
        long patientId = currentUser.patientId(principal, requested);
        BigDecimal amount;
        try {
            amount = new BigDecimal(String.valueOf(body.get("amount")));
        } catch (RuntimeException e) {
            throw new BizException("充值金额格式无效");
        }
        return Result.ok(
                payments.recharge(
                        patientId, amount, principal == null ? "patient" : principal.username()));
    }

    private void maskSensitiveFields(Map<String, Object> row) {
        row.put("phone", crypto.maskPhone(textOrNull(row.get("phone"))));
        row.put("id_card", crypto.maskIdCard(textOrNull(row.get("id_card"))));
        row.remove("id_card_hash");
    }

    private String plainSensitive(Object value) {
        String text = textOrNull(value);
        return text == null || text.contains("*") ? null : text;
    }

    private String textOrNull(Object value) {
        if (value == null) return null;
        String text = String.valueOf(value).trim();
        return text.isBlank() || "null".equalsIgnoreCase(text) ? null : text;
    }

    private List<String> chunk(String text) {
        List<String> out = new ArrayList<>();
        if (text == null) return out;
        int step = 8;
        for (int i = 0; i < text.length(); i += step) {
            out.add(text.substring(i, Math.min(i + step, text.length())));
        }
        return out;
    }

    private String queueCode(Object id) {
        try {
            return "TRIAGE-" + String.format("%06d", Long.parseLong(String.valueOf(id)));
        } catch (Exception e) {
            return "TRIAGE-UNKNOWN";
        }
    }

    private void audit(AuthPrincipal principal, String action, String target, String detail) {
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        principal == null ? "patient" : principal.username(),
                        "action",
                        action,
                        "target",
                        target,
                        "detail",
                        detail));
    }
}
