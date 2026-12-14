package com.hospital.v2.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RequestRateLimitFilterTest {
    @Test
    void login_is_limited_per_ip_and_window() throws Exception {
        RequestRateLimitFilter filter = new RequestRateLimitFilter(
                Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC));
        FilterChain chain = (request, response) -> response.getWriter().write("ok");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/v2/api/auth/login");
        request.setRemoteAddr("10.0.0.7");
        for (int i = 0; i < 30; i++) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(request, response, chain);
            assertEquals(200, response.getStatus());
        }
        MockHttpServletResponse limited = new MockHttpServletResponse();
        filter.doFilter(request, limited, chain);
        assertEquals(429, limited.getStatus());
        assertTrue(limited.getContentAsString().contains("请求过于频繁"));
    }

    @Test
    void forwarded_for_is_ignored_by_default_so_spoofing_cannot_rotate_keys() throws Exception {
        // 默认 trust-forwarded-for=false：伪造 X-Forwarded-For 不改变限流键（仍按 remoteAddr）。
        RequestRateLimitFilter filter = new RequestRateLimitFilter(
                Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC), true, false);
        FilterChain chain = (request, response) -> response.getWriter().write("ok");
        for (int i = 0; i < 30; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/v2/api/auth/login");
            request.setRemoteAddr("10.0.0.7");
            request.addHeader("X-Forwarded-For", "203.0.113." + i);
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(request, response, chain);
            assertEquals(200, response.getStatus());
        }
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/v2/api/auth/login");
        request.setRemoteAddr("10.0.0.7");
        request.addHeader("X-Forwarded-For", "203.0.113.250");
        MockHttpServletResponse limited = new MockHttpServletResponse();
        filter.doFilter(request, limited, chain);
        assertEquals(429, limited.getStatus());
    }

    @Test
    void forwarded_for_first_ip_is_the_key_when_trust_is_enabled() throws Exception {
        // 开启信任（可信反代之后）：按 X-Forwarded-For 首个 IP 分桶，remoteAddr 相同也不互扰。
        RequestRateLimitFilter filter = new RequestRateLimitFilter(
                Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC), true, true);
        FilterChain chain = (request, response) -> response.getWriter().write("ok");
        for (int i = 0; i < 30; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/v2/api/auth/login");
            request.setRemoteAddr("10.0.0.7");
            request.addHeader("X-Forwarded-For", "198.51.100.9, 10.0.0.7");
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(request, response, chain);
            assertEquals(200, response.getStatus());
        }
        MockHttpServletRequest sameClient = new MockHttpServletRequest("POST", "/v2/api/auth/login");
        sameClient.setRemoteAddr("10.0.0.8");
        sameClient.addHeader("X-Forwarded-For", "198.51.100.9");
        MockHttpServletResponse limited = new MockHttpServletResponse();
        filter.doFilter(sameClient, limited, chain);
        assertEquals(429, limited.getStatus());

        MockHttpServletRequest otherClient = new MockHttpServletRequest("POST", "/v2/api/auth/login");
        otherClient.setRemoteAddr("10.0.0.7");
        otherClient.addHeader("X-Forwarded-For", "198.51.100.10");
        MockHttpServletResponse allowed = new MockHttpServletResponse();
        filter.doFilter(otherClient, allowed, chain);
        assertEquals(200, allowed.getStatus());
    }

    @Test
    void disabled_mode_is_explicitly_available_for_isolated_browser_e2e() throws Exception {
        RequestRateLimitFilter filter = new RequestRateLimitFilter(
                Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC), false);
        FilterChain chain = (request, response) -> response.getWriter().write("ok");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/v2/api/auth/login");
        request.setRemoteAddr("10.0.0.7");
        for (int i = 0; i < 12; i++) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(request, response, chain);
            assertEquals(200, response.getStatus());
        }
    }
}
