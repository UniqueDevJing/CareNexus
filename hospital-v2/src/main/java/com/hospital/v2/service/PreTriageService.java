package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.LlmOutputGuard;
import com.hospital.v2.common.NegationAwareMatcher;
import com.hospital.v2.common.PromptIsolation;
import com.hospital.v2.config.LlmGateway;
import com.hospital.v2.dao.Db;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.message.UserMessage;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * 智能预问诊： 1) 先读取患者纵向档案与历史病历（借鉴 TriageAide 个性化问诊）； 2) 优先通过 LlmGateway 流式生成临床鉴别追问；离线/降级时使用扩展规则兜底； 3)
 * 废除死板 VISIT_GOAL 门槛，达到核心槽位或轮次上限即平滑推进分诊。
 */
@Service
public class PreTriageService {
    private static final int MAX_PRE_TRIAGE_TURNS = 4;
    private static final Pattern DURATION =
            Pattern.compile(
                    "((?:\\d+|[一二两三四五六七八九十百千万几数]+)\\s*(?:个\\s*)?(小时|天|周|月|年)"
                            + "|昨晚|昨夜|昨天晚上|今早|今天早上|前天|今天|昨天|刚刚|刚才|多年|数月|数周|数天)");
    private static final Pattern SAFETY_RESPONSE =
            Pattern.compile(
                    "(?:没有|无|否认|未见|未有|未出现|不伴(?:有)?)[^。；！？!?]{0,40}"
                            + "(?:发热|发烧|呼吸困难|呼吸急促|气促|喘|胸痛|意识异常|意识模糊|出血|抽搐|自伤|自杀)"
                            + "|(?:有|出现|伴有|伴随|同时有|还伴有)[^。；！？!?]{0,12}"
                            + "(?:发热|发烧|呼吸困难|呼吸急促|气促|喘|胸痛|意识异常|意识模糊|出血|抽搐|自伤|自杀)");
    private static final Pattern SHORT_SAFETY_ANSWER =
            Pattern.compile("^(?:没有|无|否认|都没有|没有上述情况|没有这些)[。！!？?]?$");
    private static final Pattern SAFETY_QUESTION =
            Pattern.compile("(?:有没有|是否).{0,30}(?:发热|发烧|呼吸|胸痛|意识|出血|抽搐)");
    private static final Pattern PRIMARY_SYMPTOM =
            Pattern.compile(
                    "(咳嗽|咳痰|胸闷|胸痛|腹痛|腹泻|恶心|呕吐|头痛|头疼|眩晕|头晕|头昏|心悸|心慌|乏力|失眠|睡不着|睡眠|"
                            + "关节|腰痛|皮疹|湿疹|荨麻疹|鼻塞|咽痛|嗓子疼|耳鸣|麻木|疼痛|不适|症状|出血|气促|喘|发热|发烧|"
                            + "肚子疼|胃痛|胃胀|反酸|烧心|拉肚子|拉稀|便血|尿频|尿痛|抽搐|烫伤|眼痛|眼红|视力模糊|痛经)");
    private static final Pattern PRIORITY_SAFETY =
            Pattern.compile(
                    "(自杀|不想活|(?<!不)想死|活不下去|割腕|跳楼|上吊|轻生|自残|伤害自己|孕期出血|怀孕出血|车祸|交通事故|昏迷|中毒|呼吸困难|胸痛|胸口剧痛|心口剧痛|偏瘫|意识丧失|服药过量|药物过量|(?:过量服用|大量服用|吞服大量|吞了大量)安眠药|安眠药(?:服用过量|吃多了|吃了一把)|农药|烫伤|溺水|动物咬伤|幻觉|妄想)");
    private static final String NEXT_STEP_REPLY =
            "我已记录你提供的信息。下一步请点击「生成分诊与号源建议」，系统才会核对就诊方向和当前号源；目前还没有生成分流建议。";

