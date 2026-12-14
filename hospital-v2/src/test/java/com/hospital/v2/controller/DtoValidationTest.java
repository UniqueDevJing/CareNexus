package com.hospital.v2.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** 长尾写接口 DTO/Bean Validation：非法输入统一 400 + 字段消息，不进服务层。 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:hospital_dto_validation;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
@AutoConfigureMockMvc
class DtoValidationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void frontdesk_schedule_dtos_reject_invalid_input() throws Exception {
        String frontdesk = login("frontdesk", "123456");
        mvc.perform(
                        post("/api/frontdesk/schedule/update")
                                .header("Authorization", "Bearer " + frontdesk)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"scheduleId\":1,\"totalNum\":99}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("总号源数")));
        mvc.perform(
                        post("/api/frontdesk/schedule/create")
                                .header("Authorization", "Bearer " + frontdesk)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"doctorId\":1,\"workDate\":\"2026/12/15\",\"period\":\"NOON\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
        mvc.perform(
                        post("/api/frontdesk/schedule/add-quota?scheduleId=1&delta=99")
                                .header("Authorization", "Bearer " + frontdesk))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("加号")));
    }

    @Test
    void payment_and_sandbox_dtos_reject_invalid_input() throws Exception {
        String patient = login("patient", "123456");
        mvc.perform(
                        post("/api/patient/payment/pay")
                                .header("Authorization", "Bearer " + patient)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("billId")));
        mvc.perform(
                        post("/api/patient/payment/sandbox/notify")
                                .header("Authorization", "Bearer " + patient)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"billId\":1,\"amount\":-5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("金额")));
    }

    @Test
    void nurse_and_clinical_dtos_reject_invalid_input() throws Exception {
        String nurse = login("nurse", "123456");
        mvc.perform(
                        post("/api/nurse/exam-orders/result")
                                .header("Authorization", "Bearer " + nurse)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"examId\":1,\"result\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("检查结果")));
        mvc.perform(
                        post("/api/triage/resolve")
                                .header("Authorization", "Bearer " + nurse)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"action\":\"CONFIRM\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));

        String clinical = login("clinical", "123456");
        mvc.perform(
                        post("/api/clinical/evidence/add")
                                .header("Authorization", "Bearer " + clinical)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        json.createObjectNode()
                                                .put("title", "标题")
                                                .put("content", "字".repeat(200_001))
                                                .toString()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("200000")));
        mvc.perform(
                        get("/api/clinical/evidence/retrieve?q=test&topK=99")
                                .header("Authorization", "Bearer " + clinical))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("topK")));
    }

    private String login(String username, String password) throws Exception {
        String body =
                json.createObjectNode()
                        .put("username", username)
                        .put("password", password)
                        .toString();
        var result =
                mvc.perform(
                                post("/api/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(body))
                        .andExpect(status().isOk())
                        .andReturn();
        return result.getResponse().getCookie("hospital_session").getValue();
    }
}
