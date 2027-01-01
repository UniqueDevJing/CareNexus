package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hospital.v2.common.ProviderUnavailableException;
import com.hospital.v2.config.LlmGateway;
import com.hospital.v2.dao.Db;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 外部模型不可用时，HTTP 层必须返回可识别的人工接管状态，不能伪造分诊结果。
 *
 * <p>P1-6 优化：早期实现直接抛 503，患者既拿不到分诊记录、系统也没有创建人工复核任务。 现在降级为 PENDING 人工复核建议（不臆造科室/医生、禁止自动挂号），并由既有
 * onTriage 流程 推进 care_episode 的复核状态，护士/医生工作台可直接接管。
 */
@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:hospital_provider_failure;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
@AutoConfigureMockMvc
class ProviderFailureHttpTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Db db;
    @MockitoBean LlmGateway gateway;

    @Test
    void triage_creates_manual_review_task_without_fabricated_result_when_provider_is_down()
            throws Exception {
        when(gateway.activePromptTemplate(anyString())).thenReturn("分诊");
        when(gateway.generate(anyList(), anyList()))
                .thenThrow(
                        new ProviderUnavailableException(
                                "模型服务暂不可用，请稍后重试或转人工服务", new RuntimeException("timeout")));

        String token = login();
        String sessionBody =
                mvc.perform(post("/api/patient/session").header("Authorization", "Bearer " + token))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        long sessionId = json.readTree(sessionBody).path("data").path("sessionId").asLong();

        mvc.perform(
                        post("/api/patient/triage")
                                .header("Authorization", "Bearer " + token)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        json.createObjectNode()
                                                .put("sessionId", sessionId)
                                                .put("complaint", "头痛一周，没有发热，想预约门诊")
                                                .toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.needs_confirmation").value(true))
                .andExpect(jsonPath("$.data.can_register").value(false))
                .andExpect(jsonPath("$.data.next_action").value("WAIT_FOR_CLINICAL_REVIEW"))
                .andExpect(
                        jsonPath("$.data.reason")
                                .value(org.hamcrest.Matchers.containsString("模型服务暂不可用")));

        Map<String, Object> sug =
                db.queryOne(
                        "SELECT id, status, department_id, doctor_id, reason FROM triage_suggestion WHERE session_id=:session",
                        Map.of("session", sessionId));
        assertEquals("PENDING", sug.get("status"), "必须落人工复核队列");
        assertNull(sug.get("department_id"), "模型不可用时不得臆造科室");
        assertNull(sug.get("doctor_id"), "模型不可用时不得臆造医生");
        assertTrue(String.valueOf(sug.get("reason")).contains("模型服务异常"));
        assertFalse(((Number) sug.get("id")).longValue() <= 0);
    }

    private String login() throws Exception {
        var result =
                mvc.perform(
                                post("/api/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                "{\"username\":\"patient\",\"password\":\"123456\"}"))
                        .andExpect(status().isOk())
                        .andReturn();
        return result.getResponse().getCookie("hospital_session").getValue();
    }
}
