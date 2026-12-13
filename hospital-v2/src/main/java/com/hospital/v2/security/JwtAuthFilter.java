package com.hospital.v2.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    private final TokenService tokens;
    private final com.hospital.v2.dao.Db db;

    public JwtAuthFilter(TokenService tokens, com.hospital.v2.dao.Db db) { this.tokens = tokens; this.db = db; }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String auth = req.getHeader("Authorization");
        String token = auth != null && auth.startsWith("Bearer ") ? auth.substring(7) : cookieToken(req);
        if (token != null && !token.isBlank()) {
            try {
                AuthPrincipal raw = tokens.verify(token);
                var row = db.queryOne("SELECT token_version FROM user_account WHERE id=:id", java.util.Map.of("id", raw.userId()));
                if (row == null) throw new IllegalArgumentException("账号不存在");
                int version = row.get("token_version") instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(row.get("token_version")));
                AuthPrincipal p = tokens.verify(token, version);
                var authorities = new java.util.ArrayList<SimpleGrantedAuthority>();
                authorities.add(new SimpleGrantedAuthority("ROLE_" + p.role().toUpperCase(java.util.Locale.ROOT)));
                if (RolePolicy.isKnown(p.role())) {
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + RolePolicy.canonical(p.role()).toUpperCase(java.util.Locale.ROOT)));
                }
                var a = new UsernamePasswordAuthenticationToken(p, null, authorities);
                SecurityContextHolder.getContext().setAuthentication(a);
            } catch (IllegalArgumentException ignored) {
                SecurityContextHolder.clearContext();
            }
        }
        chain.doFilter(req, res);
    }

    private String cookieToken(HttpServletRequest req) {
        if (req.getCookies() == null) return null;
        for (var cookie : req.getCookies()) {
            if ("hospital_session".equals(cookie.getName())) return cookie.getValue();
        }
        return null;
    }
}
