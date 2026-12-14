package com.hospital.v2.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Small in-process fixed-window limiter for the bundled deployment.
 * A multi-instance deployment should move the same key/window contract to Redis.
 */
@Component
public final class RequestRateLimitFilter extends OncePerRequestFilter {
    private final Map<String, Window> windows = new ConcurrentHashMap<>();
    private final Clock clock;
    private final boolean enabled;
    private final boolean trustForwardedFor;

    @Autowired
    public RequestRateLimitFilter(
            @Value("${hospital.security.rate-limit.enabled:true}") boolean enabled,
            @Value("${hospital.trust-forwarded-for:false}") boolean trustForwardedFor) {
        this(Clock.systemUTC(), enabled, trustForwardedFor);
    }

    RequestRateLimitFilter(Clock clock) { this(clock, true, false); }

    RequestRateLimitFilter(Clock clock, boolean enabled) { this(clock, enabled, false); }

    RequestRateLimitFilter(Clock clock, boolean enabled, boolean trustForwardedFor) {
        this.clock = clock;
        this.enabled = enabled;
        this.trustForwardedFor = trustForwardedFor;
    }

    /**
     * 限流键的客户端 IP。默认不信任 X-Forwarded-For（直连部署时该头可伪造，
     * 信任它等于允许攻击者轮换键绕过限流）；仅当部署在可信反向代理之后且
     * 显式开启 hospital.trust-forwarded-for 时，才取链上首个 IP。
     */
    String clientIp(HttpServletRequest request) {
        if (trustForwardedFor) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null) {
                String first = forwarded.split(",", 2)[0].trim();
                // 只接受形似 IP 的短 token，异常值回退 remoteAddr，避免键空间被放大。
                if (!first.isEmpty() && first.length() <= 45
                        && first.chars().noneMatch(c -> Character.isWhitespace(c) || Character.isISOControl(c))) {
                    return first;
                }
            }
        }
        return request.getRemoteAddr();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!enabled) {
            chain.doFilter(request, response);
            return;
        }
        Policy policy = policy(request.getRequestURI());
        if (policy == null) {
            chain.doFilter(request, response);
            return;
        }
        long now = clock.millis();
        long bucket = now / 60_000L;
        String key = clientIp(request) + "|" + policy.name + "|" + bucket;
        Window window = windows.computeIfAbsent(key, ignored -> new Window(bucket));
        int count = window.count.incrementAndGet();
        if (count > policy.limit) {
            response.setStatus(429);
            response.setCharacterEncoding("UTF-8");
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setHeader("Retry-After", String.valueOf(60 - ((now / 1000L) % 60L)));
            response.getWriter().write("{\"code\":429,\"msg\":\"请求过于频繁，请稍后再试\"}");
            if (windows.size() > 10_000) cleanup(bucket);
            return;
        }
        if (windows.size() > 10_000) cleanup(bucket);
        chain.doFilter(request, response);
    }

    private Policy policy(String uri) {
        if (uri.endsWith("/api/auth/login")) return new Policy("login", 30);
        if (uri.endsWith("/api/auth/register")) return new Policy("register", 5);
        if (uri.endsWith("/api/auth/refresh")) return new Policy("refresh", 30);
        if (uri.endsWith("/api/patient/chat") || uri.endsWith("/api/patient/triage")) {
            return new Policy("ai", 20);
        }
        if (uri.startsWith("/v2/api/")) return new Policy("api", 120);
        return null;
    }

    private void cleanup(long currentBucket) {
        windows.entrySet().removeIf(entry -> entry.getValue().bucket < currentBucket - 1);
    }

    private record Policy(String name, int limit) {}
    private static final class Window {
        private final long bucket;
        private final java.util.concurrent.atomic.AtomicInteger count = new java.util.concurrent.atomic.AtomicInteger();

        private Window(long bucket) { this.bucket = bucket; }
    }
}
