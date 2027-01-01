package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.InputValidation;
import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.security.RolePolicy;
import com.hospital.v2.security.SensitiveDataCrypto;
import com.hospital.v2.security.TokenService;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    /**
     * 用户不存在时用于等时校验的预生成 BCrypt 哈希（随机口令，cost 与默认编码器一致）。 保证“账号不存在”与“密码错误”两条路径都执行一次完整的 BCrypt matches，
     * 消除可用于枚举账号的响应时序差；校验结果恒被丢弃。
     */
    static final String DUMMY_PASSWORD_HASH =
            "$2a$10$8VYlbEcdpcYwumfEzniACuT4SM/PN8ofpgajMtkhwX5isxohDOqcC";

    private final Db db;
    private final PasswordEncoder passwords;
    private final TokenService tokens;
    private final SensitiveDataCrypto crypto;
    private final boolean cookieSecure;
    private final long cookieMaxAgeSeconds;
    private final long refreshCookieMaxAgeSeconds;

    public AuthController(
            Db db,
            PasswordEncoder passwords,
            TokenService tokens,
            SensitiveDataCrypto crypto,
            @Value("${hospital.auth.cookie-secure:false}") boolean cookieSecure,
            @Value("${hospital.auth.token-hours:8}") long tokenHours,
            @Value("${hospital.auth.refresh-days:30}") long refreshDays) {
        this.db = db;
        this.passwords = passwords;
        this.tokens = tokens;
        this.crypto = crypto;
        this.cookieSecure = cookieSecure;
        this.cookieMaxAgeSeconds = Math.max(1, tokenHours) * 3600;
        this.refreshCookieMaxAgeSeconds = Math.max(1, refreshDays) * 86400;
    }

    private static final int MAX_FAILED_ATTEMPTS = 5;
    private static final long LOCKOUT_DURATION_MS = 5 * 60_000L;

    /** 失败计数窗口：超过该窗口未再失败，之前的失败次数不再累计。 */
    private static final long ATTEMPT_WINDOW_MS = 10 * 60_000L;

    private static final int MAX_TRACKED_ACCOUNTS = 2048;

    private record FailedLoginState(int attempts, long lastAttemptMs, long lockedUntilMs) {}

    private final ConcurrentHashMap<String, FailedLoginState> failedLogins =
            new ConcurrentHashMap<>();

    /** 可注入时钟，便于测试窗口衰减与锁定过期，避免依赖真实等待。 */
    private java.util.function.LongSupplier clock = System::currentTimeMillis;

    void setClockForTest(java.util.function.LongSupplier clock) {
        this.clock = clock;
    }

    int trackedFailureKeys() {
        return failedLogins.size();
    }

    @PostMapping("/login")
    public Result<?> login(@RequestBody Map<String, Object> body, HttpServletResponse response) {
        String username = text(body.get("username"));
        String password = text(body.get("password"));
        // 超长凭据不查库、不进审计原文，但仍走 dummy 校验保持时序与错误口径一致。
        boolean oversized = username.length() > 64 || password.length() > 128;
        String lockKey = oversized || username.isBlank() ? null : username.toLowerCase(Locale.ROOT);
        long nowMs = clock.getAsLong();
        if (lockKey != null && isLocked(lockKey, nowMs)) {
            audit(username, "LOGIN_LOCKED", "account:" + username, "reason=too_many_failures");
            throw new BizException("登录失败次数过多，请 5 分钟后再试");
        }
        Map<String, Object> row =
                oversized
                        ? null
                        : db.queryOne(
                                "SELECT id,username,password,real_name,role,token_version,must_change_password FROM user_account WHERE username=:u",
                                Map.of("u", username));
        // 账号不存在（含超长）时对 dummy 哈希做等时 BCrypt 校验，防时序枚举。
        String storedHash = row == null ? DUMMY_PASSWORD_HASH : String.valueOf(row.get("password"));
        boolean passwordMatches = passwords.matches(password, storedHash);
        if (row == null || !passwordMatches) {
            if (lockKey != null) recordLoginFailure(lockKey, nowMs);
            String auditName = username.isBlank() || oversized ? "anonymous" : username;
            audit(auditName, "LOGIN_FAILED", "account:" + auditName, "reason=invalid_credentials");
            throw new BizException("用户名或密码错误");
        }
        if (lockKey != null) failedLogins.remove(lockKey);
        AuthPrincipal p =
                new AuthPrincipal(
                        ((Number) row.get("id")).longValue(),
                        username,
                        String.valueOf(row.get("role")));
        int tokenVersion = number(row.get("token_version"));
        Map<String, Object> out =
                response(
                        p,
                        String.valueOf(row.get("real_name")),
                        number(row.get("must_change_password")) == 1);
        setSessionCookie(response, tokens.issue(p, tokenVersion));
        setRefreshCookie(response, issueRefresh(p, tokenVersion));
        audit(username, "LOGIN_SUCCESS", "account:" + p.userId(), "role=" + p.role());
        return Result.ok(out);
    }

    @PostMapping("/register")
    @Transactional
    public Result<?> register(@RequestBody Map<String, Object> body, HttpServletResponse response) {
        String username = text(body.get("username"));
        String password = text(body.get("password"));
        String name = text(body.get("name"));
        if (!username.matches("[A-Za-z0-9_]{4,32}"))
            throw new BizException("用户名需为 4-32 位字母、数字或下划线");
        int passwordBytes = password.getBytes(StandardCharsets.UTF_8).length;
        if (password.length() < 8 || password.length() > 72 || passwordBytes > 72) {
            throw new BizException("密码需为 8-72 个字符且 UTF-8 字节数不超过 72");
        }
        if (name.isBlank() || name.length() > 32) throw new BizException("请填写有效姓名");
        // 手机号/身份证可选，但填写时必须格式正确，避免脏数据加密落库后无法纠正。
        InputValidation.optionalPhone(body.get("phone"));
        InputValidation.optionalIdCard(body.get("id_card"));
        InputValidation.maxLength("性别", body.get("gender"), 4);
        if (db.queryOne("SELECT id FROM user_account WHERE username=:u", Map.of("u", username))
                != null) {
            throw new BizException("用户名已存在");
        }
        Map<String, Object> u = new LinkedHashMap<>();
        u.put("username", username);
        u.put("password", passwords.encode(password));
        String phone = text(body.get("phone"));
        String idCard = text(body.get("id_card"));
        u.put("real_name", name);
        u.put("role", "patient");
        u.put("phone", crypto.encrypt(phone));
        u.put("id_card", crypto.encrypt(idCard));
        long uid;
        try {
            uid =
                    db.insert(
                            "INSERT INTO user_account(username,password,real_name,role,phone,id_card) "
                                    + "VALUES(:username,:password,:real_name,:role,:phone,:id_card)",
                            u);
            Map<String, Object> patient = new LinkedHashMap<>();
            patient.put("uid", uid);
            patient.put("name", name);
            patient.put("gender", text(body.get("gender")));
            patient.put("phone", crypto.encrypt(phone));
            patient.put("id_card", crypto.encrypt(idCard));
            patient.put("id_card_hash", crypto.sha256(idCard));
            Integer age = optionalInteger(body.get("age"));
            if (age != null && (age < 0 || age > 130)) throw new BizException("年龄需为 0-130 的整数");
            patient.put("age", age);
            db.insert(
                    "INSERT INTO patient_profile(user_id,name,gender,age,phone,id_card,id_card_hash) "
                            + "VALUES(:uid,:name,:gender,:age,:phone,:id_card,:id_card_hash)",
                    patient);
        } catch (DuplicateKeyException e) {
            throw new BizException("用户名已存在");
        }
        AuthPrincipal p = new AuthPrincipal(uid, username, "patient");
        Map<String, Object> out = response(p, name, false);
        // 注册成功即建立同一 HttpOnly 会话；响应体不返回 access token。
        setSessionCookie(response, tokens.issue(p, 0));
        setRefreshCookie(response, issueRefresh(p, 0));
        return Result.ok(out);
    }

    /** 供前端在登录前取得 XSRF-TOKEN cookie（双提交 CSRF）。 */
    @GetMapping("/csrf")
    public Result<?> csrf() {
        return Result.ok(Map.of("csrf", true));
    }

    @GetMapping("/me")
    public Result<?> me(@AuthenticationPrincipal AuthPrincipal p) {
        // 角色以库中当前值为准且不签发新 access token；降权后前端据此切换/拒绝工作台。
        Map<String, Object> row =
                db.queryOne(
                        "SELECT username, real_name, role, must_change_password FROM user_account WHERE id=:id",
                        Map.of("id", p.userId()));
        if (row == null) throw new BizException(401, "账号不存在或已失效");
        AuthPrincipal current =
                new AuthPrincipal(
                        p.userId(),
                        String.valueOf(row.get("username")),
                        String.valueOf(row.get("role")));
        return Result.ok(
                response(
                        current,
                        String.valueOf(row.get("real_name")),
                        number(row.get("must_change_password")) == 1));
    }

    /** 临时密码首次登录强制改密：校验旧密码后清标记并撤销旧令牌、签发新会话。 */
    @PostMapping("/change-password")
    public Result<?> changePassword(
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal AuthPrincipal p,
            HttpServletResponse response) {
        if (p == null) throw new BizException(401, "未登录或登录已过期");
        String current = text(body.get("currentPassword"));
        String next = text(body.get("newPassword"));
        int bytes = next.getBytes(StandardCharsets.UTF_8).length;
        if (next.length() < 8 || next.length() > 72 || bytes > 72) {
            throw new BizException("新密码需为 8-72 个字符且 UTF-8 字节数不超过 72");
        }
        Map<String, Object> row =
                db.queryOne(
                        "SELECT password, role, real_name FROM user_account WHERE id=:id",
                        Map.of("id", p.userId()));
        if (row == null || !passwords.matches(current, String.valueOf(row.get("password")))) {
            throw new BizException("当前密码不正确");
        }
        if (passwords.matches(next, String.valueOf(row.get("password")))) {
            throw new BizException("新密码不能与当前密码相同");
        }
        db.update(
                "UPDATE user_account SET password=:pw, must_change_password=0, token_version=token_version+1 WHERE id=:id",
                Map.of("pw", passwords.encode(next), "id", p.userId()));
        revokeAllRefresh(p.userId());
        Map<String, Object> fresh =
                db.queryOne(
                        "SELECT token_version FROM user_account WHERE id=:id",
                        Map.of("id", p.userId()));
        AuthPrincipal principal =
                new AuthPrincipal(p.userId(), p.username(), String.valueOf(row.get("role")));
        setSessionCookie(response, tokens.issue(principal, number(fresh.get("token_version"))));
        setRefreshCookie(response, issueRefresh(principal, number(fresh.get("token_version"))));
        audit(p.username(), "PASSWORD_CHANGED", "account:" + p.userId(), "must_change cleared");
        return Result.ok(response(principal, String.valueOf(row.get("real_name")), false));
    }

    @PostMapping("/logout")
    public Result<?> logout(
            HttpServletResponse response, @AuthenticationPrincipal AuthPrincipal principal) {
        if (principal != null) {
            db.update(
                    "UPDATE user_account SET token_version=token_version+1 WHERE id=:id",
                    Map.of("id", principal.userId()));
            revokeAllRefresh(principal.userId());
        }
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie("").maxAge(0).build().toString());
        response.addHeader(HttpHeaders.SET_COOKIE, refreshCookie("").maxAge(0).build().toString());
        return Result.ok();
    }

    /** 用 HttpOnly refresh cookie 换取短时 access cookie：单次轮换、重放撤销整户、角色重查。 */
    @PostMapping("/refresh")
    public Result<?> refresh(
            @CookieValue(value = "hospital_refresh", required = false) String refreshToken,
            HttpServletResponse response) {
        if (refreshToken == null || refreshToken.isBlank())
            throw new BizException(401, "刷新令牌不存在或已失效");
        AuthPrincipal claimed;
        String jti;
        try {
            claimed = tokens.verifyRefresh(refreshToken);
            jti = tokens.refreshId(refreshToken);
        } catch (IllegalArgumentException e) {
            throw new BizException(401, "刷新令牌不存在或已失效");
        }
        if (jti.isBlank()) throw new BizException(401, "刷新令牌不存在或已失效");
        Map<String, Object> stored =
                db.queryOne(
                        "SELECT user_id, status FROM refresh_token WHERE jti_hash=:h",
                        Map.of("h", crypto.sha256(jti)));
        if (stored == null) throw new BizException(401, "刷新令牌不存在或已失效");
        long userId = ((Number) stored.get("user_id")).longValue();
        if (!"ACTIVE".equals(String.valueOf(stored.get("status")))) {
            // 已消费/已撤销的 refresh 再次出现即重放：撤销该用户全部 refresh 并递增令牌版本。
            revokeAllRefresh(userId);
            db.update(
                    "UPDATE user_account SET token_version=token_version+1 WHERE id=:id",
                    Map.of("id", userId));
            audit(
                    claimed.username(),
                    "REFRESH_REPLAY",
                    "account:" + userId,
                    "all refresh tokens revoked");
            throw new BizException(401, "刷新令牌不存在或已失效");
        }
        Map<String, Object> account =
                db.queryOne(
                        "SELECT username, real_name, role, token_version, must_change_password FROM user_account WHERE id=:id",
                        Map.of("id", userId));
        if (account == null) throw new BizException(401, "账号不存在或已失效");
        int tokenVersion = number(account.get("token_version"));
        try {
            tokens.verifyRefresh(refreshToken, tokenVersion);
        } catch (IllegalArgumentException e) {
            throw new BizException(401, "刷新令牌不存在或已失效");
        }
        int consumed =
                db.update(
                        "UPDATE refresh_token SET status='CONSUMED', consumed_time=CURRENT_TIMESTAMP "
                                + "WHERE jti_hash=:h AND status='ACTIVE'",
                        Map.of("h", crypto.sha256(jti)));
        if (consumed == 0) throw new BizException(401, "刷新令牌不存在或已失效");
        // 角色以库中当前值为准，降权在刷新时即时生效。
        AuthPrincipal p =
                new AuthPrincipal(
                        userId,
                        String.valueOf(account.get("username")),
                        String.valueOf(account.get("role")));
        setSessionCookie(response, tokens.issue(p, tokenVersion));
        setRefreshCookie(response, issueRefresh(p, tokenVersion));
        Map<String, Object> out =
                response(
                        p,
                        String.valueOf(account.get("real_name")),
                        number(account.get("must_change_password")) == 1);
        out.put("expiresIn", cookieMaxAgeSeconds);
        return Result.ok(out);
    }

    /** 签发 refresh 并登记 jti 哈希，服务端可单次消费与整户撤销。 */
    private String issueRefresh(AuthPrincipal p, int tokenVersion) {
        String jti = java.util.UUID.randomUUID().toString();
        db.insert(
                "INSERT INTO refresh_token(user_id, jti_hash, status) VALUES (:uid,:h,'ACTIVE')",
                Map.of("uid", p.userId(), "h", crypto.sha256(jti)));
        return tokens.issueRefresh(p, tokenVersion, jti);
    }

    private void revokeAllRefresh(long userId) {
        db.update(
                "UPDATE refresh_token SET status='REVOKED' WHERE user_id=:id AND status='ACTIVE'",
                Map.of("id", userId));
    }

    private void setSessionCookie(HttpServletResponse response, String token) {
        response.addHeader(HttpHeaders.SET_COOKIE, sessionCookie(token).build().toString());
    }

    private void setRefreshCookie(HttpServletResponse response, String token) {
        response.addHeader(HttpHeaders.SET_COOKIE, refreshCookie(token).build().toString());
    }

    private ResponseCookie.ResponseCookieBuilder sessionCookie(String token) {
        return ResponseCookie.from("hospital_session", token)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/v2")
                .maxAge(token.isBlank() ? 0 : cookieMaxAgeSeconds);
    }

    private ResponseCookie.ResponseCookieBuilder refreshCookie(String token) {
        return ResponseCookie.from("hospital_refresh", token)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .path("/v2/api/auth")
                .maxAge(token.isBlank() ? 0 : refreshCookieMaxAgeSeconds);
    }

    private Map<String, Object> response(AuthPrincipal p, String name, boolean mustChangePassword) {
        Map<String, Object> out = new LinkedHashMap<>();
        // access token 只经 HttpOnly cookie 下发，响应体不返回。
        out.put("userId", p.userId());
        out.put("mustChangePassword", mustChangePassword);
        out.put("username", p.username());
        out.put("name", name);
        out.put("role", p.role());
        out.put("workspaceRole", RolePolicy.canonical(p.role()));
        out.put("capabilities", RolePolicy.capabilities(p.role()));
        out.put("expiresIn", cookieMaxAgeSeconds);
        return out;
    }

    private boolean isLocked(String key, long nowMs) {
        FailedLoginState state = failedLogins.get(key);
        if (state == null) return false;
        if (state.lockedUntilMs() > nowMs) return true;
        // 锁定已过期，或该条记录已滑出计数窗口：清理后重新计数。
        boolean lockExpired = state.lockedUntilMs() > 0 && state.lockedUntilMs() <= nowMs;
        boolean windowExpired = nowMs - state.lastAttemptMs() > ATTEMPT_WINDOW_MS;
        if (lockExpired || windowExpired) {
            failedLogins.remove(key, state);
        }
        return false;
    }

    private void recordLoginFailure(String key, long nowMs) {
        if (failedLogins.size() >= MAX_TRACKED_ACCOUNTS) pruneFailedLogins(nowMs);
        failedLogins.compute(
                key,
                (k, prev) -> {
                    int base;
                    if (prev == null) {
                        base = 0;
                    } else if (prev.lockedUntilMs() > 0 && prev.lockedUntilMs() <= nowMs) {
                        // 上一轮锁定已过期，重新计数
                        base = 0;
                    } else if (nowMs - prev.lastAttemptMs() > ATTEMPT_WINDOW_MS) {
                        // 超过计数窗口的旧失败不再累计
                        base = 0;
                    } else {
                        base = prev.attempts();
                    }
                    int next = base + 1;
                    long lockedUntil =
                            next >= MAX_FAILED_ATTEMPTS ? nowMs + LOCKOUT_DURATION_MS : 0L;
                    return new FailedLoginState(next, nowMs, lockedUntil);
                });
    }

    /**
     * 计数表达到上限时的淘汰：先清掉已过期/已出窗口的记录；若仍然超限，按最近一次失败时间淘汰最旧的一批，
     * 保证表大小有界（旧实现只清"已过期锁定"，对"各试一次"的分布式撞库不生效，表会无界增长）。
     */
    private void pruneFailedLogins(long nowMs) {
        failedLogins
                .entrySet()
                .removeIf(
                        e -> {
                            FailedLoginState st = e.getValue();
                            boolean lockExpired =
                                    st.lockedUntilMs() > 0 && st.lockedUntilMs() <= nowMs;
                            boolean windowExpired = nowMs - st.lastAttemptMs() > ATTEMPT_WINDOW_MS;
                            return lockExpired || windowExpired;
                        });
        int overflow = failedLogins.size() - (MAX_TRACKED_ACCOUNTS * 9 / 10);
        if (overflow <= 0) return;
        failedLogins.entrySet().stream()
                .sorted(java.util.Comparator.comparingLong(e -> e.getValue().lastAttemptMs()))
                .limit(overflow)
                .map(java.util.Map.Entry::getKey)
                .toList()
                .forEach(failedLogins::remove);
    }

    private String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private Integer optionalInteger(Object value) {
        if (value == null || text(value).isBlank()) return null;
        try {
            return Integer.valueOf(text(value));
        } catch (Exception e) {
            throw new BizException("年龄必须是 0-130 的整数");
        }
    }

    private int number(Object value) {
        if (value instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(String.valueOf(value));
        } catch (Exception e) {
            return 0;
        }
    }

    /** 登录审计只记录账号、角色和结果，不记录密码、token 或其他敏感凭据。 */
    private void audit(String operator, String action, String target, String detail) {
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of("operator", operator, "action", action, "target", target, "detail", detail));
    }
}
