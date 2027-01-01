package com.hospital.v2.config;

import com.hospital.v2.common.NegationAwareMatcher;
import com.hospital.v2.common.ProviderUnavailableException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.agent.tool.ToolSpecification;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.message.Content;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.TextContent;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.chat.response.StreamingChatResponseHandler;
import dev.langchain4j.model.openai.OpenAiChatModel;
import dev.langchain4j.model.openai.OpenAiStreamingChatModel;
import dev.langchain4j.model.output.FinishReason;
import dev.langchain4j.model.output.Response;
import dev.langchain4j.model.output.TokenUsage;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 统一 AI 对话出口（LangChain4j 1.15：ChatModel.chat(ChatRequest) → ChatResponse）。 - mode=real 且有
 * key：OpenAI 兼容对话模型（DashScope / 任意兼容端点）。 - 否则：确定性 Mock 模型，按固定剧本驱动 ReAct 工具调用，保证本地零依赖也能跑通全链路。
 */
@Component
public class LlmGateway {
    private final HospitalProps props;
    private final Db db;
    private ChatModel model;
    private OpenAiStreamingChatModel streamingModel;
    private volatile String modelSignature = "";
    private volatile String activeModelName;
    private volatile String activeBaseUrl;
    private final MockChatModel mock = new MockChatModel();

    public LlmGateway(HospitalProps props, Db db) {
        this.props = props;
        this.db = db;
        this.model = mock;
        this.activeModelName = props.getLlm().getChatModel();
        this.activeBaseUrl = props.getLlm().getBaseUrl();
    }

    public boolean isReal() {
        return model instanceof OpenAiChatModel;
    }

    private boolean useReal() {
        String mode = props.getLlm().getMode();
        return "real".equalsIgnoreCase(mode)
                || ("auto".equalsIgnoreCase(mode)
                        && props.getLlm().getApiKey() != null
                        && !props.getLlm().getApiKey().isBlank());
    }

    public Response<AiMessage> generate(List<ChatMessage> messages, List<ToolSpecification> tools) {
        refreshModelFromDatabase();
        long t0 = System.currentTimeMillis();
        ChatRequest req =
                ChatRequest.builder().messages(messages).toolSpecifications(tools).build();
        // 离线模式：直接走确定性 Mock
        if (!isReal()) {
            ChatResponse r = mock.chat(req);
            TokenUsage tu = r.tokenUsage() == null ? new TokenUsage(0, 0) : r.tokenUsage();
            return Response.from(r.aiMessage(), tu, r.finishReason(), Map.of());
        }
        // 真实模式：调用真实模型
        try {
            ChatResponse resp = model.chat(req);
            AiMessage ai = resp.aiMessage();
            TokenUsage tu = resp.tokenUsage() == null ? new TokenUsage(0, 0) : resp.tokenUsage();
            logUsage(
                    "triage",
                    activeModelName,
                    tu.inputTokenCount(),
                    tu.outputTokenCount(),
                    (int) (System.currentTimeMillis() - t0),
                    true,
                    null);
            return Response.from(ai, tu, resp.finishReason(), Map.of());
        } catch (Exception e) {
            logUsage(
                    "triage",
                    activeModelName,
                    0,
                    0,
                    (int) (System.currentTimeMillis() - t0),
                    false,
                    e.getMessage());
            // 临床分诊不能用演示模型伪造结论；调用方必须进入人工接管/重试状态。
            org.slf4j.LoggerFactory.getLogger(LlmGateway.class)
                    .warn("真实 LLM 调用失败，转人工处理：{}", e.getMessage());
            throw new ProviderUnavailableException("模型服务暂不可用，请稍后重试或转人工服务", e);
        }
    }

    /** 无工具的普通对话（预问诊追问用）。真实模式失败则降级返回 null，由调用方走本地脚本。 */
    public String chatText(String system, String user) {
        return chatText(system, List.of(UserMessage.from(user)));
    }

