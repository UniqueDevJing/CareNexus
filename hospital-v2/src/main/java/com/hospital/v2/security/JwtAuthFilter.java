package com.hospital.v2.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    private final TokenService jwtVerifier;
    private final com.hospital.v2.dao.Db db;

    public JwtAuthFilter(TokenService jwtVerifier, com.hospital.v2.dao.Db db) {
        this.jwtVerifier = jwtVerifier;
        this.db = db;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String auth = req.getHeader("Authorization");
        String token =
                auth != null && auth.startsWith("Bearer ") ? auth.substring(7) : cookieToken(req);
        if (token != null && !token.isBlank()) {
            try {
                AuthPrincipal raw = jwtVerifier.verify(token);
                var row =
                        db.queryOne(
                                "SELECT token_version, must_change_password FROM user_account WHERE id=:id",
                                java.util.Map.of("id", raw.userId()));
                if (row == null) throw new IllegalArgumentException("账号不存在");
                int version =
                        row.get("token_version") instanceof Number n
                                ? n.intValue()
                                : Integer.parseInt(String.valueOf(row.get("token_version")));
                AuthPrincipal p = jwtVerifier.verify(token, version);
                if (isMustChangePassword(row.get("must_change_password"))
                        && !isPasswordChangeAllowed(req)) {
                    writePasswordChangeRequired(res);
                    return;
                }
                var authorities = new java.util.ArrayList<SimpleGrantedAuthority>();
                authorities.add(
                        new SimpleGrantedAuthority(
                                "ROLE_" + p.role().toUpperCase(java.util.Locale.ROOT)));
                if (RolePolicy.isKnown(p.role())) {
                    authorities.add(
                            new SimpleGrantedAuthority(
                                    "ROLE_"
                                            + RolePolicy.canonical(p.role())
                                                    .toUpperCase(java.util.Locale.ROOT)));
                }
                var a = new UsernamePasswordAuthenticationToken(p, null, authorities);
                SecurityContextHolder.getContext().setAuthentication(a);
            } catch (IllegalArgumentException ignored) {
                SecurityContextHolder.clearContext();
            }
        }
        chain.doFilter(req, res);
    }

    private boolean isMustChangePassword(Object value) {
        if (value instanceof Boolean b) return b;
        if (value instanceof Number n) return n.intValue() != 0;
        return "1".equals(String.valueOf(value)) || "true".equalsIgnoreCase(String.valueOf(value));
    }

    private boolean isPasswordChangeAllowed(HttpServletRequest req) {
        String path = req.getRequestURI();
        return "/api/auth/me".equals(path)
                || "/api/auth/change-password".equals(path)
                || "/api/auth/logout".equals(path)
                || "/api/auth/csrf".equals(path);
    }

    private void writePasswordChangeRequired(HttpServletResponse res) throws IOException {
        res.setStatus(403);
        res.setCharacterEncoding("UTF-8");
        res.setContentType("application/json;charset=UTF-8");
        res.getWriter().write("{\"code\":403,\"msg\":\"首次登录须先修改临时密码\"}");
    }

    private String cookieToken(HttpServletRequest req) {
        if (req.getCookies() == null) return null;
        for (var cookie : req.getCookies()) {
            if ("hospital_session".equals(cookie.getName())) return cookie.getValue();
        }
        return null;
    }
}
