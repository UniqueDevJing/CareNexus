package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.NegationAwareMatcher;
import com.hospital.v2.dao.Db;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * CareNexus 2.0 的最小结构化事实层。
 * 原始聊天仍然保留，但分诊流程只应消费这里的事实，而不是重复解析整段聊天。
 */
@Service
public class CareCaseFactService {
    private static final Pattern SYMPTOMS = Pattern.compile("胸闷|胸痛|咳嗽|腹痛|头痛|眩晕|头晕|头昏|发热|呼吸困难|气短|气促|恶心|呕吐|腹泻|肚子疼|胃痛|拉肚子|便血|出血|皮疹|尿频|抽搐|烫伤");
    private static final Pattern RED_FLAG_TERMS = Pattern.compile("发热|呼吸困难|胸痛|意识异常|大出血|突发无力");
    private static final Pattern ONSET = Pattern.compile("(?:从|于|在)?(昨晚|昨夜|昨天晚上|今天早上|今早|今天|昨天|前天|刚刚|刚才)开始");
    private static final Pattern CONCRETE_DURATION = Pattern.compile("((?:\\d+|[一二两三四五六七八九十百千万几数]+)\\s*(?:个\\s*)?(小时|天|周|月|年))");
    private static final Pattern VAGUE_DURATION = Pattern.compile("(持续|反复|多年|长期|很久|最近|一阵子|数月|数周|数天)");
    private static final Pattern SEVERITY = Pattern.compile("(轻微|轻度|中等|明显|严重|剧烈|难受|越来越重|加重)");
    private static final Pattern AGGRAVATING = Pattern.compile("([^，。；;]{0,12}(?:活动后|运动后|进食后|夜间|躺下后|受凉后)(?:[^，。；;]{0,12})?)");

    private final Db db;

    public CareCaseFactService(Db db) {
        this.db = db;
    }

    public void extractFromSession(long sessionId, String text) {
        if (text == null || text.isBlank()) return;
        Map<String, Object> session = db.queryOne(
                "SELECT episode_id, patient_id FROM pre_triage_session WHERE id=:id", Map.of("id", sessionId));
        if (session == null || !(session.get("episode_id") instanceof Number episodeId)
                || !(session.get("patient_id") instanceof Number patientId)) return;
        for (Map.Entry<String, String> fact : extract(text).entrySet()) {
            upsert(episodeId.longValue(), patientId.longValue(), fact.getKey(), fact.getValue(), text);
        }
    }

    public List<Map<String, Object>> list(long episodeId, long patientId) {
        assertOwns(episodeId, patientId);
        return db.query("SELECT id, fact_key, fact_value, normalized_value, source_type, status, confidence, "
                + "source_text, captured_at, confirmed_at, confirmed_by FROM care_case_fact "
                + "WHERE episode_id=:episode AND patient_id=:patient AND status<>'SUPERSEDED' "
                + "ORDER BY id", Map.of("episode", episodeId, "patient", patientId));
    }