    /** 自伤/自杀风险：保留心理援助热线，同时给出急救指引。 */
    private static final String SELF_HARM_CRISIS_REPLY =
            "你提到的情况需要立刻由专业人员接手，请不要独自承受。"
                    + "请立即拨打 120 急救电话或前往就近急诊；如需心理援助，可拨打全国统一心理援助热线 12356。"
                    + "如果身边有人，请让对方陪着你。";

    /** 躯体急症红旗：只给 120/急诊指令，不混入心理援助话术，避免稀释急救信息。 */
    private static final String SOMATIC_CRISIS_REPLY =
            "你描述的情况属于需要立即处理的急症信号，请立即拨打 120 急救电话或前往就近医院急诊科，不要自行驾车前往。" + "到达后请直接告知医护人员你的主要症状和开始时间。";

    /** 自伤/自杀语义集合：只有命中这些词才输出心理援助热线 12356。 */
    private static final Pattern SELF_HARM_SIGNAL =
            Pattern.compile("(自杀|不想活|(?<!不)想死|活不下去|割腕|跳楼|上吊|轻生|自残|伤害自己)");

    private static final String SELF_HARM_LOCK_SUMMARY =
            "危机接管：预问诊命中自伤/自杀风险信号，已转临床人工接管，请拨打 120 或心理援助热线 12356";
    private static final String SOMATIC_LOCK_SUMMARY = "危机接管：预问诊命中急症红旗信号，已转临床人工接管，请立即拨打 120 或前往急诊";

    /** 命中的危机信号：关键词（脱敏摘要）与是否属于自伤/自杀语义。 */
    private record CrisisSignal(String keyword, boolean selfHarm) {}

    private final Db db;
    private final CareCaseFactService facts;
    private final LlmGateway llm;
    private final CareEpisodeService episodes;

    public PreTriageService(Db db, CareCaseFactService facts) {
        this(db, facts, null, null);
    }

    public PreTriageService(Db db, CareCaseFactService facts, LlmGateway llm) {
        this(db, facts, llm, null);
    }

    // CareEpisodeService 只依赖 Db，注入此处不构成循环依赖。
    @Autowired
    public PreTriageService(
            Db db, CareCaseFactService facts, LlmGateway llm, CareEpisodeService episodes) {
        this.db = db;
        this.facts = facts;
        this.llm = llm;
        this.episodes = episodes;
    }

    public long startSession(Long patientId) {
        return startSession(patientId, null);
    }

    public long startSession(Long patientId, Long episodeId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("patient_id", patientId == null ? 0 : patientId);
        m.put("episode_id", episodeId);
        return db.insert(
                "INSERT INTO pre_triage_session (patient_id, episode_id, status) "
                        + "VALUES (:patient_id,:episode_id,'ACTIVE')",
                m);
    }

    public Map<String, Object> resumableSession(long patientId) {
        return db.queryOne(
                "SELECT s.id AS session_id, s.episode_id, s.status AS session_status, "
                        + "s.locked, e.status AS episode_status "
                        + "FROM pre_triage_session s "
                        + "LEFT JOIN care_episode e ON e.id=s.episode_id "
                        + "WHERE s.patient_id=:patient "
                        + "AND s.locked=0 "
                        + "AND (e.id IS NULL OR e.status NOT IN ('COMPLETED','CANCELLED')) "
                        + "ORDER BY s.update_time DESC, s.id DESC LIMIT 1",
                Map.of("patient", patientId));
    }

    /**
     * 最近一次会话（含已锁定）。
     *
     * <p>resumableSession 只找还能继续聊的会话，但患者刷新页面时最需要的恰恰是 「刚才那次问诊的记录」——那一单已经 locked（分诊已出结论），于是页面在刷新后
     * 拿不到任何 session_id，对话历史、挂号单上下文全都消失，看起来像数据丢了。 所以这里补一条不过滤 locked 的回退查询。
     */
    public Map<String, Object> latestSession(long patientId) {
        return db.queryOne(
                "SELECT s.id AS session_id, s.episode_id, s.status AS session_status, "
                        + "s.locked, e.status AS episode_status "
                        + "FROM pre_triage_session s "
                        + "LEFT JOIN care_episode e ON e.id=s.episode_id "
                        + "WHERE s.patient_id=:patient "
                        + "ORDER BY s.update_time DESC, s.id DESC LIMIT 1",
                Map.of("patient", patientId));
    }

