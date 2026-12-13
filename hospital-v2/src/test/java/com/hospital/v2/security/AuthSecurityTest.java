package com.hospital.v2.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest(properties =
        "spring.datasource.url=jdbc:h2:mem:hospital_auth;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
@AutoConfigureMockMvc
class AuthSecurityTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void anonymousCannotReadAdminApi() throws Exception {
        mvc.perform(get("/api/admin/tools"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void patientCanReadOwnProfileButNotAdminOrAnotherPatient() throws Exception {
        String token = login("patient", "123456");
        mvc.perform(get("/api/patient/profile").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("张小明"));
        mvc.perform(get("/api/admin/tools").header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/patient/profile").param("patientId", "2")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isBadRequest());
    }

    @Test
    void nurseCanReadTriageQueueButCannotCrossRoleBoundaries() throws Exception {
        String token = login("nurse", "123456");
        mvc.perform(get("/api/nurse/triage/queue").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/admin/tools").header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/patient/profile").header("Authorization", "Bearer " + token))
                .andExpect(status().isForbidden());
    }

    @Test
    void loginIssuesHttpOnlySessionCookie() throws Exception {
        String body = json.createObjectNode().put("username", "patient").put("password", "123456").toString();
        var cookies = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getHeaders("Set-Cookie");
        org.junit.jupiter.api.Assertions.assertTrue(cookies.stream()
                .anyMatch(c -> c.contains("hospital_session=") && c.contains("HttpOnly")));
    }

    @Test
    void refreshCookie_rotates_access_cookie_without_exposing_refresh_token() throws Exception {
        String body = json.createObjectNode().put("username", "patient").put("password", "123456").toString();
        var login = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn();
        var refresh = login.getResponse().getCookie("hospital_refresh");
        assertNotNull(refresh);
        assertEquals("hospital_refresh", refresh.getName());
        var csrf = mvc.perform(get("/api/auth/csrf")).andExpect(status().isOk())
                .andReturn().getResponse().getCookie("XSRF-TOKEN");
        var response = mvc.perform(post("/api/auth/refresh").cookie(refresh, csrf)
                        .header("X-XSRF-TOKEN", csrf.getValue()))
                .andExpect(status().isOk())
                .andReturn().getResponse();
        assertNotNull(response.getCookie("hospital_session"));
        org.junit.jupiter.api.Assertions.assertFalse(response.getContentAsString().contains("hospital_refresh"));
    }

    @Test
    void logout_invalidates_the_current_access_token() throws Exception {
        String token = login("patient", "123456");
        mvc.perform(post("/api/auth/logout").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());

        mvc.perform(get("/api/patient/profile").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void registerIssuesHttpOnlySessionCookie() throws Exception {
        String username = "qa_" + System.nanoTime();
        String body = json.createObjectNode()
                .put("username", username)
                .put("password", "qa-password-123")
                .put("name", "注册测试患者")
                .toString();
        var cookies = mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getHeaders("Set-Cookie");
        org.junit.jupiter.api.Assertions.assertTrue(cookies.stream()
                .anyMatch(c -> c.contains("hospital_session=") && c.contains("HttpOnly")));
    }

    @Test
    void productionProfileRejectsPlaceholderJwtSecret() {
        assertThrows(IllegalStateException.class,
                () -> new TokenService(json, "replace-with-a-long-random-secret", 8, "mysql"));
    }

    private String login(String username, String password) throws Exception {
        String body = json.createObjectNode().put("username", username).put("password", password).toString();
        var result = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn();
        // access token 只在 HttpOnly cookie 中，响应体不再返回。
        return result.getResponse().getCookie("hospital_session").getValue();
    }
}
