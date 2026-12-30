package com.hospital.v2.config;

import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 统一 Embedding 出口（支持运行时从 ai_model_config 动态刷新配置）。 - 配置 LLM_API_KEY 且 mode=real：调用 OpenAI 兼容向量模型（如
 * text-embedding-v3）。 - 否则：本地哈希词向量降级（维度一致，仅用于本地零依赖验证余弦检索）。
 */
@Component
public class EmbeddingGateway {
    private final HospitalProps props;
    private final Db db;
    private volatile EmbeddingModel remote;
    private volatile String modelSignature = "";
    private volatile String activeModelName;

    public EmbeddingGateway(HospitalProps props, Db db) {
        this.props = props;
        this.db = db;
        this.activeModelName = props.getLlm().getEmbeddingModel();
        refreshModelFromDatabase();
    }

    private boolean shouldUseReal() {
        String mode = props.getLlm().getMode();
        return "real".equalsIgnoreCase(mode)
                || ("auto".equalsIgnoreCase(mode)
                        && props.getLlm().getApiKey() != null
                        && !props.getLlm().getApiKey().isBlank());
    }

    public synchronized void refreshModelFromDatabase() {
        if (!shouldUseReal()) {
            remote = null;
            modelSignature = "local";
            activeModelName = "local-hash-" + props.getLlm().getEmbeddingDim();
            return;
        }
        Map<String, Object> row = null;
        try {
            row =
                    db.queryOne(
                            "SELECT base_url, model FROM ai_model_config "
                                    + "WHERE purpose='EMBEDDING' AND enabled=1 ORDER BY sort, id LIMIT 1",
                            Map.of());
        } catch (RuntimeException ignored) {
            // 启动极早期若表尚未就绪则回退到默认配置
        }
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
                        ? props.getLlm().getEmbeddingModel()
                        : String.valueOf(row.get("model"));
        String sig = baseUrl + "|" + modelName;
        if (sig.equals(modelSignature) && remote != null) return;
        remote =
                OpenAiEmbeddingModel.builder()
                        .baseUrl(baseUrl)
                        .apiKey(props.getLlm().getApiKey())
                        .modelName(modelName)
                        .timeout(Duration.ofSeconds(10))
                        .build();
        activeModelName = modelName;
        modelSignature = sig;
    }

    private boolean useReal() {
        return shouldUseReal() && remote != null;
    }

    /** 当前实际生效的向量模型名（用于写入 knowledge_segment 做空间版本校验）。 */
    public String activeModelName() {
        refreshModelFromDatabase();
        return activeModelName != null && !activeModelName.isBlank()
                ? activeModelName
                : "local-hash-" + props.getLlm().getEmbeddingDim();
    }

    /** 当前配置的向量维度。 */
    public int activeDim() {
        return props.getLlm().getEmbeddingDim();
    }

    public float[] embed(String text) {
        float[] result = embedOrNull(text);
        return result != null ? result : localEmbed(text);
    }

    /** real 模式下远程调用失败返回 null（避免混入本地哈希向量空间污染余弦检索）。 */
    public float[] embedOrNull(String text) {
        refreshModelFromDatabase();
        long t0 = System.currentTimeMillis();
        try {
            if (useReal()) {
                var resp = remote.embed(text);
                float[] v = resp.content().vector();
                dev.langchain4j.model.output.TokenUsage tu = resp.tokenUsage();
                int tokens = tu == null || tu.totalTokenCount() == null ? 0 : tu.totalTokenCount();
                logUsage(
                        "embedding",
                        activeModelName,
                        tokens,
                        0,
                        (int) (System.currentTimeMillis() - t0),
                        true,
                        null);
                return v;
            }
            float[] v = localEmbed(text);
            logUsage(
                    "embedding",
                    "local-hash-" + props.getLlm().getEmbeddingDim(),
                    0,
                    0,
                    (int) (System.currentTimeMillis() - t0),
                    true,
                    null);
            return v;
        } catch (Exception e) {
            logUsage(
                    "embedding",
                    activeModelName,
                    0,
                    0,
                    (int) (System.currentTimeMillis() - t0),
                    false,
                    e.getMessage());
            return shouldUseReal() ? null : localEmbed(text);
        }
    }

    private float[] localEmbed(String text) {
        int dim = props.getLlm().getEmbeddingDim();
        float[] v = new float[dim];
        if (text == null) return v;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (!Character.isLetterOrDigit(c)) continue;
            int h = hash(String.valueOf(c), 0) % dim;
            if (h < 0) h += dim;
            v[h] += 1f;
        }
        double norm = 0;
        for (float x : v) norm += x * x;
        norm = Math.sqrt(norm) + 1e-9;
        for (int i = 0; i < dim; i++) v[i] = (float) (v[i] / norm);
        return v;
    }

    private int hash(String s, int i) {
        long h = s.hashCode() * 31L + i * 2654435761L;
        return h > Integer.MAX_VALUE ? (int) (h % Integer.MAX_VALUE) : (int) h;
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
        m.put("error_msg", err == null ? "" : (err.length() > 200 ? err.substring(0, 200) : err));
        db.insert(
                "INSERT INTO ai_usage_log (use_case, model, prompt_tokens, completion_tokens, total_tokens, cost_ms, success, error_msg) "
                        + "VALUES (:use_case,:model,:prompt_tokens,:completion_tokens,:total_tokens,:cost_ms,:success,:error_msg)",
                m);
    }

    public static double cosine(float[] a, float[] b) {
        double dot = 0, na = 0, nb = 0;
        int n = Math.min(a.length, b.length);
        for (int i = 0; i < n; i++) {
            dot += a[i] * b[i];
            na += a[i] * a[i];
            nb += b[i] * b[i];
        }
        if (na == 0 || nb == 0) return 0;
        return dot / (Math.sqrt(na) * Math.sqrt(nb));
    }

    public static String toJson(float[] v) {
        return JsonUtils.toJson(v);
    }

    @SuppressWarnings("unchecked")
    public static float[] fromJson(String s) {
        if (s == null || s.isBlank()) return new float[0];
        java.util.List<Number> list = JsonUtils.fromJson(s, java.util.List.class);
        if (list == null) return new float[0];
        float[] v = new float[list.size()];
        for (int i = 0; i < list.size(); i++) v[i] = list.get(i).floatValue();
        return v;
    }
}