    public boolean isLocked(long sessionId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT locked FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        return row != null && ((Number) row.get("locked")).intValue() == 1;
    }

    public void appendUser(long sessionId, String text) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("session_id", sessionId);
        m.put("content", text);
        int inserted =
                db.update(
                        "INSERT INTO pre_triage_message (session_id, role, content) "
                                + "SELECT :session_id, 'user', :content FROM pre_triage_session "
                                + "WHERE id=:session_id AND locked=0",
                        m);
        if (inserted != 1) throw new BizException("本次预问诊已结束，请开始新的咨询");
        facts.extractFromSession(sessionId, text);
        refreshMemorySummary(sessionId);
    }

    public void appendAssistant(long sessionId, String text) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("session_id", sessionId);
        m.put("role", "assistant");
        m.put("content", text);
        db.insert(
                "INSERT INTO pre_triage_message (session_id, role, content) VALUES (:session_id,:role,:content)",
                m);
        db.update(
                "UPDATE pre_triage_session SET update_time=CURRENT_TIMESTAMP WHERE id=:id",
                Map.of("id", sessionId));
    }

    public boolean streamReply(
            long sessionId,
            String userText,
            java.util.function.Consumer<String> onToken,
            java.util.function.Consumer<String> onComplete,
            java.util.function.Consumer<Throwable> onError) {
        if (isLocked(sessionId)) return false;
        CrisisSignal crisis = firstCrisisSignal(userText, sessionPregnant(sessionId));
        if (crisis != null) {
            String reply = handleCrisisSignal(sessionId, crisis);
            onToken.accept(reply);
            onComplete.accept(reply);
            return true;
        }
        Readiness readiness = assessReadiness(sessionId, userText);
        if (readiness.ready()) {
            appendAssistant(sessionId, NEXT_STEP_REPLY);
            onToken.accept(NEXT_STEP_REPLY);
            onComplete.accept(NEXT_STEP_REPLY);
            return true;
        }
        if (llm != null && llm.isReal()) {
            String systemPrompt = buildClinicalIntakeSystemPrompt(sessionId, readiness);
            List<ChatMessage> conversation = buildConversation(sessionId);
            java.util.concurrent.atomic.AtomicBoolean finished =
                    new java.util.concurrent.atomic.AtomicBoolean(false);
            java.util.concurrent.atomic.AtomicBoolean firstToken =
                    new java.util.concurrent.atomic.AtomicBoolean(false);
            java.util.concurrent.CompletableFuture.delayedExecutor(
                            4, java.util.concurrent.TimeUnit.SECONDS)
                    .execute(
                            () -> {
                                if (!firstToken.get() && finished.compareAndSet(false, true)) {
                                    String fallback = nextQuestion(readiness);
                                    appendAssistant(sessionId, fallback);
                                    onToken.accept(fallback);
                                    onComplete.accept(fallback);
                                }
                            });
            // 后置过滤要求先拿到完整输出再下发：token 只缓冲不直发，
            // 过 LlmOutputGuard 后再分段推送，口径与非流式 generateReply 一致。
            StringBuilder buffered = new StringBuilder();
            boolean started =
                    llm.streamText(
                            systemPrompt,
                            conversation,
                            tok -> {
                                firstToken.set(true);
                                if (!finished.get() && tok != null) buffered.append(tok);
                            },
                            full -> {
                                if (!finished.compareAndSet(false, true)) return;
                                String raw =
                                        full == null || full.isBlank() ? buffered.toString() : full;
                                String safe = LlmOutputGuard.sanitize(raw, nextQuestion(readiness));
                                appendAssistant(sessionId, safe);
                                onToken.accept(safe);
                                onComplete.accept(safe);
                            },
                            err -> {
                                if (!finished.compareAndSet(false, true)) return;
                                String fallback = nextQuestion(readiness);
                                appendAssistant(sessionId, fallback);
                                onToken.accept(fallback);
                                onComplete.accept(fallback);
                            });
            if (started) return true;
            finished.set(true);
        }
        String reply = nextQuestion(readiness);
        appendAssistant(sessionId, reply);
        onToken.accept(reply);
        onComplete.accept(reply);
        return true;
    }

    public String generateReply(long sessionId, String userText) {
        if (isLocked(sessionId)) return "本次预问诊已结束并生成分诊建议，如需继续请咨询医生。";
        CrisisSignal crisis = firstCrisisSignal(userText, sessionPregnant(sessionId));
        if (crisis != null) {
            return handleCrisisSignal(sessionId, crisis);
        }
        Readiness readiness = assessReadiness(sessionId, userText);
        if (readiness.ready()) {
            appendAssistant(sessionId, NEXT_STEP_REPLY);
            return NEXT_STEP_REPLY;
        }
        if (llm != null && llm.isReal()) {
            String llmReply =
                    llm.chatText(
                            buildClinicalIntakeSystemPrompt(sessionId, readiness),
                            buildConversation(sessionId));
            if (llmReply != null && !llmReply.isBlank()) {
                String safe = LlmOutputGuard.sanitize(llmReply, nextQuestion(readiness));
                appendAssistant(sessionId, safe);
                return safe;
            }
        }
        String reply = nextQuestion(readiness);
        appendAssistant(sessionId, reply);
        return reply;
    }

    public Readiness assessReadiness(long sessionId, String supplemental) {
        List<String> statements =
                history(sessionId).stream()
                        .filter(row -> "user".equalsIgnoreCase(String.valueOf(row.get("role"))))
                        .map(row -> String.valueOf(row.getOrDefault("content", "")))
                        .collect(java.util.stream.Collectors.toCollection(ArrayList::new));
        if (supplemental != null
                && !supplemental.isBlank()
                && (statements.isEmpty()
                        || !supplemental.equals(statements.get(statements.size() - 1)))) {
            statements.add(supplemental);
        }
        // 超过最大预问诊轮次后不再阻塞患者，直接携带已采集信息进入分诊（低证据时由服务端交人工复核）。
        if (statements.size() >= MAX_PRE_TRIAGE_TURNS) {
            return new Readiness(true, List.of());
        }
        String all = String.join("，", statements);
        List<String> missing = new ArrayList<>();
        boolean hasFactSymptom = hasFactKey(sessionId, "primary_symptom");
        boolean hasFactSafety =
                hasFactKey(sessionId, "red_flag_context")
                        || hasFactKey(sessionId, "negative_symptom");

        if (!hasFactSymptom && !hasPositivePrimarySymptom(all)) missing.add("主要不适");
        if (!DURATION.matcher(all).find()) missing.add("症状持续时间");
        if (!hasFactSafety && !hasSafetyResponse(sessionId, statements, supplemental, all)) {
            missing.add("是否伴随发热、呼吸困难、胸痛或其他加重表现");
        }
        return new Readiness(missing.isEmpty(), List.copyOf(missing));
    }

    private boolean hasFactKey(long sessionId, String key) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT f.id FROM care_case_fact f JOIN pre_triage_session s ON s.episode_id=f.episode_id "
                                + "WHERE s.id=:session AND f.fact_key=:key AND f.status IN ('EXTRACTED','CONFIRMED') LIMIT 1",
                        Map.of("session", sessionId, "key", key));
        return row != null;
    }

    private String buildClinicalIntakeSystemPrompt(long sessionId, Readiness readiness) {
        StringBuilder sb = new StringBuilder();
        sb.append("你是 CareNexus 智慧医院门诊预问诊助手（资深全科分诊护士风格）。\n")
                .append("职责：温和、简练、口语化地追问关键鉴别信息，帮助患者把不适说清楚；严禁给出诊断结论或开药建议。\n")
                .append(
                        "追问中也不要提及具体疾病名称（蛛网膜下腔出血、脑出血、心梗等），"
                                + "只描述需要患者回答的症状与体征；危急征象由系统规则单独判定与提示，不在追问里自行断言。\n")
                .append("每次回复只问 1~2 个最关键的问题，控制在 80 字以内。\n")
                .append(PromptIsolation.DIRECTIVE);
        Map<String, Object> session =
                db.queryOne(
                        "SELECT s.patient_id, s.episode_id, p.name, p.gender, p.age, p.past_history, p.allergic_history, p.is_pregnant, p.gestational_weeks "
                                + "FROM pre_triage_session s LEFT JOIN patient_profile p ON p.id=s.patient_id WHERE s.id=:id",
                        Map.of("id", sessionId));
        if (session != null && session.get("patient_id") instanceof Number patientId) {
            StringBuilder profile =
                    new StringBuilder("【就诊人档案】性别：")
                            .append(session.getOrDefault("gender", "未知"))
                            .append("，年龄：")
                            .append(session.getOrDefault("age", "未知"))
                            .append("，既往史：")
                            .append(recordedOrNot(session.get("past_history")))
                            .append("，过敏史：")
                            .append(recordedOrNot(session.get("allergic_history")));
            if ("1".equals(String.valueOf(session.get("is_pregnant")))) {
                profile.append("，妊娠期（孕")
                        .append(session.getOrDefault("gestational_weeks", "?"))
                        .append("周）");
            }
            sb.append(PromptIsolation.wrap("patient_profile", profile.toString()));
            Map<String, Object> lastRecord =
                    db.queryOne(
                            "SELECT diagnosis, create_time FROM medical_record WHERE patient_id=:p AND status='SUBMITTED' ORDER BY id DESC LIMIT 1",
                            Map.of("p", patientId.longValue()));
            if (lastRecord != null) {
                sb.append(
                        PromptIsolation.wrap(
                                "last_diagnosis", "【最近一次就诊诊断】" + lastRecord.get("diagnosis")));
            }
        }
        if (session != null && session.get("episode_id") instanceof Number episodeId) {
            String factContext = facts.buildAgentFactContext(episodeId.longValue());
            if (!factContext.isBlank()) {
                sb.append(PromptIsolation.wrap("case_facts", "【当前已结构化事实】\n" + factContext));
            }
        }
        if (!readiness.missing().isEmpty()) {
            sb.append("【尚缺的关键槽位】")
                    .append(String.join("、", readiness.missing()))
                    .append("。请优先围绕尚缺信息追问。\n");
        }
        return sb.toString();
    }

    private List<ChatMessage> buildConversation(long sessionId) {
        List<ChatMessage> messages = new ArrayList<>();
        for (Map<String, Object> row : history(sessionId)) {
            String role = String.valueOf(row.get("role"));
            String content = String.valueOf(row.getOrDefault("content", ""));
            if ("assistant".equalsIgnoreCase(role)) messages.add(AiMessage.from(content));
            else messages.add(UserMessage.from(content));
        }
        return messages;
    }

    /**
     * 预问诊安全门禁：除了硬编码的危机词表，还要与后台可维护的红旗规则表对齐。
     *
     * <p>只认 {@link #PRIORITY_SAFETY} 时，规则表里已收录的"一边脸歪 / 口角歪斜 / 抽搐 / 呕血"
     * 等危急主诉在预问诊阶段不命中安全信号，会被完备性门禁当成"信息尚不完整"挡回，患者拿不到 急诊指引，会话也不会进入危机接管。规则匹配与分诊引擎共用 {@link
     * RedFlagRuleMatcher}， 否定与口语同义词语义完全一致。
     */
    public boolean hasPrioritySafetySignal(String text) {
        return firstCrisisSignal(text, false) != null;
    }

    /**
     * 会话感知的安全门禁：除文本本身外，还结合就诊人档案的妊娠状态。
     *
     * <p>文本只说"出血"、档案里 is_pregnant=1 的孕妇同样属于产科急症；只按文本判断会漏掉 "产后第三天阴道突然大量出血"这类不含"孕"字的主诉（档案标记妊娠、文本说产后）。
     */
    public boolean hasPrioritySafetySignal(long sessionId, String text) {
        return firstCrisisSignal(text, sessionPregnant(sessionId)) != null;
    }

    /** 返回命中的危机/红旗信号（关键词脱敏摘要 + 自伤/躯体分类）；未命中返回 null。 */
    private CrisisSignal firstCrisisSignal(String text, boolean pregnantInProfile) {
        String signal = NegationAwareMatcher.firstPositive(text, PRIORITY_SAFETY);
        if (signal != null) {
            return new CrisisSignal(signal, SELF_HARM_SIGNAL.matcher(signal).find());
        }
        RedFlagRuleMatcher.Match rule = RedFlagRuleMatcher.firstMatch(db, text, pregnantInProfile);
        if (rule == null) return null;
        boolean selfHarm =
                SELF_HARM_SIGNAL.matcher(rule.keyword()).find()
                        || rule.ruleName().contains("自杀")
                        || rule.ruleName().contains("自伤");
        return new CrisisSignal(rule.keyword(), selfHarm);
    }

    private boolean sessionPregnant(long sessionId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT p.is_pregnant FROM pre_triage_session s "
                                + "JOIN patient_profile p ON p.id=s.patient_id WHERE s.id=:id",
                        Map.of("id", sessionId));
        if (row == null || row.get("is_pregnant") == null) return false;
        Object value = row.get("is_pregnant");
        return Boolean.TRUE.equals(value)
                || "1".equals(String.valueOf(value))
                || "true".equalsIgnoreCase(String.valueOf(value));
    }

    /**
     * 危机命中后的完整闭环：先给患者对应类型的危机提示（自伤/自杀含 12356 心理援助热线， 躯体急症只给 120/急诊指令），再建临床接管任务并锁会话。 任务 detail
     * 只带命中的信号词（脱敏），不带患者原文全文； 即使建任务失败也必须锁会话，异常继续上抛不吞错。
     *
     * @return 实际下发给患者的危机提示文案（同时已写入会话历史）
     */
    private String handleCrisisSignal(long sessionId, CrisisSignal signal) {
        String reply = signal.selfHarm() ? SELF_HARM_CRISIS_REPLY : SOMATIC_CRISIS_REPLY;
        appendAssistant(sessionId, reply);
        try {
            if (episodes != null) {
                episodes.onCrisisSignal(
                        sessionId,
                        signal.keyword() == null ? "危机信号" : signal.keyword(),
                        signal.selfHarm());
            }
        } finally {
            lock(sessionId, signal.selfHarm() ? SELF_HARM_LOCK_SUMMARY : SOMATIC_LOCK_SUMMARY);
        }
        return reply;
    }

    private boolean hasPositivePrimarySymptom(String text) {
        return NegationAwareMatcher.firstPositive(text, PRIMARY_SYMPTOM) != null;
    }

    private String nextQuestion(Readiness readiness) {
        if (readiness.missing().contains("主要不适")) return "先告诉我最困扰你的症状，身体哪里不舒服？";
        if (readiness.missing().contains("症状持续时间")) return "这个症状从什么时候开始？持续了多久，是一直有还是反复出现？";
        return "有没有发热、呼吸困难、胸痛、意识异常等伴随情况？没有也请直接告诉我。";
    }

    public record Readiness(boolean ready, List<String> missing) {}

    public void lock(long sessionId, String summary) {
        db.update(
                "UPDATE pre_triage_session SET status='LOCKED', locked=1, summary=:s WHERE id=:id",
                Map.of("s", summary == null ? "" : summary, "id", sessionId));
    }

    private boolean hasSafetyResponse(
            long sessionId, List<String> statements, String supplemental, String all) {
        if (SAFETY_RESPONSE.matcher(all).find()) return true;
        List<Map<String, Object>> rows = history(sessionId);
        boolean askedSafety = false;
        for (Map<String, Object> row : rows) {
            String role = String.valueOf(row.get("role"));
            String content = String.valueOf(row.getOrDefault("content", "")).trim();
            if ("assistant".equalsIgnoreCase(role)) {
                if (SAFETY_QUESTION.matcher(content).find()) {
                    askedSafety = true;
                }
            } else if ("user".equalsIgnoreCase(role) && askedSafety) {
                if (SHORT_SAFETY_ANSWER.matcher(content).matches()
                        || SAFETY_RESPONSE.matcher(content).find()) {
                    return true;
                }
            }
        }
        String latest =
                supplemental == null || supplemental.isBlank()
                        ? (statements.isEmpty() ? "" : statements.get(statements.size() - 1))
                        : supplemental.trim();
        return askedSafety && SHORT_SAFETY_ANSWER.matcher(latest).matches();
    }

    public List<Map<String, Object>> history(long sessionId) {
        return db.query(
                "SELECT role, content, create_time FROM pre_triage_message WHERE session_id=:s ORDER BY id",
                Map.of("s", sessionId));
    }

    public String memorySummary(long sessionId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT memory_summary FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        if (row == null) return "";
        String value =
                row.get("memory_summary") == null ? "" : String.valueOf(row.get("memory_summary"));
        if (value.isBlank()) {
            refreshMemorySummary(sessionId);
            row =
                    db.queryOne(
                            "SELECT memory_summary FROM pre_triage_session WHERE id=:id",
                            Map.of("id", sessionId));
            value =
                    row == null || row.get("memory_summary") == null
                            ? ""
                            : String.valueOf(row.get("memory_summary"));
        }
        return value;
    }

    private void refreshMemorySummary(long sessionId) {
        List<Map<String, Object>> facts =
                db.query(
                        "SELECT f.fact_key, f.fact_value, f.polarity FROM care_case_fact f "
                                + "JOIN pre_triage_session s ON s.episode_id=f.episode_id "
                                + "WHERE s.id=:s AND f.status IN ('EXTRACTED','CONFIRMED') ORDER BY f.id",
                        Map.of("s", sessionId));
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT content FROM pre_triage_message WHERE session_id=:s AND role='user' ORDER BY id",
                        Map.of("s", sessionId));
        if (facts.isEmpty() && rows.isEmpty()) return;
        StringBuilder summary = new StringBuilder("本次就诊已记录：");
        if (!facts.isEmpty()) {
            summary.append("[结构化事实] ");
            for (int i = 0; i < facts.size(); i++) {
                Map<String, Object> f = facts.get(i);
                if (i > 0) summary.append("、");
                if ("NEGATIVE".equalsIgnoreCase(String.valueOf(f.get("polarity"))))
                    summary.append("否认");
                summary.append(f.get("fact_key")).append("=").append(f.get("fact_value"));
            }
            summary.append("；");
        }
        int start = Math.max(0, rows.size() - 4);
        for (int i = start; i < rows.size(); i++) {
            String item = String.valueOf(rows.get(i).getOrDefault("content", "")).trim();
            if (item.isBlank()) continue;
            if (summary.length() > 10) summary.append("；");
            summary.append(item);
        }
        String value = summary.toString();
        if (value.length() > 1000) value = value.substring(value.length() - 1000);
        db.update(
                "UPDATE pre_triage_session SET memory_summary=:memory, update_time=CURRENT_TIMESTAMP WHERE id=:id",
                Map.of("memory", value, "id", sessionId));
    }

    public String triageComplaint(long sessionId, String supplemental) {
        List<String> statements =
                history(sessionId).stream()
                        .filter(row -> "user".equals(String.valueOf(row.get("role"))))
                        .map(row -> String.valueOf(row.get("content")))
                        .collect(
                                java.util.stream.Collectors.toCollection(java.util.ArrayList::new));
        String joined = String.join("，", statements);
        if (supplemental != null
                && !supplemental.isBlank()
                && !supplemental.equals(joined)
                && (statements.isEmpty()
                        || !supplemental.equals(statements.get(statements.size() - 1)))) {
            statements.add(supplemental);
            appendUser(sessionId, supplemental);
        }
        return String.join("，", statements);
    }

    /** 档案字段缺失只代表未记录，拼进 prompt 时不得冒充阴性事实（“无”）。 */
    private static String recordedOrNot(Object value) {
        String text = value == null ? "" : String.valueOf(value).trim();
        return text.isBlank() || "—".equals(text) ? "未记录" : text;
    }
}
