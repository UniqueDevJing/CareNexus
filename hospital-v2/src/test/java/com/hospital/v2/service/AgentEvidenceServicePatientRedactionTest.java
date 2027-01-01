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

    private static final Timestamp TS = Timestamp.from(Instant.parse("2026-12-30T10:00:00Z"));

    /** 患者端响应中不允许出现的诊断性词汇（含模型 reason 与指南原文里真实出现过的词）。 */
    private static final List<String> DIAGNOSIS_WORDS =
            List.of("癌", "肿瘤", "溃疡", "炎症", "综合征", "感染", "肺炎", "哮喘", "疾病", "结石", "梗死");

    private static Map<String, Object> runRow(long runId, int redFlag) {
        return Map.of(
                "id",
                runId,
                "session_id",
                7L,
                "patient_id",
                1L,
                "status",
                "SUCCESS",
                "red_flag",
                redFlag,
                "steps",
                2,
                "cost_ms",
                320L,
                "create_time",
                TS);
    }

    private static List<Map<String, Object>> stepRows() {
        String rawRagOutput =
                "[{\"title\":\"消化性溃疡诊疗指南\",\"content\":\"胃溃疡伴Hp阳性患者建议消化内科评估，排查肿瘤风险\","
                        + "\"source_organization\":\"示例医院\",\"section_ref\":\"哮喘诊断\",\"score\":0.91,\"rrfScore\":0.032787,\"vecSim\":0.91,\"kwScore\":1.5}]";
        return List.of(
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
                        TS),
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
                        TS));
    }

    private static Db mockDb(Map<String, Object> run, Map<String, Object> suggestion) {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM agent_run"), anyMap())).thenReturn(run);
        when(db.query(contains("FROM agent_step"), anyMap())).thenReturn(stepRows());
        when(db.queryOne(contains("FROM mcp_tool_call_log"), anyMap()))
                .thenAnswer(
                        inv -> {
                            Map<String, Object> args = inv.getArgument(1);
                            String code = String.valueOf(args.get("code"));
                            return "schedule_query".equals(code)
                                    ? Map.of("status", "FAILED")
                                    : Map.of("status", "SUCCESS");
                        });
        when(db.queryOne(contains("FROM triage_suggestion"), anyMap())).thenReturn(suggestion);
        when(db.queryOne(contains("MAX(create_time)"), anyMap())).thenReturn(Map.of("t", TS));
        return db;
    }

    @SuppressWarnings("unchecked")
    @Test
    void patientProjectionDropsFreeTextAndSynthesizesSafeGuidance() {
        Db db =
                mockDb(
                        runRow(42L, 0),
                        Map.of(
                                "department_name",
                                "消化内科",
                                "reason",
                                "考虑胃部炎症或溃疡可能，建议消化内科进一步检查",
                                "registered",
                                0,
                                "red_flag",
                                0));
        AgentEvidenceService service = new AgentEvidenceService(db);

        // 临床/运维视角保留完整字段
        Map<String, Object> full = service.evidence(42L);
        List<Map<String, Object>> fullSteps = (List<Map<String, Object>>) full.get("steps");
        assertEquals(2, fullSteps.size());
        assertNotNull(fullSteps.get(0).get("inputJson"));
        assertNotNull(fullSteps.get(0).get("outputJson"));
        assertTrue(String.valueOf(full.get("nextAction")).contains("溃疡"));
        // 临床/运维视角保留 #89 的 RRF 混合检索分数，便于追溯
        List<Map<String, Object>> fullCits = (List<Map<String, Object>>) full.get("citations");
        assertEquals("示例医院", fullCits.get(0).get("organization"));
        assertEquals("哮喘诊断", fullCits.get(0).get("sectionRef"));
        assertEquals(0.032787, fullCits.get(0).get("rrfScore"));
        assertEquals(0.91, fullCits.get(0).get("vecSim"));
        assertEquals(1.5, fullCits.get(0).get("kwScore"));

        // 患者视角：白名单投影 + 合成话术
        Map<String, Object> patient = service.evidenceForPatient(42L);
        assertNotNull(patient);
        List<Map<String, Object>> pSteps = (List<Map<String, Object>>) patient.get("steps");
        assertEquals(1, pSteps.size(), "失败工具步骤应在患者视角过滤");
        assertNull(pSteps.get(0).get("inputJson"), "患者视角不得下发 inputJson");
        assertNull(pSteps.get(0).get("outputJson"), "患者视角不得下发 outputJson");
        assertEquals("knowledge_retrieve", pSteps.get(0).get("toolCode"));

        // 就诊指引由结构化字段合成，不得透传模型 reason
        String action = String.valueOf(patient.get("nextAction"));
        assertEquals("建议前往「消化内科」门诊就诊；请按预约时段到院，具体诊疗以医生面诊为准。", action);
        assertFalse(action.contains("溃疡"));
        assertFalse(action.contains("炎症"));

        // 依据来源仍可核验，但标题、段落标签、机构名与正文摘录全部由服务端合成或不下发
        List<Map<String, Object>> cits = (List<Map<String, Object>>) patient.get("citations");
        assertEquals(1, cits.size());
        assertEquals("院内循证知识库", cits.get(0).get("title"));
        assertEquals("循证依据 1", cits.get(0).get("sectionRef"));
        assertEquals(0.91, cits.get(0).get("score"));
        assertFalse(cits.get(0).containsKey("organization"), "机构名也可能含疾病词，患者视角不下发");
        assertFalse(cits.get(0).containsKey("excerpt"), "患者视角不得下发指南原文摘录");
        assertFalse(cits.get(0).containsKey("content"));
        assertFalse(cits.get(0).containsKey("rrfScore"), "患者视角只保留可解释的最小字段集");

        // 整包响应逐字段扫描：任何诊断性词汇都不得出现
        String serialized = String.valueOf(patient);
        for (String word : DIAGNOSIS_WORDS) {
            assertFalse(serialized.contains(word), "患者响应泄漏诊断词：" + word + " -> " + serialized);
        }
    }

    @Test
    void patientProjectionUsesEmergencyTextWhenRedFlagTriggered() {
        Db db =
                mockDb(
                        runRow(43L, 1),
                        Map.of(
                                "department_name",
                                "急诊科",
                                "reason",
                                "突发剧烈胸痛伴大汗，考虑急性冠脉综合征可能",
                                "registered",
                                0,
                                "red_flag",
                                1));
        AgentEvidenceService service = new AgentEvidenceService(db);

        Map<String, Object> patient = service.evidenceForPatient(43L);
        String action = String.valueOf(patient.get("nextAction"));
        assertTrue(action.contains("急诊科就诊") || action.contains("120"), action);
        assertFalse(action.contains("冠脉"), action);
        assertEquals(Boolean.TRUE, patient.get("redFlag"));
    }

    @Test
    void patientProjectionFallsBackWhenNoDepartment() {
        Db db = mockDb(runRow(44L, 0), null);
        AgentEvidenceService service = new AgentEvidenceService(db);

        Map<String, Object> patient = service.evidenceForPatient(44L);
        assertEquals("暂未匹配到明确科室，建议到门诊服务台由工作人员协助分诊。", patient.get("nextAction"));
    }

    @Test
    void patientProjectionDoesNotPassThroughUnknownFields() {
        Db db =
                mockDb(
                        runRow(45L, 0),
                        Map.of(
                                "department_name",
                                "呼吸内科",
                                "reason",
                                "咳嗽咳痰",
                                "registered",
                                0,
                                "red_flag",
                                0));
        AgentEvidenceService service = new AgentEvidenceService(db);

        Map<String, Object> full = service.evidence(45L);
        assertTrue(full.containsKey("degraded"), "前置条件：完整视角应包含 degraded 字段");

        Map<String, Object> patient = service.evidenceForPatient(45L);
        // 白名单之外、evidence() 内部使用的字段不得下发
        assertFalse(patient.containsKey("failureKind"));
        assertFalse(patient.containsKey("degraded"));
        assertTrue(patient.containsKey("runId"));
        assertTrue(patient.containsKey("confidence"));
    }

    @Test
    void evidenceForPatientReturnsNullWhenRunMissing() {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM agent_run"), anyMap())).thenReturn(null);
        AgentEvidenceService service = new AgentEvidenceService(db);
        assertNull(service.evidenceForPatient(999L));
    }
}
