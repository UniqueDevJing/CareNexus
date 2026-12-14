package com.hospital.v2.security;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

@Configuration
public class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }

    @Bean
    SecurityFilterChain security(HttpSecurity http, JwtAuthFilter jwt, RequestRateLimitFilter rateLimit) throws Exception {
        CsrfTokenRequestAttributeHandler csrfHandler = new CsrfTokenRequestAttributeHandler();
        csrfHandler.setCsrfRequestAttributeName(null);
        CookieCsrfTokenRepository csrfRepository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        // 前端页面在 /CareNexus 下，cookie 路径须为 / 才能被 document.cookie 读取回送。
        csrfRepository.setCookiePath("/");
        return http
                // Cookie 认证启用双提交 CSRF：前端从 XSRF-TOKEN cookie 读值并回送 X-XSRF-TOKEN 头。
                // Bearer 头认证不依赖环境凭据、登录/注册为认证前 JSON 请求，均豁免；其余写请求（含 refresh/logout）必须带 token。
                .csrf(c -> c.csrfTokenRepository(csrfRepository)
                        .csrfTokenRequestHandler(csrfHandler)
                        .ignoringRequestMatchers(req -> {
                            String auth = req.getHeader("Authorization");
                            if (auth != null && auth.startsWith("Bearer ")) return true;
                            String path = req.getRequestURI();
                            return path.endsWith("/api/auth/login") || path.endsWith("/api/auth/register")
                                    || path.endsWith("/api/health");
                        }))
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .dispatcherTypeMatchers(DispatcherType.ASYNC, DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers("/api/auth/login", "/api/auth/register", "/api/auth/refresh", "/api/auth/csrf").permitAll()
                        .requestMatchers("/api/health").permitAll()
                        // Actuator health 只读放行（冒烟/探活，不显示细节）；info 仍需登录。
                        .requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()
                        // OPS_ADMIN 只读运营：写端点（评测、排班、临床知识、HIS 同步）一律拒绝，ADMIN 不受影响。
                        .requestMatchers(HttpMethod.POST, "/api/ops/**").hasRole("ADMIN")
                        .requestMatchers("/api/ops/**").hasAnyRole("ADMIN", "OPS_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/clinical/**").hasAnyRole("CLINICAL_LEAD", "ADMIN")
                        .requestMatchers("/api/clinical/**").hasAnyRole("CLINICAL_LEAD", "ADMIN", "OPS_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/frontdesk/**").hasAnyRole("RECEPTIONIST", "ADMIN")
                        .requestMatchers("/api/frontdesk/**").hasAnyRole("RECEPTIONIST", "ADMIN", "OPS_ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/fhir/**").hasAnyRole("ADMIN", "RECEPTIONIST", "DOCTOR")
                        .requestMatchers("/api/fhir/**").hasAnyRole("ADMIN", "OPS_ADMIN", "RECEPTIONIST", "DOCTOR")
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/nurse/**", "/api/triage/**").hasAnyRole("NURSE", "TRIAGE_NURSE")
                        .requestMatchers("/api/doctor/**").hasAnyRole("DOCTOR", "ADMIN")
                        .requestMatchers("/api/patient/**").hasAnyRole("PATIENT", "ADMIN")
                        .anyRequest().authenticated())
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) -> write(res, 401, "未登录或登录已过期"))
                        .accessDeniedHandler((req, res, ex) -> write(res, 403, "无权访问该角色资源")))
                .addFilterBefore(rateLimit, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwt, UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    private static void write(HttpServletResponse res, int code, String msg) throws java.io.IOException {
        res.setStatus(code);
        res.setCharacterEncoding("UTF-8");
        res.setContentType("application/json;charset=UTF-8");
        res.getWriter().write("{\"code\":" + code + ",\"msg\":\"" + msg + "\"}");
    }
}
