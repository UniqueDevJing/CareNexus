package com.hospital.v2.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** 绑定 application.yml 的 hospital.* 配置。 */
@Component
@ConfigurationProperties(prefix = "hospital")
public class HospitalProps {
    private Llm llm = new Llm();
    private Rag rag = new Rag();
    private Schedule schedule = new Schedule();
    private Triage triage = new Triage();

    public Llm getLlm() { return llm; }
    public void setLlm(Llm llm) { this.llm = llm; }
    public Rag getRag() { return rag; }
    public void setRag(Rag rag) { this.rag = rag; }
    public Schedule getSchedule() { return schedule; }
    public void setSchedule(Schedule schedule) { this.schedule = schedule; }
    public Triage getTriage() { return triage; }
    public void setTriage(Triage triage) { this.triage = triage; }

    public static class Triage {
        /**
         * 自动放行/患者自助确认所需的最低校准置信度（证据强度分，非临床概率）。
         * 默认 0.60 为保守工程门槛：工具核验+知识召回齐备时通常高于此值，
         * 证据缺失被封顶 0.45 的建议必然转人工。临床阈值须经标注数据校准后
         * 由环境变量 HOSPITAL_TRIAGE_SELF_CONFIRM_MIN_CONFIDENCE 调整，不得凭经验改代码。
         */
        private double selfConfirmMinConfidence = 0.60;

        public double getSelfConfirmMinConfidence() { return selfConfirmMinConfidence; }
        public void setSelfConfirmMinConfidence(double selfConfirmMinConfidence) {
            this.selfConfirmMinConfidence = selfConfirmMinConfidence;
        }
    }

    public static class Schedule {
        /** 仅演示环境自动补齐未来号源；真实医院可通过环境变量关闭。 */
        private boolean seedDemo = false;

        public boolean isSeedDemo() { return seedDemo; }
        public void setSeedDemo(boolean seedDemo) { this.seedDemo = seedDemo; }
    }

    public static class Llm {
        private String mode = "auto";        // auto | real | mock
        private String baseUrl;
        private String apiKey;
        private String chatModel = "deepseek-v4-flash";
        private String embeddingModel = "text-embedding-v3";
        private int embeddingDim = 1024;
        private int maxAgentSteps = 7;

        public String getMode() { return mode; }
        public void setMode(String mode) { this.mode = mode; }
        public String getBaseUrl() { return baseUrl; }
        public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
        public String getApiKey() { return apiKey; }
        public void setApiKey(String apiKey) { this.apiKey = apiKey; }
        public String getChatModel() { return chatModel; }
        public void setChatModel(String chatModel) { this.chatModel = chatModel; }
        public String getEmbeddingModel() { return embeddingModel; }
        public void setEmbeddingModel(String embeddingModel) { this.embeddingModel = embeddingModel; }
        public int getEmbeddingDim() { return embeddingDim; }
        public void setEmbeddingDim(int embeddingDim) { this.embeddingDim = embeddingDim; }
        public int getMaxAgentSteps() { return maxAgentSteps; }
        public void setMaxAgentSteps(int maxAgentSteps) { this.maxAgentSteps = maxAgentSteps; }
    }

    public static class Rag {
        private int topK = 4;
        private double scoreThreshold = 0.35;

        public int getTopK() { return topK; }
        public void setTopK(int topK) { this.topK = topK; }
        public double getScoreThreshold() { return scoreThreshold; }
        public void setScoreThreshold(double scoreThreshold) { this.scoreThreshold = scoreThreshold; }
    }
}
