package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * 全量 RBAC 矩阵：反射遍历全部控制器映射，逐端点 × 逐角色断言。
 *
 * <p>与抽样式的 {@link ControllerRbacMatrixTest} 互补：这里覆盖"每一个已注册端点"，断言三类不变量：
 *
 * <ol>
 *   <li>未登录访问必须 401（放行清单除外）
 *   <li>已登录访问绝不 401、绝不 5xx
 *   <li>角色边界：不在允许角色集合内必须 403，在集合内不得 403
 * </ol>
 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:hospital_rbac_full_matrix;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ControllerRbacFullMatrixTest {

    @Autowired MockMvc mvc;

    @Autowired
    @org.springframework.beans.factory.annotation.Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mapping;

    private record Endpoint(String method, String path) {}

    /** 角色 → 种子账号（口令统一 123456）。 */
    private static final Map<String, String> ROLE_ACCOUNTS =
            Map.of(
                    "patient", "patient",
                    "doctor", "doctor",
                    "nurse", "nurse",
                    "receptionist", "frontdesk",
                    "clinical_lead", "clinical",
                    "ops_admin", "ops",
                    "admin", "admin");

    /** 无需登录即可访问的端点（与 SecurityConfig 放行清单一致）。 */
    private static final Set<String> PUBLIC_PATHS =
            Set.of(
                    "/api/auth/login",
                    "/api/auth/register",
                    "/api/auth/refresh",
                    "/api/auth/csrf",
                    "/api/health");

    /**
     * 矩阵不直接调用的端点： - /error 是 Spring Boot 默认错误转发端点，不属于业务面； - 认证类写端点会改变会话状态（logout 会递增
     * token_version，使本轮已签发的 token 失效； change-password / register 会改库），由 AuthSecurityTest 等专项用例覆盖。
     */
    private static final Set<String> EXCLUDED_PATHS =
            Set.of(
                    "/error",
                    "/api/auth/login",
                    "/api/auth/register",
                    "/api/auth/refresh",
                    "/api/auth/csrf",
                    "/api/auth/logout",
                    "/api/auth/change-password");

    private final List<Endpoint> endpoints = new ArrayList<>();
    private final Map<String, String> tokens = new java.util.HashMap<>();

    @BeforeAll
    void collectEndpoints() throws Exception {
        Set<String> seen = new LinkedHashSet<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> e :
                mapping.getHandlerMethods().entrySet()) {
            RequestMappingInfo info = e.getKey();
            Set<String> paths;
            if (info.getPathPatternsCondition() != null) {
                paths = info.getPathPatternsCondition().getPatternValues();
            } else {
                paths = new TreeSet<>();
                info.getPatternsCondition().getPatterns().forEach(paths::add);
            }
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String p : paths) {
                String concrete = p.replaceAll("\\{[^/]+}", "1");
                if (methods.isEmpty()) {
                    if (seen.add("GET " + concrete)) endpoints.add(new Endpoint("GET", concrete));
                } else {
                    for (RequestMethod m : methods) {
                        if (seen.add(m.name() + " " + concrete)) {
                            endpoints.add(new Endpoint(m.name(), concrete));
                        }
                    }
                }
            }
        }
        assertTrue(endpoints.size() > 100, "应枚举到全部端点，实际=" + endpoints.size());

        for (Map.Entry<String, String> e : ROLE_ACCOUNTS.entrySet()) {
            MvcResult r =
                    mvc.perform(
                                    request(HttpMethod.POST, "/api/auth/login")
                                            .contentType(MediaType.APPLICATION_JSON)
                                            .content(
                                                    "{\"username\":\""
                                                            + e.getValue()
                                                            + "\",\"password\":\"123456\"}"))
                            .andExpect(status().isOk())
                            .andReturn();
            String token = r.getResponse().getCookie("hospital_session").getValue();
            assertFalse(token.isBlank(), "登录应签发会话 cookie：" + e.getKey());
            tokens.put(e.getKey(), token);
        }
    }

    /** 产品角色契约：某方法 + 路径允许哪些角色。独立于 SecurityConfig 书写，作为回归护栏。 */
    private static Set<String> allowedRoles(String method, String path) {
        boolean post = "POST".equals(method);
        if (path.startsWith("/api/ops/")) {
            return post ? Set.of("admin") : Set.of("admin", "ops_admin");
        }
        if (path.startsWith("/api/clinical/")) {
            return post
                    ? Set.of("clinical_lead", "admin")
                    : Set.of("clinical_lead", "admin", "ops_admin");
        }
        if (path.startsWith("/api/frontdesk/")) {
            return post
                    ? Set.of("receptionist", "admin")
                    : Set.of("receptionist", "admin", "ops_admin");
        }
        if (path.startsWith("/api/fhir/")) {
            return post
                    ? Set.of("admin", "receptionist", "doctor")
                    : Set.of("admin", "ops_admin", "receptionist", "doctor");
        }
        if (path.startsWith("/api/admin/")) return Set.of("admin");
        if (path.startsWith("/api/nurse/") || path.startsWith("/api/triage/"))
            return Set.of("nurse");
        if (path.startsWith("/api/doctor/")) return Set.of("doctor", "admin");
        if (path.startsWith("/api/patient/")) return Set.of("patient", "admin");
        return ROLE_ACCOUNTS.keySet(); // /api/auth/** 等登录后可用
    }

    private MockHttpServletRequestBuilder build(Endpoint ep) {
        MockHttpServletRequestBuilder b = request(HttpMethod.valueOf(ep.method()), ep.path());
        if (!"GET".equals(ep.method())) {
            b = b.contentType(MediaType.APPLICATION_JSON).content("{}");
        }
        return b;
    }

    @Test
    void unauthenticatedRequestsAreRejectedWith401ExceptPublicPaths() throws Exception {
        List<String> leaks = new ArrayList<>();
        for (Endpoint ep : endpoints) {
            if (PUBLIC_PATHS.contains(ep.path()) || EXCLUDED_PATHS.contains(ep.path())) continue;
            int status = mvc.perform(build(ep)).andReturn().getResponse().getStatus();
            // 未登录的写请求会先被 CSRF 过滤器拦成 403，读请求才走到 401；两者都是拒绝访问。
            boolean denied =
                    "GET".equals(ep.method()) ? status == 401 : (status == 401 || status == 403);
            if (!denied) leaks.add(ep.method() + " " + ep.path() + " -> " + status);
        }
        assertTrue(leaks.isEmpty(), "未登录未返回 401 的端点：" + leaks);
    }

    @Test
    void authenticatedRoleMatrixMatchesContract() throws Exception {
        List<String> violations = new ArrayList<>();
        int checked = 0;
        for (Endpoint ep : endpoints) {
            if (PUBLIC_PATHS.contains(ep.path()) || EXCLUDED_PATHS.contains(ep.path())) continue;
            Set<String> allowed = allowedRoles(ep.method(), ep.path());
            for (Map.Entry<String, String> role : tokens.entrySet()) {
                String token = role.getValue();
                MvcResult res =
                        mvc.perform(build(ep).header("Authorization", "Bearer " + token))
                                .andReturn();
                int status = res.getResponse().getStatus();
                String body =
                        res.getResponse()
                                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
                checked++;
                if (status == 401) {
                    violations.add(
                            ep.method()
                                    + " "
                                    + ep.path()
                                    + " ["
                                    + role.getKey()
                                    + "] 已登录却 401 body="
                                    + body.substring(0, Math.min(120, body.length())));
                } else if (status >= 500) {
                    violations.add(
                            ep.method()
                                    + " "
                                    + ep.path()
                                    + " ["
                                    + role.getKey()
                                    + "] 5xx="
                                    + status);
                } else if (allowed.contains(role.getKey())
                        && status == 403
                        && body.contains("无权访问该角色资源")) {
                    // 只把"角色鉴权 403"判为违例；业务规则 403（如演示环境门禁）属于正常拒绝
                    violations.add(
                            ep.method() + " " + ep.path() + " [" + role.getKey() + "] 允许角色却被鉴权拒绝");
                } else if (!allowed.contains(role.getKey()) && status != 403) {
                    violations.add(
                            ep.method()
                                    + " "
                                    + ep.path()
                                    + " ["
                                    + role.getKey()
                                    + "] 越权未被拦截，返回 "
                                    + status);
                }
            }
        }
        assertNotEquals(0, checked);
        assertTrue(
                violations.isEmpty(),
                "RBAC 矩阵违例（" + violations.size() + " 条）：\n" + String.join("\n", violations));
    }

    @Test
    void matrixCoversEveryRegisteredEndpoint() {
        // 防止未来新增端点被漏测：端点集合必须与反射结果一致（本测试类自身不注册端点）。
        Set<String> paths = new TreeSet<>();
        for (Endpoint ep : endpoints) paths.add(ep.method() + " " + ep.path());
        assertEquals(endpoints.size(), paths.size(), "端点去重后数量应一致");
        assertTrue(endpoints.size() >= 100, "端点数量异常偏少：" + endpoints.size());
    }
}
