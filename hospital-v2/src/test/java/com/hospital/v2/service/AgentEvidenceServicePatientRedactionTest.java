package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.hospital.v2.dao.Db;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AgentEvidenceServicePatientRedactionTest {

    @Test
    @SuppressWarnings("unchecked")
    void evidenceForPatientStripsRawToolJsonFailedToolStepsAndDiseaseTerms() {
        Db db = mock(Db.class);
        long runId = 42L;
        Timestamp ts = Timestamp.from(Instant.parse("2026-12-30T10:00:00Z"));

        when(db.queryOne(contains("FROM agent_run"), anyMap()))
                .thenReturn(
                        Map.of(
                                "id",
                                runId,
                                "session_id",
                                7L,
                                "patient_id",
                                1L,
                                "status",
                                "SUCCESS",
                                "red_flag",
                                0,
                                "steps",
                                2,
                                "cost_ms",
                                320L,
                                "create_time",
                                ts));

        String rawRagOutput =
                "[{\"title\":\"消化性溃疡诊疗指南\",\"content\":\"胃溃疡伴Hp阳性患者建议消化内科评估，排查肿瘤风险\","
                        + "\"source_organization\":\"示例医院\",\"section_ref\":\"3.2\",\"score\":0.91,\"rrfScore\":0.032787,\"vecSim\":0.91,\"kwScore\":1.5}]";
        when(db.query(contains("FROM agent_step"), anyMap()))
                .thenReturn(
                        List.of(
                                Map.of(
                                        "id",
                                        1L,
                                        "step_index",
                                        1,
                                        "tool_code",
                                        "knowledge_retrieve",
                                        "input_json",
                                        "{\"query\":\"上腹痛\"}",
                                        "output_json",
                                        rawRagOutput,
                                        "cost_ms",
                                        180L,
                                        "create_time",
                                        ts),
                                Map.of(
                                        "id",
                                        2L,
                                        "step_index",
                                        2,
                                        "tool_code",
                                        "schedule_query",
                                        "input_json",
                                        "{\"dept\":\"消化内科\"}",
                                        "output_json",
                                        "{\"error\":\"timeout\"}",
                                        "cost_ms",
                                        140L,
                                        "create_time",
                                        ts)));

        when(db.queryOne(contains("FROM mcp_tool_call_log"), anyMap()))
                .thenAnswer(
                        inv -> {
                            Map<String, Object> args = inv.getArgument(1);
                            String code = String.valueOf(args.get("code"));
                            return "schedule_query".equals(code)
                                    ? Map.of("status", "FAILED")
                                    : Map.of("status", "SUCCESS");
                        });

        when(db.queryOne(contains("FROM triage_suggestion"), anyMap()))
                .thenReturn(
                        Map.of(
                                "department_name",
                                "消化内科",
                                "reason",
                                "考虑胃部炎症或溃疡可能，建议消化内科进一步检查",
                                "registered",
                                0,
                                "red_flag",
                                0));

        when(db.queryOne(contains("MAX(create_time)"), anyMap())).thenReturn(Map.of("t", ts));

        AgentEvidenceService service = new AgentEvidenceService(db);

        // 临床/运维视角保留完整字段
        Map<String, Object> full = service.evidence(runId);
        List<Map<String, Object>> fullSteps = (List<Map<String, Object>>) full.get("steps");
        assertEquals(2, fullSteps.size());
        assertNotNull(fullSteps.get(0).get("inputJson"));
        assertNotNull(fullSteps.get(0).get("outputJson"));

        // 患者视角服务端脱敏投影
        Map<String, Object> patient = service.evidenceForPatient(runId);
        assertNotNull(patient);
        List<Map<String, Object>> pSteps = (List<Map<String, Object>>) patient.get("steps");
        assertEquals(1, pSteps.size(), "失败工具步骤应在患者视角过滤");
        assertNull(pSteps.get(0).get("inputJson"), "患者视角不得下发 inputJson");
        assertNull(pSteps.get(0).get("outputJson"), "患者视角不得下发 outputJson");
        assertEquals("knowledge_retrieve", pSteps.get(0).get("toolCode"));

        String action = String.valueOf(patient.get("nextAction"));
        assertFalse(action.contains("炎症"));
        assertFalse(action.contains("溃疡"));
        assertTrue(action.contains("相关疾病"));

        List<Map<String, Object>> cits = (List<Map<String, Object>>) patient.get("citations");
        assertEquals(1, cits.size());
        String title = String.valueOf(cits.get(0).get("title"));
        String excerpt = String.valueOf(cits.get(0).get("excerpt"));
        assertFalse(title.contains("溃疡"));
        assertFalse(excerpt.contains("溃疡"));
        assertFalse(excerpt.contains("Hp阳性"));
        assertFalse(excerpt.contains("肿瘤"));
        assertEquals("示例医院", cits.get(0).get("organization"));
        assertEquals("3.2", cits.get(0).get("sectionRef"));
        assertEquals(0.91, cits.get(0).get("score"));
        assertEquals(0.032787, cits.get(0).get("rrfScore"));
        assertEquals(0.91, cits.get(0).get("vecSim"));
        assertEquals(1.5, cits.get(0).get("kwScore"));
    }

    @Test
    void evidenceForPatientReturnsNullWhenRunMissing() {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM agent_run"), anyMap())).thenReturn(null);
        AgentEvidenceService service = new AgentEvidenceService(db);
        assertNull(service.evidenceForPatient(999L));
    }
}