    public Map<String, Object> confirm(long episodeId, long patientId, long factId, boolean accepted, String actor) {
        assertOwns(episodeId, patientId);
        Map<String, Object> fact = db.queryOne("SELECT id FROM care_case_fact WHERE id=:id AND episode_id=:episode "
                + "AND patient_id=:patient AND status IN ('EXTRACTED','CONFIRMED','REJECTED')",
                Map.of("id", factId, "episode", episodeId, "patient", patientId));
        if (fact == null) throw new BizException("事实不存在或不属于当前就医事件");
        String status = accepted ? "CONFIRMED" : "REJECTED";
        db.update("UPDATE care_case_fact SET status=:status, confirmed_at=CURRENT_TIMESTAMP, confirmed_by=:actor "
                + "WHERE id=:id AND episode_id=:episode AND patient_id=:patient",
                Map.of("status", status, "actor", actor == null ? "patient" : actor,
                        "id", factId, "episode", episodeId, "patient", patientId));
        db.insert("INSERT INTO operation_audit (operator, action, target, detail) "
                        + "VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", actor == null ? "patient" : actor,
                        "action", accepted ? "CASE_FACT_CONFIRMED" : "CASE_FACT_REJECTED",
                        "target", "care_case_fact:" + factId,
                        "detail", "episode=" + episodeId + ", patient=" + patientId));
        return db.queryOne("SELECT id, fact_key, fact_value, normalized_value, source_type, status, confidence, "
                + "source_text, captured_at, confirmed_at, confirmed_by FROM care_case_fact WHERE id=:id",
                Map.of("id", factId));
    }

    Map<String, String> extract(String text) {
        Map<String, String> facts = new LinkedHashMap<>();
        // 只采集患者肯定陈述的症状：「没有发热」不能写成主诉，否则会被要求确认一条自己否认的事实。
        String symptom = NegationAwareMatcher.firstPositive(text, SYMPTOMS);
        if (symptom != null) facts.put("primary_symptom", symptom);
        Matcher onset = ONSET.matcher(text);
        if (onset.find()) facts.put("onset_time", onset.group(1));
        // 先提取“一个月/3天”等具体时长，避免“持续一个月”被前面的“持续”截断。
        Matcher concreteDuration = CONCRETE_DURATION.matcher(text);
        if (concreteDuration.find()) {
            facts.put("duration", concreteDuration.group(1));
        } else {
            Matcher vagueDuration = VAGUE_DURATION.matcher(text);
            if (vagueDuration.find()) facts.put("duration", vagueDuration.group(1));
        }
        Matcher severity = SEVERITY.matcher(text);
        if (severity.find()) facts.put("severity", severity.group());
        Matcher aggravating = AGGRAVATING.matcher(text);
        if (aggravating.find()) facts.put("aggravating_factor", aggravating.group(1).trim());
        // 肯定陈述优先：只要有一项危急表现没被否定，就不能因为别处出现「没有」而记成无危急表现。
        if (NegationAwareMatcher.firstPositive(text, RED_FLAG_TERMS) != null) {
            facts.put("red_flag_context", "存在需要优先核验的危急伴随表现");
        } else if (RED_FLAG_TERMS.matcher(text).find()) {
            facts.put("red_flag_context", "已表达无明显危急伴随表现");
        }
        return facts;
    }

    private void upsert(long episodeId, long patientId, String key, String value, String sourceText) {
        Map<String, Object> old = db.queryOne("SELECT id, fact_value, status FROM care_case_fact "
                + "WHERE episode_id=:episode AND patient_id=:patient AND fact_key=:key "
                + "AND status IN ('EXTRACTED','CONFIRMED') ORDER BY id DESC LIMIT 1",
                Map.of("episode", episodeId, "patient", patientId, "key", key));
        if (old != null && value.equals(String.valueOf(old.get("fact_value")))) return;
        if (old != null) {
            db.update("UPDATE care_case_fact SET status='SUPERSEDED' WHERE id=:id", Map.of("id", old.get("id")));
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("episode", episodeId);
        params.put("patient", patientId);
        params.put("key", key);
        params.put("value", value);
        params.put("normalized", value);
        params.put("source", sourceText);
        db.insert("INSERT INTO care_case_fact (episode_id, patient_id, fact_key, fact_value, normalized_value, "
                + "source_type, status, confidence, source_text) VALUES (:episode,:patient,:key,:value,:normalized,"
                + "'PATIENT_TEXT','EXTRACTED',0.95,:source)", params);
    }

    private void assertOwns(long episodeId, long patientId) {
        Map<String, Object> row = db.queryOne("SELECT id FROM care_episode WHERE id=:episode AND patient_id=:patient",
                Map.of("episode", episodeId, "patient", patientId));
        if (row == null) throw new BizException("就医事件不存在或无权访问");
    }
}
