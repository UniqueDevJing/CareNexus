package com.hospital.v2.security;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.service.KnowledgeService;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** P1 第一批：refresh 轮换/重放、未知角色、OPS 只读、知识审核分离、审计、CSRF、分页。 */
@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:hospital_p1b1;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
@AutoConfigureMockMvc
class P1Batch1AuthzTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Db db;
    @Autowired KnowledgeService knowledge;

    private MvcResult login(String username) throws Exception {
        String body =
                json.createObjectNode()
                        .put("username", username)
                        .put("password", "123456")
                        .toString();
        return mvc.perform(
                        post("/api/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isOk())
                .andReturn();
    }

    private Cookie csrfCookie() throws Exception {
        return mvc.perform(get("/api/auth/csrf"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getCookie("XSRF-TOKEN");
    }

    private String access(MvcResult r) {
        return r.getResponse().getCookie("hospital_session").getValue();
    }

    @Test
    void refreshRotatesOnceAndReplayRevokesWholeUser() throws Exception {
        MvcResult first = login("patient");
        Cookie refresh1 = first.getResponse().getCookie("hospital_refresh");
        Cookie csrf = csrfCookie();
        MvcResult rotated =
                mvc.perform(
                                post("/api/auth/refresh")
                                        .cookie(refresh1, csrf)
                                        .header("X-XSRF-TOKEN", csrf.getValue()))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.token").doesNotExist())
                        .andReturn();
        Cookie refresh2 = rotated.getResponse().getCookie("hospital_refresh");
        assertNotNull(refresh2);
        assertNotEquals(refresh1.getValue(), refresh2.getValue());
        // 重放旧 refresh：401 且整户撤销，新 refresh 随之失效。
        mvc.perform(
                        post("/api/auth/refresh")
                                .cookie(refresh1, csrf)
                                .header("X-XSRF-TOKEN", csrf.getValue()))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/auth/refresh")
                                .cookie(refresh2, csrf)
                                .header("X-XSRF-TOKEN", csrf.getValue()))
                .andExpect(status().isUnauthorized());
        assertFalse(
                db.query("SELECT id FROM operation_audit WHERE action='REFRESH_REPLAY'", Map.of())
                        .isEmpty());
    }

    @Test
    void refreshRechecksCurrentRoleAndMeIssuesNoToken() throws Exception {
        MvcResult first = login("doctor");
        Cookie refresh = first.getResponse().getCookie("hospital_refresh");
        db.update("UPDATE user_account SET role='patient' WHERE username='doctor'", Map.of());
        try {
            Cookie csrf = csrfCookie();
            mvc.perform(
                            post("/api/auth/refresh")
                                    .cookie(refresh, csrf)
                                    .header("X-XSRF-TOKEN", csrf.getValue()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.role").value("patient"))
                    .andExpect(jsonPath("$.data.workspaceRole").value("patient"));
            String token = access(login("doctor"));
            mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.role").value("patient"))
                    .andExpect(jsonPath("$.data.token").doesNotExist());
        } finally {
            db.update("UPDATE user_account SET role='doctor' WHERE username='doctor'", Map.of());
        }
    }

    @Test
    void unknownRoleFailsClosed() throws Exception {
        assertEquals("unknown", RolePolicy.canonical("superuser"));
        assertTrue(RolePolicy.capabilities("superuser").isEmpty());
        assertEquals("patient", RolePolicy.canonical("patient"));
        // P1 数据层批起角色有 CHECK 约束，存量未知角色只能来自约束建立前的数据；
        // 临时摘约束模拟存量行，验证应用层仍 fail-closed。
        db.update("ALTER TABLE user_account DROP CONSTRAINT IF EXISTS ck_user_role_enum", Map.of());
        db.update("UPDATE user_account SET role='superuser' WHERE username='huimin'", Map.of());
        try {
            String token = access(login("huimin"));
            mvc.perform(get("/api/patient/profile").header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden());
            mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.workspaceRole").value("unknown"))
                    .andExpect(jsonPath("$.data.capabilities").isEmpty());
        } finally {
            db.update("UPDATE user_account SET role='patient' WHERE username='huimin'", Map.of());
        }
    }

    @Test
    void opsAdminIsReadOnly() throws Exception {
        String ops = access(login("ops"));
        mvc.perform(get("/api/ops/overview").header("Authorization", "Bearer " + ops))
                .andExpect(status().isOk());
        mvc.perform(post("/api/ops/eval/run").header("Authorization", "Bearer " + ops))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/frontdesk/schedule/create")
                                .header("Authorization", "Bearer " + ops)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/clinical/evidence/add")
                                .header("Authorization", "Bearer " + ops)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/fhir/r4/his-sync")
                                .header("Authorization", "Bearer " + ops)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void knowledgeReviewSeparationTransitionsAndAudit() {
        long docId = knowledge.addDoc(1, "P1审核分离测试", "测试正文内容用于审核分离校验。", "clinical");
        // 同请求自填来源直接通过被拒。
        assertThrows(
                BizException.class,
                () ->
                        knowledge.reviewDoc(
                                docId,
                                "CLINICIAN_APPROVED",
                                "ok",
                                "admin",
                                Map.of(
                                        "sourceOrganization",
                                        "测试机构",
                                        "sourceUrl",
                                        "https://example.org/g")));
        // 先登记来源。
        knowledge.reviewDoc(
                docId,
                "PENDING_REVIEW",
                "",
                "clinical",
                Map.of("sourceOrganization", "测试机构", "sourceUrl", "https://example.org/g"));
        // 上传者不能审核自己。
        BizException self =
                assertThrows(
                        BizException.class,
                        () ->
                                knowledge.reviewDoc(
                                        docId, "CLINICIAN_APPROVED", "ok", "clinical", Map.of()));
        assertEquals(403, self.getCode());
        // 他人审核通过，权威等级脱离 UNVERIFIED，审计落库。
        Map<String, Object> approved =
                knowledge.reviewDoc(docId, "CLINICIAN_APPROVED", "ok", "admin", Map.of());
        assertEquals("REVIEWED_SOURCE", String.valueOf(approved.get("authority_level")));
        assertFalse(
                db.query(
                                "SELECT id FROM operation_audit WHERE action='KNOWLEDGE_REVIEW' AND target=:t",
                                Map.of("t", "knowledge_doc:" + docId))
                        .isEmpty());
        // 终态不可再改。
        knowledge.reviewDoc(docId, "RETIRED", "", "admin", Map.of());
        assertThrows(
                BizException.class,
                () -> knowledge.reviewDoc(docId, "CLINICIAN_APPROVED", "ok", "admin", Map.of()));
    }

    @Test
    void mustChangePasswordGateBlocksBusinessUntilPasswordChanged() throws Exception {
        String admin = access(login("admin"));
        String username = "gate" + (System.nanoTime() % 1000000);
        String temporaryPassword = String.join("-", "TempPass", "123456");
        String body =
                json.createObjectNode()
                        .put("name", username)
                        .put("department_id", 1)
                        .put("title", "主治医师")
                        .put("specialty", "门禁测试")
                        .put("good_at", "门禁测试")
                        .put("phone", "13911113333")
                        .put("initial_password", temporaryPassword)
                        .toString();
        mvc.perform(
                        post("/api/admin/doctors/save")
                                .header("Authorization", "Bearer " + admin)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isOk());

        String loginBody =
                json.createObjectNode()
                        .put("username", username)
                        .put("password", temporaryPassword)
                        .toString();
        MvcResult first =
                mvc.perform(
                                post("/api/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(loginBody))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.mustChangePassword").value(true))
                        .andReturn();
        Cookie session = first.getResponse().getCookie("hospital_session");
        assertNotNull(session);
        String temporaryToken = session.getValue();
        String expectedMessage = "首次登录须先修改临时密码";

        mvc.perform(get("/api/doctor/registrations").cookie(session))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(403))
                .andExpect(jsonPath("$.msg").value(expectedMessage));
        mvc.perform(
                        get("/api/doctor/registrations")
                                .header("Authorization", "Bearer " + temporaryToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.msg").value(expectedMessage));
        mvc.perform(get("/api/auth/me").cookie(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mustChangePassword").value(true));

        Cookie csrf = csrfCookie();
        String newPassword = String.join("-", "ChangedPass", "123456");
        MvcResult changed =
                mvc.perform(
                                post("/api/auth/change-password")
                                        .cookie(session, csrf)
                                        .header("X-XSRF-TOKEN", csrf.getValue())
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                json.createObjectNode()
                                                        .put("currentPassword", temporaryPassword)
                                                        .put("newPassword", newPassword)
                                                        .toString()))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.mustChangePassword").value(false))
                        .andReturn();
        Cookie fresh = changed.getResponse().getCookie("hospital_session");
        assertNotNull(fresh);
        mvc.perform(
                        get("/api/doctor/registrations")
                                .header("Authorization", "Bearer " + temporaryToken))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/doctor/registrations").cookie(fresh)).andExpect(status().isOk());
    }

    @Test
    void cookieWriteWithoutCsrfTokenIsRejected() throws Exception {
        MvcResult first = login("patient");
        Cookie session = first.getResponse().getCookie("hospital_session");
        mvc.perform(post("/api/auth/logout").cookie(session)).andExpect(status().isForbidden());
        Cookie csrf = csrfCookie();
        mvc.perform(
                        post("/api/auth/logout")
                                .cookie(session, csrf)
                                .header("X-XSRF-TOKEN", csrf.getValue()))
                .andExpect(status().isOk());
    }

    @Test
    void adminWriteAuditedDoctorPhoneEncryptedAndPatientsPaged() throws Exception {
        String admin = access(login("admin"));
        String body =
                json.createObjectNode()
                        .put("name", "P1测试医生")
                        .put("department_id", 1)
                        .put("title", "主治医师")
                        .put("specialty", "测试")
                        .put("good_at", "测试")
                        .put("phone", "13911112222")
                        .toString();
        MvcResult created =
                mvc.perform(
                                post("/api/admin/doctors/save")
                                        .header("Authorization", "Bearer " + admin)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(body))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.temporaryPassword").exists())
                        .andReturn();
        long userId =
                json.readTree(created.getResponse().getContentAsString())
                        .path("data")
                        .path("userId")
                        .asLong();
        Map<String, Object> account =
                db.queryOne(
                        "SELECT phone, must_change_password FROM user_account WHERE id=:id",
                        Map.of("id", userId));
        assertNotEquals("13911112222", String.valueOf(account.get("phone")));
        assertEquals(1, ((Number) account.get("must_change_password")).intValue());
        assertFalse(
                db.query("SELECT id FROM operation_audit WHERE action='DOCTOR_CREATE'", Map.of())
                        .isEmpty());

        mvc.perform(
                        get("/api/admin/patients")
                                .param("page", "1")
                                .param("size", "2")
                                .header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.rows.length()").value(2))
                .andExpect(jsonPath("$.data.total").isNumber())
                .andExpect(jsonPath("$.data.size").value(2));
    }
}
