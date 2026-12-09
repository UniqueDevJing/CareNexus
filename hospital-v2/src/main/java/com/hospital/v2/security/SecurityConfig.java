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

@Configuration
public class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }

    @Bean
    SecurityFilterChain security(HttpSecurity http, JwtAuthFilter jwt, RequestRateLimitFilter rateLimit) throws Exception {
        return http.csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .dispatcherTypeMatchers(DispatcherType.ASYNC, DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers("/api/auth/login", "/api/auth/register", "/api/auth/refresh").permitAll()
                        .requestMatchers("/api/health").permitAll()
                        // 运营角色只允许访问只读 /api/ops；模型、规则、排班、退款等写操作必须由 ADMIN 执行。
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/ops/**").hasAnyRole("ADMIN", "OPS_ADMIN")
                        .requestMatchers("/api/fhir/**").hasAnyRole("ADMIN", "OPS_ADMIN", "RECEPTIONIST", "DOCTOR")
                        .requestMatchers("/api/nurse/**", "/api/triage/**").hasAnyRole("NURSE", "TRIAGE_NURSE")
                        .requestMatchers("/api/frontdesk/**").hasAnyRole("RECEPTIONIST", "ADMIN", "OPS_ADMIN")
                        .requestMatchers("/api/clinical/**").hasAnyRole("CLINICAL_LEAD", "ADMIN", "OPS_ADMIN")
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
