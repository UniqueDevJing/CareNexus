package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hospital.v2.common.JsonUtils;
import com.hospital.v2.dao.Db;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** 工具参数解析失败时必须拒绝执行并写入失败审计，不能把空参数当成合法查询。 */
@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:hospital_tool_contract;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class ToolCenterContractTest {
    @Autowired ToolCenter tools;
    @Autowired Db db;

    @Test
    void malformed_arguments_fail_closed_and_are_audited() {
        String result = tools.execute("department_query", "{broken", null, null, "manual");
        assertTrue(result.contains("有效 JSON"));
        Map<String, Object> log =
                db.queryOne(
                        "SELECT status,output_json FROM mcp_tool_call_log ORDER BY id DESC LIMIT 1",
                        Map.of());
        assertEquals("FAILED", log.get("status"));
        assertTrue(String.valueOf(log.get("output_json")).contains("有效 JSON"));
    }

    @Test
    void like_queries_use_portable_escape_and_wildcards_are_literal() {
        String ok =
                tools.execute("department_query", "{\"keyword\":\"呼吸内科\"}", null, null, "manual");
        assertTrue(!ok.contains("\"error\""), ok);
        assertTrue(ok.contains("\"count\""), ok);
        // 通配符必须按字面量匹配，且查询不能因转义符报错（MySQL 下 ESCAPE '\' 会吞掉占位符）。
        for (String tool : List.of("department_query", "symptom_tag_search")) {
            String wildcard = tools.execute(tool, "{\"keyword\":\"100%_!\"}", null, null, "manual");
            assertTrue(!wildcard.contains("\"error\""), tool + " -> " + wildcard);
        }
    }

    @Test
    void schedule_fallback_does_not_return_slots_beyond_seven_days() {
        String result =
                tools.execute(
                        "schedule_query",
                        "{\"doctor_id\":1,\"work_date\":\"2099-01-01\"}",
                        null,
                        null,
                        "manual");
        Map<String, Object> payload = JsonUtils.fromJson(result, new TypeReference<>() {});
        LocalDate limit = LocalDate.now().plusDays(7);
        for (Object item : (List<?>) payload.get("schedules")) {
            Map<?, ?> row = (Map<?, ?>) item;
            Object value = row.get("work_date");
            LocalDate workDate =
                    value instanceof Number number
                            ? Instant.ofEpochMilli(number.longValue())
                                    .atZone(ZoneId.of("Asia/Shanghai"))
                                    .toLocalDate()
                            : LocalDate.parse(String.valueOf(value));
            assertTrue(!workDate.isAfter(limit));
        }
    }

    @Test
    void disabled_tool_cannot_be_invoked_directly() {
        db.update("UPDATE mcp_tool SET enabled=0 WHERE tool_code='department_query'", Map.of());
        try {
            String result =
                    tools.execute("department_query", "{\"symptom\":\"咳嗽\"}", null, null, "manual");
            assertTrue(result.contains("不可用") || result.contains("未启用"));
        } finally {
            db.update("UPDATE mcp_tool SET enabled=1 WHERE tool_code='department_query'", Map.of());
        }
    }

    @Test
    void agent_profile_lookup_is_bound_to_the_current_patient_not_model_arguments() {
        long currentPatient = 1L;
        long otherPatient = 2L;
        String result =
                tools.execute(
                        "patient_profile_query",
                        "{\"patient_id\":2}",
                        null,
                        null,
                        "agent",
                        currentPatient);

        assertTrue(result.contains("\"id\":" + currentPatient), result);
        assertTrue(!result.contains("\"id\":" + otherPatient), result);
    }

    @Test
    void secondary_department_aliases_resolve_to_canonical_departments() {
        String procto =
                tools.execute("department_query", "{\"keyword\":\"肛肠科\"}", null, null, "manual");
        assertTrue(procto.contains("普外科"), procto);
        assertTrue(!procto.contains("\"count\":0"), procto);

        String ent =
                tools.execute("department_query", "{\"keyword\":\"五官科\"}", null, null, "manual");
        assertTrue(ent.contains("耳鼻喉科"), ent);
        assertTrue(!ent.contains("\"count\":0"), ent);
    }
}
