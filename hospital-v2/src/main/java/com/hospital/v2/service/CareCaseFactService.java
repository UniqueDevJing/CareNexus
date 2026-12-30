package com.hospital.v2.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.BizException;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.common.NegationAwareMatcher;
import com.hospital.v2.config.LlmGateway;
import com.hospital.v2.dao.Db;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * CareNexus 结构化临床事实层（支持阳性症状 + 阴性排除项 + 患者确认/驳回反哺）。 真实 LLM 在线时由大模型做语义抽取与口语归一化；离线/Mock
 * 模式自动回退到否定感知规则抽取。
 */
@Service
public class CareCaseFactService {
    private static final Pattern SYMPTOMS =
            Pattern.compile(
                    "胸闷|胸痛|咳嗽|咳痰|腹痛|肚子疼|胃痛|胃胀|反酸|烧心|头痛|头疼|眩晕|头晕|头昏|发热|发烧|"
                            + "呼吸困难|气短|气促|喘息|喘|心悸|心慌|恶心|呕吐|腹泻|拉肚子|拉稀|便血|出血|"
                            + "皮疹|湿疹|荨麻疹|瘙痒|尿频|尿痛|抽搐|烫伤|咽痛|嗓子疼|耳鸣|鼻塞|眼痛|眼红|视力模糊|失眠|睡不着|腰痛|关节痛");
    private static final Pattern RED_FLAG_TERMS =
            Pattern.compile("发热|发烧|呼吸困难|气促|胸痛|意识异常|意识模糊|大出血|便血|呕血|突发无力|偏瘫");
    private static final Pattern NEGATION_SCREEN_TERMS =
            Pattern.compile("(发热|发烧|呼吸困难|气促|胸痛|意识异常|出血|抽搐|呕吐|腹泻)");
    private static final Pattern ONSET =
            Pattern.compile("(?:从|于|在)?(昨晚|昨夜|昨天晚上|今天早上|今早|今天|昨天|前天|刚刚|刚才)开始");
    private static final Pattern CONCRETE_DURATION =
            Pattern.compile("((?:\\d+|[一二两三四五六七八九十百千万几数]+)\\s*(?:个\\s*)?(小时|天|周|月|年))");
    private static final Pattern VAGUE_DURATION =
            Pattern.compile("(持续|反复|多年|长期|很久|最近|一阵子|数月|数周|数天)");
    private static final Pattern SEVERITY = Pattern.compile("(轻微|轻度|中等|明显|严重|剧烈|难受|越来越重|加重)");
    private static final Pattern AGGRAVATING =
            Pattern.compile("([^，。；;]{0,12}(?:活动后|运动后|进食后|夜间|躺下后|受凉后)(?:[^，。；;]{0,12})?)");

    private final Db db;
    private final LlmGateway llm;

    public CareCaseFactService(Db db) {
        this(db, null);
    }

    @Autowired
    public CareCaseFactService(Db db, LlmGateway llm) {
        this.db = db;
        this.llm = llm;
    }

    public void extractFromSession(long sessionId, String text) {
        if (text == null || text.isBlank()) return;
        Map<String, Object> session =
                db.queryOne(
                        "SELECT episode_id, patient_id FROM pre_triage_session WHERE id=:id",
                        Map.of("id", sessionId));
        if (session == null
                || !(session.get("episode_id") instanceof Number episodeId)
                || !(session.get("patient_id") instanceof Number patientId)) return;

        List<ExtractedFact> extracted = new ArrayList<>(extractWithLlmIfAvailable(text));
        if (extracted.isEmpty()) {
            for (Map.Entry<String, String> entry : extract(text).entrySet()) {
                String polarity =
                        "negative_symptom".equals(entry.getKey()) ? "NEGATIVE" : "POSITIVE";
                extracted.add(
                        new ExtractedFact(
                                entry.getKey(),
                                entry.getValue(),
                                entry.getValue(),
                                polarity,
                                0.95));
            }
        }
        for (ExtractedFact fact : extracted) {
            upsert(episodeId.longValue(), patientId.longValue(), fact, text);
        }
    }

