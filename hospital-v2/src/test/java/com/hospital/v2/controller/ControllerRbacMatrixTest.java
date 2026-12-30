package com.hospital.v2.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** MockMvc 越权矩阵：覆盖 Admin / Frontdesk / Patient 核心端点的 401 与跨角色 403 边界。 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:hospital_rbac_matrix;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
@AutoConfigureMockMvc
class ControllerRbacMatrixTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void unauthenticatedRequestsAreRejectedWith401() throws Exception {
        mvc.perform(get("/api/admin/dashboard/overview")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/tools")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/frontdesk/requests")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/frontdesk/schedule")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/patient/profile")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/patient/session/current")).andExpect(status().isUnauthorized());
    }

    @Test
    void crossRoleAccessToAdminAndFrontdeskIsRejectedWith403() throws Exception {
        String patient = login("patient", "123456");
        String doctor = login("doctor", "123456");
        String nurse = login("nurse", "123456");

        // 患者不得访问管理后台或服务台
        mvc.perform(
                        get("/api/admin/dashboard/overview")
                                .header("Authorization", "Bearer " + patient))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/tools").header("Authorization", "Bearer " + patient))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/admin/knowledge/bases").header("Authorization", "Bearer " + patient))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/frontdesk/requests").header("Authorization", "Bearer " + patient))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/frontdesk/schedule").header("Authorization", "Bearer " + patient))
                .andExpect(status().isForbidden());

        // 医生/护士不得越权访问患者专属资料接口
        mvc.perform(get("/api/patient/profile").header("Authorization", "Bearer " + doctor))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/patient/session/current").header("Authorization", "Bearer " + nurse))
                .andExpect(status().isForbidden());

        // 护士不得访问管理后台工具配置
        mvc.perform(get("/api/admin/tools").header("Authorization", "Bearer " + nurse))
                .andExpect(status().isForbidden());
    }

    @Test
    void authorizedRolesCanReadTheirOwnEndpoints() throws Exception {
        String admin = login("admin", "123456");
        String frontdesk = login("frontdesk", "123456");
        String patient = login("patient", "123456");

        mvc.perform(get("/api/admin/dashboard/overview").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk());
        mvc.perform(get("/api/frontdesk/requests").header("Authorization", "Bearer " + frontdesk))
                .andExpect(status().isOk());
        mvc.perform(get("/api/patient/departments").header("Authorization", "Bearer " + patient))
                .andExpect(status().isOk());
    }

    private String login(String username, String password) throws Exception {
        var cookie =
                mvc.perform(
                                post("/api/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                json.createObjectNode()
                                                        .put("username", username)
                                                        .put("password", password)
                                                        .toString()))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getCookie("hospital_session");
        return cookie == null ? "" : cookie.getValue();
    }
}
