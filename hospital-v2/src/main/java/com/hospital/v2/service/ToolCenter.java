package com.hospital.v2.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.ColloquialSymptomNormalizer;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.common.ProviderUnavailableException;
import com.hospital.v2.config.HospitalProps;
import com.hospital.v2.dao.Db;
import dev.langchain4j.agent.tool.ToolSpecification;
import dev.langchain4j.model.chat.request.json.JsonObjectSchema;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/** 受控工具中心。 工具的参数契约由代码固定，数据库只保留管理员启停开关；这样不会因为一条 配置记录缺少参数定义而让 Agent 失去可调用工具，执行日志仍统一写入审计表。 */
@Service
public class ToolCenter {
    private final Db db;
    private final KnowledgeService knowledge;
    private final HospitalProps props;

    public ToolCenter(Db db, KnowledgeService knowledge, HospitalProps props) {
        this.db = db;
        this.knowledge = knowledge;
        this.props = props;
    }

    /** 构建稳定的工具契约，再应用管理员的启停开关。 */
    public List<ToolSpecification> buildSpecs() {
        Map<String, ToolSpecification> registry = new LinkedHashMap<>();
        registry.put(
                "symptom_tag_search",
                ToolSpecification.builder()
                        .name("symptom_tag_search")
                        .description("根据症状关键词搜索症状标签和推荐科室")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addStringProperty("keyword", "症状关键词")
                                        .build())
                        .build());
        registry.put(
                "department_query",
                ToolSpecification.builder()
                        .name("department_query")
                        .description("按关键词查询医院科室信息")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addStringProperty("keyword", "科室名称或症状关键词")
                                        .build())
                        .build());
        registry.put(
                "doctor_query",
                ToolSpecification.builder()
                        .name("doctor_query")
                        .description("查询指定科室的医生列表及其擅长方向")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addIntegerProperty("department_id", "科室ID")
                                        .addStringProperty("title", "医生职称筛选，可选")
                                        .build())
                        .build());
        registry.put(
                "schedule_query",
                ToolSpecification.builder()
                        .name("schedule_query")
                        .description("查询指定医生在指定日期的可用号源")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addIntegerProperty("doctor_id", "医生ID")
                                        .addStringProperty("work_date", "日期 yyyy-MM-dd")
                                        .addStringProperty("period", "AM/PM，可选")
                                        .build())
                        .build());
        registry.put(
                "knowledge_retrieve",
                ToolSpecification.builder()
                        .name("knowledge_retrieve")
                        .description("检索与分诊相关的循证知识片段")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addStringProperty("query", "检索问题")
                                        .addIntegerProperty("top_k", "返回数量，可选")
                                        .build())
                        .build());
        registry.put(
                "patient_profile_query",
                ToolSpecification.builder()
                        .name("patient_profile_query")
                        .description("读取患者年龄、既往史和过敏史，用于安全分流")
                        .parameters(
                                JsonObjectSchema.builder()
                                        .addIntegerProperty("patient_id", "患者ID")
                                        .build())
                        .build());

        try {
            List<Map<String, Object>> enabledRows =
                    db.query(
                            "SELECT tool_code FROM mcp_tool WHERE enabled=1 ORDER BY sort",
                            Map.of());
            Set<String> enabled = new LinkedHashSet<>();
            for (Map<String, Object> row : enabledRows)
                enabled.add(String.valueOf(row.get("tool_code")));
            return registry.entrySet().stream()
                    .filter(entry -> enabled.contains(entry.getKey()))
                    .map(Map.Entry::getValue)
                    .toList();
        } catch (RuntimeException failure) {
            // 工具注册表不可读时必须 fail-closed，不能把全部工具重新暴露给 Agent。
            throw new ProviderUnavailableException("工具注册表不可用，已拒绝启动 Agent 工具调用", failure);
        }
    }

    /** 执行工具：解析入参 → 分发 → 记日志 → 返回结果文本。 */
    public String execute(
            String toolCode, String argsJson, Long runId, Long stepId, String source) {
        return execute(toolCode, argsJson, runId, stepId, source, null);
    }

    /** 带当前患者上下文的执行入口；模型传入的 patient_id 只能作为提示，不能决定读取对象。 */
    public String execute(
            String toolCode,
            String argsJson,
            Long runId,
            Long stepId,
            String source,
            Long sessionPatientId) {
        long t0 = System.currentTimeMillis();
        Map<String, Object> args =
                JsonUtils.fromJson(argsJson == null ? "{}" : argsJson, new TypeReference<>() {});
        if (args == null) {
            String error = "{\"error\":\"工具参数不是有效 JSON，已拒绝执行\"}";
            writeLog(
                    toolCode,
                    argsJson,
                    error,
                    "FAILED",
                    (int) (System.currentTimeMillis() - t0),
                    runId,
                    stepId,
                    source);
            return error;
        }
        try {
            // 管理端关闭工具后，直接执行入口也必须复核开关；不能只约束发给模型的 schema。
            Map<String, Object> enabledRow =
                    db.queryOne(
                            "SELECT enabled FROM mcp_tool WHERE tool_code=:code",
                            Map.of("code", toolCode));
            if (enabledRow == null || !Boolean.TRUE.equals(asEnabled(enabledRow.get("enabled")))) {
                throw new IllegalStateException("工具未启用: " + toolCode);
            }
            if ("patient_profile_query".equals(toolCode) && sessionPatientId != null) {
                args.put("patient_id", sessionPatientId);
            }
            validateArgs(toolCode, args);
            String result =
                    switch (toolCode) {
                        case "department_query" -> departmentQuery(str(args, "keyword"));
                        case "doctor_query" ->
                                doctorQuery(num(args, "department_id"), str(args, "title"));
                        case "schedule_query" ->
                                scheduleQuery(
                                        num(args, "doctor_id"),
                                        str(args, "work_date"),
                                        str(args, "period"));
                        case "symptom_tag_search" -> symptomSearch(str(args, "keyword"));
                        case "knowledge_retrieve" ->
                                knowledgeRetrieve(str(args, "query"), num(args, "top_k"));
                        case "patient_profile_query" ->
                                patientProfileQuery(num(args, "patient_id"));
                        default -> throw new IllegalArgumentException("未知工具: " + toolCode);
                    };
            writeLog(
                    toolCode,
                    argsJson,
                    result,
                    "SUCCESS",
                    (int) (System.currentTimeMillis() - t0),
                    runId,
                    stepId,
                    source);
            return result;
        } catch (Exception e) {
            String message =
                    e.getMessage() == null || e.getMessage().isBlank() ? "工具执行失败" : e.getMessage();
            String err = JsonUtils.toJson(Map.of("error", message));
            writeLog(
                    toolCode,
                    argsJson,
                    err,
                    "FAILED",
                    (int) (System.currentTimeMillis() - t0),
                    runId,
                    stepId,
                    source);
            return err;
        }
    }

    private String departmentQuery(String kw) {
        for (String term : expandSynonyms(kw)) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("kw", likePattern(term));
            List<Map<String, Object>> rows =
                    db.query(
                            "SELECT id, name, code, description, location_guide FROM department WHERE (name LIKE :kw ESCAPE '!' OR code LIKE :kw ESCAPE '!')",
                            p);
            if (!rows.isEmpty()) {
                return JsonUtils.toJson(
                        Map.of(
                                "count",
                                rows.size(),
                                "matched_by",
                                "department_name",
                                "departments",
                                rows));
            }
            List<Map<String, Object>> mapped =
                    db.query(
                            "SELECT d.id, d.name, d.code, d.description, d.location_guide, m.symptom_keyword, m.weight "
                                    + "FROM symptom_department_map m JOIN department d ON d.id=m.department_id "
                                    + "WHERE m.symptom_keyword LIKE :kw ESCAPE '!' ORDER BY m.weight DESC",
                            p);
            if (!mapped.isEmpty()) {
                return JsonUtils.toJson(
                        Map.of(
                                "count",
                                mapped.size(),
                                "matched_by",
                                "symptom_map",
                                "departments",
                                mapped));
            }
        }
        return JsonUtils.toJson(
                Map.of(
                        "count",
                        0,
                        "matched_by",
                        "none",
                        "departments",
                        List.of(),
                        "hint",
                        "未匹配到科室，请换关键词或先调 symptom_tag_search"));
    }

    /** 二级亚专科/俗称别名 → 院内标准科室名（避免大模型或患者说出“肛肠科/胃肠外科”等子科室时查空或输出 -1）。 */
    private static final Map<String, String> SECONDARY_DEPT_ALIASES =
            Map.ofEntries(
                    Map.entry("肛肠科", "普外科"),
                    Map.entry("肛肠外科", "普外科"),
                    Map.entry("结直肠外科", "普外科"),
                    Map.entry("胃肠外科", "普外科"),
                    Map.entry("肝胆外科", "普外科"),
                    Map.entry("肝胆胰外科", "普外科"),
                    Map.entry("甲状腺外科", "普外科"),
                    Map.entry("甲乳外科", "普外科"),
                    Map.entry("乳腺外科", "普外科"),
                    Map.entry("血管外科", "普外科"),
                    Map.entry("外科", "普外科"),
                    Map.entry("心脏科", "心血管内科"),
                    Map.entry("心内科", "心血管内科"),
                    Map.entry("五官科", "耳鼻喉科"),
                    Map.entry("耳鼻咽喉科", "耳鼻喉科"),
                    Map.entry("妇科", "妇产科"),
                    Map.entry("产科", "妇产科"),
                    Map.entry("小儿科", "儿科"),
                    Map.entry("儿保科", "儿科"),
                    Map.entry("儿童内科", "儿科"),
                    Map.entry("脊柱外科", "骨科"),
                    Map.entry("关节外科", "骨科"),
                    Map.entry("创伤骨科", "骨科"),
                    Map.entry("运动医学", "骨科"),
                    Map.entry("内分泌代谢", "内分泌科"),
                    Map.entry("糖尿病科", "内分泌科"));

    private List<String> expandSynonyms(String kw) {
        List<String> terms = new ArrayList<>();
        if (kw != null && !kw.isBlank()) {
            String trimmed = kw.trim();
            terms.add(trimmed);
            for (Map.Entry<String, String> alias : SECONDARY_DEPT_ALIASES.entrySet()) {
                if (trimmed.contains(alias.getKey()) && !terms.contains(alias.getValue())) {
                    terms.add(alias.getValue());
                }
            }
            for (Map.Entry<String, List<String>> entry :
                    ColloquialSymptomNormalizer.dictionary().entrySet()) {
                if (trimmed.contains(entry.getKey())) {
                    for (String syn : entry.getValue()) {
                        if (!terms.contains(syn)) terms.add(syn);
                    }
                }
            }
        }
        return terms;
    }

    private String doctorQuery(Long deptId, String title) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("dept", deptId);
        p.put("title", title);
        String sql =
                "SELECT d.id, d.name, d.department_id, d.title, d.specialty, d.good_at FROM doctor d WHERE 1=1";
        if (deptId != null) sql += " AND d.department_id=:dept";
        if (title != null && !title.isBlank()) sql += " AND d.title=:title";
        // 已开通登录账号的医生排在前面：没有账号的医生无法在医生工作台看到挂到其名下的患者，
        // 模型若优先选到他们，「患者挂号 → 医生端接诊」这条链路会直接断掉。
        sql += " ORDER BY CASE WHEN d.user_id IS NULL THEN 1 ELSE 0 END, d.id LIMIT 50";
        List<Map<String, Object>> rows = db.query(sql, p);
        return JsonUtils.toJson(Map.of("count", rows.size(), "doctors", rows));
    }

    private String scheduleQuery(Long doctorId, String date, String period) {
        // period 归一化：模型常给 morning/afternoon/上午/下午，库里是 AM/PM
        String normPeriod = normalizePeriod(period);
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("doc", doctorId);
        p.put("date", date);
        p.put("period", normPeriod);
        p.put("today", LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE));
        p.put("until", LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(7));
        String sql =
                "SELECT id, doctor_id, department_id, work_date, period, total_num, remain_num, status "
                        + "FROM doctor_schedule WHERE doctor_id=:doc AND work_date=:date AND status=1 AND remain_num>0";
        if (normPeriod != null && !normPeriod.isBlank()) sql += " AND period=:period";
        List<Map<String, Object>> rows =
                serializeSchedules(ScheduleAvailabilityPolicy.filter(db.query(sql, p)));
        if (!rows.isEmpty()) {
            return JsonUtils.toJson(Map.of("count", rows.size(), "schedules", rows));
        }
        // 容错：指定日期查不到时，自动放宽到未来 7 天该医生的所有排班
        List<Map<String, Object>> wide =
                serializeSchedules(
                        ScheduleAvailabilityPolicy.filter(
                                db.query(
                                        "SELECT id, doctor_id, department_id, work_date, period, total_num, remain_num, status "
                                                + "FROM doctor_schedule WHERE doctor_id=:doc AND status=1 AND remain_num>0 "
                                                + "AND work_date>=:today AND work_date<:until ORDER BY work_date, period LIMIT 10",
                                        Map.of(
                                                "doc",
                                                doctorId,
                                                "today",
                                                p.get("today"),
                                                "until",
                                                p.get("until")))));
        return JsonUtils.toJson(
                Map.of(
                        "count",
                        wide.size(),
                        "schedules",
                        wide,
                        "note",
                        "指定日期 "
                                + date
                                + (normPeriod == null || normPeriod.isBlank()
                                        ? ""
                                        : " " + normPeriod)
                                + " 无排班，已自动返回该医生未来 7 天可用号源"));
    }

    /** JDBC 对 DATE 的默认序列化可能是 epoch 毫秒；工具契约统一返回可读的 ISO 日期。 */
    private List<Map<String, Object>> serializeSchedules(List<Map<String, Object>> rows) {
        List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> copy = new LinkedHashMap<>(row);
            Object date = copy.get("work_date");
            if (date instanceof java.sql.Date sqlDate)
                copy.put("work_date", sqlDate.toLocalDate().toString());
            else if (date instanceof java.time.LocalDate localDate)
                copy.put("work_date", localDate.toString());
            else if (date != null) copy.put("work_date", String.valueOf(date));
            out.add(copy);
        }
        return out;
    }

    /** morning/AM/上午 → AM；afternoon/PM/下午 → PM；其余原样返回（null 安全）。 */
    private String normalizePeriod(String period) {
        if (period == null || period.isBlank()) return "";
        String s = period.trim().toUpperCase();
        if (s.equals("MORNING") || s.contains("上午") || s.equals("AM")) return "AM";
        if (s.equals("AFTERNOON") || s.contains("下午") || s.equals("PM")) return "PM";
        return period.trim();
    }

    private String symptomSearch(String kw) {
        List<Map<String, Object>> allTags = new ArrayList<>();
        List<Map<String, Object>> allMaps = new ArrayList<>();
        Set<Object> seenTagIds = new LinkedHashSet<>();
        for (String term : expandSynonyms(kw)) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("kw", likePattern(term));
            for (Map<String, Object> t :
                    db.query(
                            "SELECT id, name, department_id, description FROM symptom_tag WHERE (name LIKE :kw ESCAPE '!' OR description LIKE :kw ESCAPE '!')",
                            p)) {
                if (seenTagIds.add(t.get("id"))) allTags.add(t);
            }
            allMaps.addAll(
                    db.query(
                            "SELECT symptom_keyword, department_id, weight FROM symptom_department_map WHERE symptom_keyword LIKE :kw ESCAPE '!'",
                            p));
        }
        return JsonUtils.toJson(Map.of("tags", allTags, "deptHints", allMaps));
    }

    private String knowledgeRetrieve(String query, Long topK) {
        List<Map<String, Object>> hits =
                knowledge.retrieve(
                        query, null, topK == null ? props.getRag().getTopK() : topK.intValue());
        List<Map<String, Object>> slim = new ArrayList<>();
        for (Map<String, Object> h : hits) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("content", h.get("content"));
            m.put("score", h.get("score"));
            m.put("source_title", h.get("source_title"));
            m.put("source_organization", h.get("source_organization"));
            m.put("source_version", h.get("source_version"));
            m.put("source_url", h.get("source_url"));
            m.put("source_doi", h.get("source_doi"));
            m.put("section_ref", h.get("section_ref"));
            m.put("citation_key", h.get("citation_key"));
            m.put("authority_level", h.get("authority_level"));
            m.put("review_status", h.get("review_status"));
            m.put("clinical_use", h.get("clinical_use"));
            m.put("source_notice", h.get("source_notice"));
            m.put("safety_note", h.get("safety_note"));
            slim.add(m);
        }
        return JsonUtils.toJson(Map.of("count", slim.size(), "segments", slim));
    }

    private String patientProfileQuery(Long patientId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id, gender, age, past_history, allergic_history "
                                + "FROM patient_profile WHERE id=:id",
                        Map.of("id", patientId));
        if (row == null) throw new IllegalArgumentException("患者档案不存在");
        return JsonUtils.toJson(Map.of("profile", row));
    }

    private void validateArgs(String toolCode, Map<String, Object> args) {
        switch (toolCode) {
            case "department_query", "symptom_tag_search", "knowledge_retrieve" -> {
                String value =
                        "department_query".equals(toolCode) || "symptom_tag_search".equals(toolCode)
                                ? str(args, "keyword")
                                : str(args, "query");
                if (value == null || value.isBlank() || value.trim().length() > 128) {
                    throw new IllegalArgumentException("缺少有效检索关键词");
                }
                if ("knowledge_retrieve".equals(toolCode)
                        && num(args, "top_k") != null
                        && (num(args, "top_k") < 1 || num(args, "top_k") > 10)) {
                    throw new IllegalArgumentException("top_k 必须在 1 到 10 之间");
                }
            }
            case "doctor_query" -> {
                Long department = num(args, "department_id");
                String title = str(args, "title");
                if ((department == null || department <= 0) && (title == null || title.isBlank())) {
                    throw new IllegalArgumentException("department_id 或 title 至少提供一项");
                }
            }
            case "schedule_query" -> {
                Long doctor = num(args, "doctor_id");
                String date = str(args, "work_date");
                if (doctor == null || doctor <= 0 || date == null || date.isBlank()) {
                    throw new IllegalArgumentException("doctor_id 和 work_date 必填");
                }
                try {
                    LocalDate.parse(date);
                } catch (RuntimeException e) {
                    throw new IllegalArgumentException("work_date 必须为 yyyy-MM-dd");
                }
                String period = str(args, "period");
                if (period != null
                        && !period.isBlank()
                        && !Set.of("AM", "PM", "上午", "下午", "MORNING", "AFTERNOON")
                                .contains(period.trim().toUpperCase())) {
                    throw new IllegalArgumentException("period 只能为 AM 或 PM");
                }
            }
            case "patient_profile_query" -> {
                Long patient = num(args, "patient_id");
                if (patient == null || patient <= 0)
                    throw new IllegalArgumentException("patient_id 必须为正数");
            }
            default -> {}
        }
    }

    private void writeLog(
            String code,
            String input,
            String output,
            String status,
            int ms,
            Long runId,
            Long stepId,
            String source) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("run_id", runId);
        m.put("step_id", stepId);
        m.put("tool_code", code);
        m.put("source", source == null ? "agent" : source);
        m.put("input_json", input);
        m.put("output_json", output.length() > 4000 ? output.substring(0, 4000) : output);
        m.put("status", status);
        m.put("cost_ms", ms);
        db.insert(
                "INSERT INTO mcp_tool_call_log (run_id, step_id, tool_code, source, input_json, output_json, status, cost_ms) "
                        + "VALUES (:run_id,:step_id,:tool_code,:source,:input_json,:output_json,:status,:cost_ms)",
                m);
    }

    private String str(Map<String, Object> m, String k) {
        Object v = m.get(k);
        return v == null ? null : String.valueOf(v);
    }

    private Long num(Map<String, Object> m, String k) {
        Object v = m.get(k);
        if (v == null) return null;
        if (v instanceof Number) return ((Number) v).longValue();
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (Exception e) {
            return null;
        }
    }

    private String likePattern(String value) {
        String raw = value == null ? "" : value.trim();
        // 使用 '!' 作为 LIKE 转义符：MySQL 默认把反斜杠当字符串转义，ESCAPE '\' 会吞掉后续占位符并导致参数个数不符。
        return "%" + raw.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
    }

    private Boolean asEnabled(Object value) {
        if (value instanceof Boolean b) return b;
        if (value instanceof Number n) return n.intValue() == 1;
        return "1".equals(String.valueOf(value)) || "true".equalsIgnoreCase(String.valueOf(value));
    }
}