    public List<Map<String, Object>> list(long episodeId, long patientId) {
        assertOwns(episodeId, patientId);
        return db.query(
                "SELECT id, fact_key, fact_value, normalized_value, polarity, source_type, status, confidence, "
                        + "source_text, captured_at, confirmed_at, confirmed_by FROM care_case_fact "
                        + "WHERE episode_id=:episode AND patient_id=:patient AND status<>'SUPERSEDED' "
                        + "ORDER BY id",
                Map.of("episode", episodeId, "patient", patientId));
    }

    /** 为分诊 Agent 和预问诊生成结构化事实摘要，显式排除并标注被患者驳回（REJECTED）的条目。 */
    public String buildAgentFactContext(long episodeId) {
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT fact_key, fact_value, normalized_value, polarity, status FROM care_case_fact "
                                + "WHERE episode_id=:episode AND status IN ('EXTRACTED','CONFIRMED','REJECTED') ORDER BY id",
                        Map.of("episode", episodeId));
        if (rows.isEmpty()) return "";
        List<String> positives = new ArrayList<>();
        List<String> negatives = new ArrayList<>();
        List<String> rejected = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            String key = String.valueOf(row.getOrDefault("fact_key", ""));
            String val =
                    String.valueOf(
                            row.getOrDefault(
                                    "normalized_value", row.getOrDefault("fact_value", "")));
            String status = String.valueOf(row.getOrDefault("status", "EXTRACTED"));
            String polarity = String.valueOf(row.getOrDefault("polarity", "POSITIVE"));
            String tag = "CONFIRMED".equals(status) ? "[已确认]" : "";
            if ("REJECTED".equals(status)) {
                rejected.add(key + "=" + val);
            } else if ("NEGATIVE".equals(polarity) || "negative_symptom".equals(key)) {
                negatives.add(val + tag);
            } else {
                positives.add(key + ":" + val + tag);
            }
        }
        StringBuilder sb = new StringBuilder();
        if (!positives.isEmpty())
            sb.append("阳性/已采集事实：").append(String.join("；", positives)).append("\n");
        if (!negatives.isEmpty())
            sb.append("患者明确否认的阴性症状：").append(String.join("；", negatives)).append("\n");
        if (!rejected.isEmpty())
            sb.append("患者明确纠正为不准确（禁止采信）：").append(String.join("；", rejected)).append("\n");
        return sb.toString().trim();
    }

    public Map<String, Object> confirm(
            long episodeId, long patientId, long factId, boolean accepted, String actor) {
        assertOwns(episodeId, patientId);
        Map<String, Object> fact =
                db.queryOne(
                        "SELECT id FROM care_case_fact WHERE id=:id AND episode_id=:episode "
                                + "AND patient_id=:patient AND status IN ('EXTRACTED','CONFIRMED','REJECTED')",
                        Map.of("id", factId, "episode", episodeId, "patient", patientId));
        if (fact == null) throw new BizException("事实不存在或不属于当前就医事件");
        String status = accepted ? "CONFIRMED" : "REJECTED";
        db.update(
                "UPDATE care_case_fact SET status=:status, confirmed_at=CURRENT_TIMESTAMP, confirmed_by=:actor "
                        + "WHERE id=:id AND episode_id=:episode AND patient_id=:patient",
                Map.of(
                        "status",
                        status,
                        "actor",
                        actor == null ? "patient" : actor,
                        "id",
                        factId,
                        "episode",
                        episodeId,
                        "patient",
                        patientId));
        db.insert(
                "INSERT INTO operation_audit (operator, action, target, detail) "
                        + "VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        actor == null ? "patient" : actor,
                        "action",
                        accepted ? "CASE_FACT_CONFIRMED" : "CASE_FACT_REJECTED",
                        "target",
                        "care_case_fact:" + factId,
                        "detail",
                        "episode=" + episodeId + ", patient=" + patientId));
        return db.queryOne(
                "SELECT id, fact_key, fact_value, normalized_value, polarity, source_type, status, confidence, "
                        + "source_text, captured_at, confirmed_at, confirmed_by FROM care_case_fact WHERE id=:id",
                Map.of("id", factId));
    }

    /** 多模态化验单 / 药盒图片分析入口：将识别出的关键指标或药物名称以 IMAGE_OCR 来源写入事实账本， 强制保持 EXTRACTED 待患者确认状态，不直接覆盖临床判断。 */
    /** 资料备注文本摘要整理（当前仅处理用户提交的文本描述与文件名，暂不含图像 OCR 解析）。 */
    public Map<String, Object> analyzeAttachment(
            long episodeId, long patientId, String fileName, String note) {
        assertOwns(episodeId, patientId);
        String cleanNote = note == null ? "" : note.trim();
        String cleanName = fileName == null || fileName.isBlank() ? "就诊资料图片" : fileName.trim();
        String finding =
                cleanNote.isBlank()
                        ? "已登记资料（" + cleanName + "），当前仅支持文本摘要整理（暂不含图像 OCR），待医生接诊时结合原图核对"
                        : "资料文本摘要（" + cleanName + "）：" + cleanNote;
        if (llm != null && llm.isReal() && !cleanNote.isBlank()) {
            String normalized =
                    llm.chatText(
                            "你是医疗检验单与药盒信息整理助手。请把用户描述的检查单/药盒内容浓缩为一句话客观指标摘要（不超过 80 字，不做诊断）。",
                            cleanNote);
            if (normalized != null && !normalized.isBlank()) {
                finding = normalized.trim();
            }
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("episode", episodeId);
        params.put("patient", patientId);
        params.put("key", "attachment_finding");
        params.put("value", finding.length() > 500 ? finding.substring(0, 500) : finding);
        params.put("normalized", finding.length() > 500 ? finding.substring(0, 500) : finding);
        params.put("polarity", "POSITIVE");
        params.put("confidence", 0.85);
        params.put("source", cleanName);
        long id =
                db.insert(
                        "INSERT INTO care_case_fact (episode_id, patient_id, fact_key, fact_value, normalized_value, polarity, "
                                + "source_type, status, confidence, source_text) VALUES (:episode,:patient,:key,:value,:normalized,:polarity,"
                                + "'IMAGE_OCR','EXTRACTED',:confidence,:source)",
                        params);
        return db.queryOne(
                "SELECT id, fact_key, fact_value, normalized_value, polarity, source_type, status, confidence, "
                        + "source_text, captured_at, confirmed_at, confirmed_by FROM care_case_fact WHERE id=:id",
                Map.of("id", id));
    }

    private List<ExtractedFact> extractWithLlmIfAvailable(String text) {
        if (llm == null || !llm.isReal()) return List.of();
        try {
            String system =
                    "你是医疗结构化信息抽取器。请从患者陈述中抽取临床事实，仅输出 JSON 数组（不要输出任何额外文字）。\n"
                            + "每个元素格式：{\"fact_key\":\"primary_symptom|onset_time|duration|severity|aggravating_factor|associated_symptom|negative_symptom|red_flag_context\","
                            + "\"fact_value\":\"原文描述\",\"normalized_value\":\"标准医学术语\",\"polarity\":\"POSITIVE|NEGATIVE\",\"confidence\":0.9}\n"
                            + "规则：1) 患者明确否认的症状（如“没有发烧”“不胸痛”）必须标为 polarity=\"NEGATIVE\"，fact_key=\"negative_symptom\"；"
                            + "2) 口语请归一化（如“嗓子像吞刀片”->“剧烈咽痛”，“拉稀”->“腹泻”）；3) 没有明确信息时返回 []。";
            String raw = llm.chatText(system, text);
            if (raw == null || raw.isBlank()) return List.of();
            int start = raw.indexOf('[');
            int end = raw.lastIndexOf(']');
            if (start < 0 || end <= start) return List.of();
            List<Map<String, Object>> parsed =
                    JsonUtils.fromJson(raw.substring(start, end + 1), new TypeReference<>() {});
            if (parsed == null) return List.of();
            List<ExtractedFact> out = new ArrayList<>();
            for (Map<String, Object> row : parsed) {
                String key = String.valueOf(row.getOrDefault("fact_key", "")).trim();
                String val = String.valueOf(row.getOrDefault("fact_value", "")).trim();
                String norm = String.valueOf(row.getOrDefault("normalized_value", val)).trim();
                String pol =
                        "NEGATIVE".equalsIgnoreCase(String.valueOf(row.get("polarity")))
                                ? "NEGATIVE"
                                : "POSITIVE";
                double conf = row.get("confidence") instanceof Number n ? n.doubleValue() : 0.88;
                if (!key.isBlank() && !val.isBlank()) {
                    out.add(
                            new ExtractedFact(
                                    key,
                                    val,
                                    norm.isBlank() ? val : norm,
                                    pol,
                                    Math.max(0.0, Math.min(1.0, conf))));
                }
            }
            return out;
        } catch (Exception ignored) {
            return List.of();
        }
    }

    Map<String, String> extract(String text) {
        Map<String, String> facts = new LinkedHashMap<>();
        String symptom = NegationAwareMatcher.firstPositive(text, SYMPTOMS);
        if (symptom != null) facts.put("primary_symptom", symptom);
        Matcher onset = ONSET.matcher(text);
        if (onset.find()) facts.put("onset_time", onset.group(1));
        Matcher concreteDuration = CONCRETE_DURATION.matcher(text);
        // Skip explicitly corrected or denied durations; keep the first affirmative duration.
        boolean foundDuration = false;
        while (concreteDuration.find()) {
            String prefix = text.substring(0, concreteDuration.start());
            if (prefix.matches("(?s).*(?:不是|并非)\\s*$")) continue;
            foundDuration = true;
            facts.put("duration", concreteDuration.group(1));
            break;
        }
        if (!foundDuration) {
            Matcher vagueDuration = VAGUE_DURATION.matcher(text);
            if (vagueDuration.find()) facts.put("duration", vagueDuration.group(1));
        }
        Matcher severity = SEVERITY.matcher(text);
        if (severity.find()) facts.put("severity", severity.group());
        Matcher aggravating = AGGRAVATING.matcher(text);
        if (aggravating.find()) facts.put("aggravating_factor", aggravating.group(1).trim());

        List<String> denied = new ArrayList<>();
        Matcher negMatcher = NEGATION_SCREEN_TERMS.matcher(text);
        while (negMatcher.find()) {
            String term = negMatcher.group();
            if (!NegationAwareMatcher.isPositive(text, term) && !denied.contains(term)) {
                denied.add(term);
            }
        }
        if (!denied.isEmpty()) {
            facts.put("negative_symptom", "否认" + String.join("、", denied));
        }
        if (NegationAwareMatcher.firstPositive(text, RED_FLAG_TERMS) != null) {
            facts.put("red_flag_context", "存在需要优先核验的危急伴随表现");
        } else if (RED_FLAG_TERMS.matcher(text).find()) {
            facts.put("red_flag_context", "已表达无明显危急伴随表现");
        }
        return facts;
    }

    private void upsert(long episodeId, long patientId, ExtractedFact fact, String sourceText) {
        Map<String, Object> old =
                db.queryOne(
                        "SELECT id, fact_value, status FROM care_case_fact "
                                + "WHERE episode_id=:episode AND patient_id=:patient AND fact_key=:key AND polarity=:polarity "
                                + "AND status IN ('EXTRACTED','CONFIRMED','REJECTED') ORDER BY id DESC LIMIT 1",
                        Map.of(
                                "episode",
                                episodeId,
                                "patient",
                                patientId,
                                "key",
                                fact.key(),
                                "polarity",
                                fact.polarity()));
        if (old != null && fact.value().equals(String.valueOf(old.get("fact_value")))) return;
        // REJECTED 事实同样要被新一次抽取取代，否则患者纠正过的结论会永远残留并与新事实并存。
        if (old != null) {
            db.update(
                    "UPDATE care_case_fact SET status='SUPERSEDED' WHERE id=:id",
                    Map.of("id", old.get("id")));
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("episode", episodeId);
        params.put("patient", patientId);
        params.put("key", fact.key());
        params.put("value", fact.value());
        params.put("normalized", fact.normalizedValue());
        params.put("polarity", fact.polarity());
        params.put("confidence", fact.confidence());
        params.put(
                "source", sourceText.length() > 1000 ? sourceText.substring(0, 1000) : sourceText);
        db.insert(
                "INSERT INTO care_case_fact (episode_id, patient_id, fact_key, fact_value, normalized_value, polarity, "
                        + "source_type, status, confidence, source_text) VALUES (:episode,:patient,:key,:value,:normalized,:polarity,"
                        + "'PATIENT_TEXT','EXTRACTED',:confidence,:source)",
                params);
    }

    private void assertOwns(long episodeId, long patientId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id FROM care_episode WHERE id=:episode AND patient_id=:patient",
                        Map.of("episode", episodeId, "patient", patientId));
        if (row == null) throw new BizException("就医事件不存在或无权访问");
    }

    private record ExtractedFact(
            String key, String value, String normalizedValue, String polarity, double confidence) {}
}
