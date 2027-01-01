package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.hospital.v2.common.ProviderUnavailableException;
import com.hospital.v2.config.HospitalProps;
import com.hospital.v2.config.LlmGateway;
import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/** 模型服务不可用时的降级路径：不能向患者直接抛 503 且不留任何记录， 必须生成一条 PENDING 的人工复核建议（不可挂号），同时红旗硬拦截仍然生效。 */
@SpringBootTest
@Transactional
class ModelUnavailableManualReviewTest {

    @Autowired Db db;
    @Autowired PreTriageService sessions;

    private ReActTriageAgent unavailableAgent() {
        LlmGateway gateway = mock(LlmGateway.class);
        ToolCenter tools = mock(ToolCenter.class);
        HospitalProps props = new HospitalProps();
        props.getLlm().setMaxAgentSteps(3);
        when(gateway.activePromptTemplate(anyString())).thenReturn("分诊");
        when(tools.buildSpecs()).thenReturn(List.of());
        when(gateway.generate(anyList(), anyList()))
                .thenThrow(new ProviderUnavailableException("模型服务暂不可用，请稍后重试或转人工服务", null));
        return new ReActTriageAgent(gateway, tools, props, db);
    }

    @Test
    void modelUnavailableCreatesManualReviewSuggestionInsteadOfRaw503() {
        long sid = sessions.startSession(1L);
        TriageResult res = unavailableAgent().triage(sid, 1L, "咳嗽三天，有点低烧");

        assertTrue((Boolean) res.suggestion().get("needs_confirmation"));
        assertFalse((Boolean) res.suggestion().get("can_register"));
        assertNull(res.suggestion().get("department_id"), "模型不可用时不得臆造科室");
        assertEquals("PENDING_REVIEW", res.suggestion().get("availability_status"));
        assertEquals("WAIT_FOR_REVIEW", res.suggestion().get("next_action"));
        assertTrue(String.valueOf(res.suggestion().get("reason")).contains("模型服务暂不可用"));

        Map<String, Object> row =
                db.queryOne(
                        "SELECT status, reason FROM triage_suggestion WHERE id=:id",
                        Map.of("id", ((Number) res.suggestion().get("suggestion_id")).longValue()));
        assertEquals("PENDING", row.get("status"), "必须落人工复核队列");
        assertTrue(String.valueOf(row.get("reason")).contains("模型服务暂不可用"));
        assertEquals(
                "DONE",
                db.queryOne("SELECT status FROM agent_run WHERE id=:id", Map.of("id", res.runId()))
                        .get("status"));
    }

    @Test
    void deterministicRedFlagStillWinsWhenModelIsUnavailable() {
        long sid = sessions.startSession(1L);
        TriageResult res = unavailableAgent().triage(sid, 1L, "突发剧烈胸痛伴大汗压榨感二十分钟");
        assertEquals(1, res.suggestion().get("red_flag"));
        assertEquals("EMERGENCY", res.suggestion().get("urgency_level"));
        assertFalse((Boolean) res.suggestion().get("can_register"));
    }
}