    /** 普通对话的带上下文入口；调用方负责传入已按时间排序的历史消息。 */
    public String chatText(String system, List<ChatMessage> conversation) {
        refreshModelFromDatabase();
        if (!isReal()) return null;
        try {
            List<ChatMessage> messages = withSystem(system, conversation);
            ChatRequest req = ChatRequest.builder().messages(messages).build();
            ChatResponse resp = model.chat(req);
            return resp.aiMessage().text();
        } catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(LlmGateway.class)
                    .warn("真实 LLM 对话失败，降级到本地脚本：{}", e.getMessage());
            return null;
        }
    }

    /** 真实模型按 token 回调；Mock 模式返回 false，由调用方使用确定性脚本。 */
    public boolean streamText(
            String system,
            String user,
            java.util.function.Consumer<String> onToken,
            java.util.function.Consumer<String> onComplete,
            java.util.function.Consumer<Throwable> onError) {
        return streamText(system, List.of(UserMessage.from(user)), onToken, onComplete, onError);
    }

    /** 流式对话的带上下文入口，确保模型看到同一会话的完整消息链。 */
    public boolean streamText(
            String system,
            List<ChatMessage> conversation,
            java.util.function.Consumer<String> onToken,
            java.util.function.Consumer<String> onComplete,
            java.util.function.Consumer<Throwable> onError) {
        refreshModelFromDatabase();
        if (!isReal()) return false;
        long t0 = System.currentTimeMillis();
        StringBuilder full = new StringBuilder();
        OpenAiStreamingChatModel streaming = streamingModel;
        if (streaming == null) return false;
        ChatRequest request =
                ChatRequest.builder().messages(withSystem(system, conversation)).build();
        streaming.chat(
                request,
                new StreamingChatResponseHandler() {
                    @Override
                    public void onPartialResponse(String partial) {
                        if (partial != null) {
                            full.append(partial);
                            onToken.accept(partial);
                        }
                    }

                    @Override
                    public void onCompleteResponse(ChatResponse response) {
                        TokenUsage tu =
                                response.tokenUsage() == null
                                        ? new TokenUsage(0, 0)
                                        : response.tokenUsage();
                        logUsage(
                                "pre_triage",
                                activeModelName,
                                tu.inputTokenCount(),
                                tu.outputTokenCount(),
                                (int) (System.currentTimeMillis() - t0),
                                true,
                                null);
                        onComplete.accept(full.toString());
                    }

                    @Override
                    public void onError(Throwable error) {
                        logUsage(
                                "pre_triage",
                                activeModelName,
                                0,
                                0,
                                (int) (System.currentTimeMillis() - t0),
                                false,
                                error.getMessage());
                        onError.accept(error);
                    }
                });
        return true;
    }

    private List<ChatMessage> withSystem(String system, List<ChatMessage> conversation) {
        List<ChatMessage> messages = new ArrayList<>();
        messages.add(SystemMessage.from(system));
        if (conversation != null) messages.addAll(conversation);
        return messages;
    }

    /** 管理端启用的 CHAT 配置是运行时权威来源；修改后下一次调用即生效。密钥只取环境配置。 */
    public synchronized void refreshModelFromDatabase() {
        if (!useReal()) {
            model = mock;
            streamingModel = null;
            modelSignature = "mock";
            return;
        }
        Map<String, Object> row =
                db.queryOne(
                        "SELECT base_url,model FROM ai_model_config "
                                + "WHERE purpose='CHAT' AND enabled=1 ORDER BY sort,id LIMIT 1",
                        Map.of());
        String baseUrl =
                row == null
                                || row.get("base_url") == null
                                || String.valueOf(row.get("base_url")).isBlank()
                        ? props.getLlm().getBaseUrl()
                        : String.valueOf(row.get("base_url"));
        String modelName =
                row == null
                                || row.get("model") == null
                                || String.valueOf(row.get("model")).isBlank()
                        ? props.getLlm().getChatModel()
                        : String.valueOf(row.get("model"));
        String signature = baseUrl + "|" + modelName;
        if (signature.equals(modelSignature)
                && model instanceof OpenAiChatModel
                && streamingModel != null) return;
        model =
                OpenAiChatModel.builder()
                        .baseUrl(baseUrl)
                        .apiKey(props.getLlm().getApiKey())
                        .modelName(modelName)
                        .temperature(0.3)
                        .timeout(Duration.ofSeconds(25))
                        .build();
        streamingModel =
                OpenAiStreamingChatModel.builder()
                        .baseUrl(baseUrl)
                        .apiKey(props.getLlm().getApiKey())
                        .modelName(modelName)
                        .temperature(0.3)
                        .timeout(Duration.ofSeconds(45))
                        .build();
        activeModelName = modelName;
        activeBaseUrl = baseUrl;
        modelSignature = signature;
    }

    public String activePromptTemplate(String fallback) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT prompt_template FROM ai_model_config "
                                + "WHERE purpose='CHAT' AND enabled=1 AND prompt_template IS NOT NULL ORDER BY sort,id LIMIT 1",
                        Map.of());
        if (row == null
                || row.get("prompt_template") == null
                || String.valueOf(row.get("prompt_template")).isBlank()) return fallback;
        return String.valueOf(row.get("prompt_template"));
    }

    private void logUsage(
            String useCase, String model, int pt, int ct, int ms, boolean ok, String err) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("use_case", useCase);
        m.put("model", model);
        m.put("prompt_tokens", pt);
        m.put("completion_tokens", ct);
        m.put("total_tokens", pt + ct);
        m.put("cost_ms", ms);
        m.put("success", ok ? 1 : 0);
        // 截断到 200 字符，避免上游错误 JSON 超列宽导致日志写入本身失败
        m.put("error_msg", err == null ? "" : (err.length() > 200 ? err.substring(0, 200) : err));
        db.insert(
                "INSERT INTO ai_usage_log (use_case, model, prompt_tokens, completion_tokens, total_tokens, cost_ms, success, error_msg) "
                        + "VALUES (:use_case,:model,:prompt_tokens,:completion_tokens,:total_tokens,:cost_ms,:success,:error_msg)",
                m);
    }

    // ===================== 离线 Mock 模型 =====================
    private static final Map<String, long[]> SYMPTOM_TO = new java.util.LinkedHashMap<>();

    static {
        // 儿科（7 -> 郑甜 9）优先识别儿童年龄/称谓词
        for (String k : List.of("小儿", "儿童", "孩子", "宝宝", "小朋友", "小孩", "男孩", "女孩")) {
            SYMPTOM_TO.put(k, new long[] {7, 9});
        }
        // 呼吸内科（1 -> 李建国 1 / 王慧 2）
        for (String k : List.of("咳嗽", "咳痰", "干咳", "慢支", "支气管炎", "哮喘", "喘息", "气促", "慢阻肺", "肺功能")) {
            SYMPTOM_TO.put(k, new long[] {1, 2});
        }
        SYMPTOM_TO.put("发热", new long[] {1, 1});
        // 心血管内科（2 -> 陈志远 3 / 赵敏 4）
        for (String k : List.of("胸闷", "胸痛", "心悸", "心慌", "偷停", "冠心病", "血压")) {
            SYMPTOM_TO.put(k, new long[] {2, 3});
        }
        SYMPTOM_TO.put("高血压", new long[] {2, 4});
        // 消化内科（3 -> 刘洋 5）
        for (String k : List.of("腹痛", "肚子疼", "拉肚子", "腹泻", "反酸", "烧心", "胃炎", "胃胀", "大便干结", "上腹")) {
            SYMPTOM_TO.put(k, new long[] {3, 5});
        }
        // 神经内科（4 -> 孙磊 6）
        for (String k : List.of("头痛", "偏头痛", "眩晕", "头晕", "麻木", "发麻")) {
            SYMPTOM_TO.put(k, new long[] {4, 6});
        }
        // 骨科（6 -> 吴军 8）
        for (String k : List.of("骨折", "关节", "扭伤", "腰痛", "腰背痛", "腰膝酸痛", "肩周炎", "膝盖", "右肩")) {
            SYMPTOM_TO.put(k, new long[] {6, 8});
        }
        // 内分泌科（8 -> 钱进 10 / 许安然 11）
        for (String k : List.of("糖尿病", "血糖", "多饮多尿", "多饮", "口渴", "体重下降", "胰岛素")) {
            SYMPTOM_TO.put(k, new long[] {8, 10});
        }
        for (String k : List.of("甲状腺", "甲功")) {
            SYMPTOM_TO.put(k, new long[] {8, 11});
        }
        // 普外科（9 -> 冯国栋 12 / 何秀兰 13）
        for (String k : List.of("胆囊结石", "胆结石", "腹股沟", "鼓包", "疝气")) {
            SYMPTOM_TO.put(k, new long[] {9, 12});
        }
        for (String k : List.of("右下腹", "阑尾炎", "肿物")) {
            SYMPTOM_TO.put(k, new long[] {9, 13});
        }
        // 耳鼻喉科（10 -> 褚天明 14）
        for (String k : List.of("耳鸣", "听力", "打喷嚏", "鼻涕", "鼻子", "鼻炎", "咽喉", "咽痛", "喉咙")) {
            SYMPTOM_TO.put(k, new long[] {10, 14});
        }
        // 普外科肛肠（9 -> 冯国栋 12 / 何秀兰 13）
        for (String k : List.of("痔疮", "肛裂", "肛周")) {
            SYMPTOM_TO.put(k, new long[] {9, 13});
        }
        // 妇产科（11 -> 林婉仪 17）
        for (String k : List.of("产检", "月经", "经期", "经量", "绝经", "白带", "外阴瘙痒", "妇科")) {
            SYMPTOM_TO.put(k, new long[] {11, 17});
        }
        // 皮肤科（12 -> 陆明远 18）
        for (String k : List.of("红疹", "皮疹", "皮炎", "风团", "湿疹", "荨麻疹", "脱皮", "脱屑")) {
            SYMPTOM_TO.put(k, new long[] {12, 18});
        }
        // 眼科（13 -> 顾清 19）
        for (String k : List.of("眼发红", "眼睛", "眼皮", "流泪", "结膜炎", "视力模糊", "眼痛")) {
            SYMPTOM_TO.put(k, new long[] {13, 19});
        }
    }

    private class MockChatModel implements ChatModel {
        private final java.util.regex.Pattern KW =
                java.util.regex.Pattern.compile(
                        "(小儿|儿童|孩子|宝宝|小朋友|小孩|男孩|女孩"
                                + "|产检|月经|经期|经量|白带|外阴瘙痒|妇科"
                                + "|胆囊结石|胆结石|腹股沟|鼓包|疝气|右下腹|阑尾炎|肿物|痔疮|肛裂|肛周"
                                + "|糖尿病|血糖|多饮多尿|多饮|口渴|体重下降|胰岛素|甲状腺|甲功"
                                + "|耳鸣|听力|打喷嚏|鼻涕|鼻子|鼻炎|咽喉|咽痛|喉咙"
                                + "|红疹|皮疹|皮炎|风团|湿疹|荨麻疹|脱皮|脱屑"
                                + "|眼发红|眼睛|眼皮|流泪|结膜炎|视力模糊|眼痛"
                                + "|骨折|关节|扭伤|腰痛|腰背痛|腰膝酸痛|肩周炎|膝盖|右肩"
                                + "|咳嗽|咳痰|干咳|慢支|支气管炎|哮喘|喘息|气促|慢阻肺|肺功能|发热"
                                + "|胸闷|胸痛|心悸|心慌|偷停|冠心病|高血压|血压"
                                + "|腹痛|肚子疼|拉肚子|腹泻|反酸|烧心|胃炎|胃胀|大便干结|上腹"
                                + "|头痛|偏头痛|眩晕|头晕|麻木|发麻)");

        @Override
        public ChatResponse chat(ChatRequest request) {
            List<ChatMessage> messages = request.messages();
            int toolTurns = 0;
            String complaint = "";
            for (ChatMessage m : messages) {
                if (m instanceof ToolExecutionResultMessage) toolTurns++;
                if (m instanceof UserMessage um && complaint.isEmpty()) {
                    for (Content c : um.contents()) {
                        if (c instanceof TextContent tc) {
                            complaint = tc.text();
                            break;
                        }
                    }
                }
            }
            String kw = extractKeyword(complaint);
            if (kw == null) {
                // 主诉里没有任何被患者肯定陈述的症状：不能凭空补一个科室，必须交回人工分诊。
                return ChatResponse.builder()
                        .aiMessage(
                                AiMessage.from(
                                        "{\"department_id\":0,\"doctor_id\":0,\"confidence\":0.0,"
                                                + "\"needs_confirmation\":true,"
                                                + "\"reason\":\"未能从主诉中识别出患者肯定陈述的症状，需要人工分诊。\"}"))
                        .tokenUsage(new TokenUsage(0, 0))
                        .finishReason(FinishReason.STOP)
                        .build();
            }
            long[] pair = SYMPTOM_TO.getOrDefault(kw, new long[] {1, 1});
            long dept = pair[0], doc = pair[1];

            AiMessage out;
            switch (toolTurns) {
                case 0 -> out = toolCall("symptom_tag_search", "{\"keyword\":\"" + kw + "\"}");
                case 1 -> out = toolCall("department_query", "{\"keyword\":\"" + kw + "\"}");
                case 2 -> out = toolCall("doctor_query", "{\"department_id\":" + dept + "}");
                case 3 ->
                        out =
                                toolCall(
                                        "knowledge_retrieve",
                                        "{\"query\":\"" + kw + "相关分诊依据\",\"top_k\":3}");
                case 4 ->
                        out =
                                toolCall(
                                        "schedule_query",
                                        "{\"doctor_id\":"
                                                + doc
                                                + ",\"work_date\":\""
                                                + java.time.LocalDate.now(
                                                                ScheduleAvailabilityPolicy
                                                                        .HOSPITAL_ZONE)
                                                        .plusDays(1)
                                                + "\",\"period\":\"AM\"}");
                default ->
                        out =
                                AiMessage.from(
                                        "{\"department_id\":"
                                                + dept
                                                + ",\"doctor_id\":"
                                                + doc
                                                + ",\"confidence\":0.92,\"reason\":\"根据已核验的工具结果，推荐症状["
                                                + kw
                                                + "]对应的科室与医生。\"}");
            }
            return ChatResponse.builder()
                    .aiMessage(out)
                    .tokenUsage(new TokenUsage(0, 0))
                    .finishReason(FinishReason.STOP)
                    .build();
        }

        private final java.util.regex.Pattern PRIORITY_KW =
                java.util.regex.Pattern.compile("(胆囊结石|胆结石|右下腹|阑尾炎|腹股沟|鼓包|疝气|肿物)");

        private String extractKeyword(String text) {
            // 患者否认的症状（「没有胸痛」）不能当成主诉，否则会把分诊带向错误科室。
            String specific = NegationAwareMatcher.firstPositive(text, PRIORITY_KW);
            if (specific != null) return specific;
            return NegationAwareMatcher.firstPositive(text, KW);
        }

        private AiMessage toolCall(String name, String args) {
            ToolExecutionRequest req =
                    ToolExecutionRequest.builder().name(name).arguments(args).build();
            return AiMessage.from(req);
        }
    }
}
