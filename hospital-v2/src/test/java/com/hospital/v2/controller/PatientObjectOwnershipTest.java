package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hospital.v2.dao.Db;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 对象级越权（IDOR）回归：跨患者访问 evidence / suggestion / registration 三类资源必须被拒绝。
 *
 * <p>背景：RBAC 矩阵测试只验证"角色 → 端点"，无法覆盖"同角色不同患者"的水平越权。本测试用两个 真实患者账号（patient=张小明 /
 * huimin=惠民演示）互相访问对方资源，锁定服务端所有权校验：
 *
 * <ul>
 *   <li>GET /api/patient/runs/{runId}/evidence：非本人 run 必须 403，且不得返回证据内容；
 *   <li>POST /api/patient/triage/self-confirm：非本人分诊建议不得自助确认；
 *   <li>POST /api/patient/registration/cancel：非本人挂号单不得取消。
 * </ul>
 *
 * 每条用例同时验证"本人访问成功"，避免把功能本身坏掉误当成越权防护生效。
 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:hospital_idor;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
@AutoConfigureMockMvc
class PatientObjectOwnershipTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Db db;

    private String login(String username) throws Exception {
        String body =
                json.createObjectNode()
                        .put("username", username)
                        .put("password", "123456")
                        .toString();
        var result =
                mvc.perform(
                                post("/api/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(body))
                        .andExpect(status().isOk())
                        .andReturn();
        // access token 只在 HttpOnly cookie 中，响应体不再返回。
        return result.getResponse().getCookie("hospital_session").getValue();
    }

    private long startSession(String token) throws Exception {
        String resp =
                mvc.perform(post("/api/patient/session").header("Authorization", "Bearer " + token))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        return json.readTree(resp).path("data").path("sessionId").asLong();
    }

    private long insertRun(long sessionId, long patientId) {
        return db.insert(
                "INSERT INTO agent_run (session_id, patient_id, status, steps, cost_ms) "
                        + "VALUES (:session, :patient, 'DONE', 1, 1)",
                Map.of("session", sessionId, "patient", patientId));
    }

    @Test
    void patientCannotReadAnotherPatientsRunEvidence() throws Exception {
        String owner = login("patient");
        String other = login("huimin");
        long sessionId = startSession(owner);
        long runId = insertRun(sessionId, 1L);

        // 本人访问成功
        mvc.perform(
                        get("/api/patient/runs/" + runId + "/evidence")
                                .header("Authorization", "Bearer " + owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.runId").value((int) runId));

        // 他人访问必须 403，且响应体不得包含证据数据
        mvc.perform(
                        get("/api/patient/runs/" + runId + "/evidence")
                                .header("Authorization", "Bearer " + other))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(403))
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test
    void patientCannotSelfConfirmAnotherPatientsSuggestion() throws Exception {
        String owner = login("patient");
        String other = login("huimin");
        long sessionId = startSession(owner);
        long runId = insertRun(sessionId, 1L);
        long suggestionId =
                db.insert(
                        "INSERT INTO triage_suggestion "
                                + "(run_id, session_id, patient_id, department_id, confidence, red_flag, reason, status, urgency_level) "
                                + "VALUES (:run, :session, 1, 1, 0.9, 0, '测试建议', 'PENDING', 'ROUTINE')",
                        Map.of("run", runId, "session", sessionId));
        String payload =
                json.createObjectNode()
                        .put("suggestionId", suggestionId)
                        .put("departmentId", 1)
                        .toString();

        // 他人尝试自助确认：必须被所有权校验拦截，建议状态不变
        mvc.perform(
                        post("/api/patient/triage/self-confirm")
                                .header("Authorization", "Bearer " + other)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isBadRequest())
                .andExpect(
                        jsonPath("$.msg").value(org.hamcrest.Matchers.containsString("无权使用该分诊建议")));
        assertEquals(
                "PENDING",
                db.queryOne(
                                "SELECT status FROM triage_suggestion WHERE id=:id",
                                Map.of("id", suggestionId))
                        .get("status"));

        // 本人自助确认成功
        mvc.perform(
                        post("/api/patient/triage/self-confirm")
                                .header("Authorization", "Bearer " + owner)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andExpect(status().isOk());
        assertNotEquals(
                "PENDING",
                db.queryOne(
                                "SELECT status FROM triage_suggestion WHERE id=:id",
                                Map.of("id", suggestionId))
                        .get("status"));
    }

    @Test
    void patientCannotCancelAnotherPatientsRegistration() throws Exception {
        String owner = login("patient");
        String other = login("huimin");
        long sessionId = startSession(owner);
        long runId = insertRun(sessionId, 1L);
        long suggestionId =
                db.insert(
                        "INSERT INTO triage_suggestion "
                                + "(run_id, session_id, patient_id, department_id, confidence, red_flag, reason, status, registered, urgency_level) "
                                + "VALUES (:run, :session, 1, 1, 0.9, 0, '测试建议', 'REGISTERED', 1, 'ROUTINE')",
                        Map.of("run", runId, "session", sessionId));
        long registrationId =
                db.insert(
                        "INSERT INTO registration "
                                + "(suggestion_id, patient_id, department_id, schedule_id, work_date, period, status, payment_status) "
                                + "VALUES (:sug, 1, 1, 1, '2027-01-05', 'AM', 'AWAITING_PAYMENT', 'UNPAID')",
                        Map.of("sug", suggestionId));

        // 他人取消：必须被拒绝，挂号单状态不变
        mvc.perform(
                        post("/api/patient/registration/cancel")
                                .header("Authorization", "Bearer " + other)
                                .param("registrationId", String.valueOf(registrationId)))
                .andExpect(status().isBadRequest())
                .andExpect(
                        jsonPath("$.msg")
                                .value(org.hamcrest.Matchers.containsString("无权取消其他患者的预约")));
        assertEquals(
                "AWAITING_PAYMENT",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));

        // 本人取消成功
        mvc.perform(
                        post("/api/patient/registration/cancel")
                                .header("Authorization", "Bearer " + owner)
                                .param("registrationId", String.valueOf(registrationId)))
                .andExpect(status().isOk());
        assertEquals(
                "CANCELLED",
                db.queryOne(
                                "SELECT status FROM registration WHERE id=:id",
                                Map.of("id", registrationId))
                        .get("status"));
    }
}
