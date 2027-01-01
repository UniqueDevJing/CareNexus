package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.SensitiveDataCrypto;
import com.hospital.v2.security.TokenService;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;

class AuthControllerLockoutTest {

    @Test
    void fiveConsecutiveFailuresLockAccountWithoutBlockingOthers() {
        Db db = mock(Db.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        TokenService tokens = mock(TokenService.class);
        SensitiveDataCrypto crypto = mock(SensitiveDataCrypto.class);

        when(db.queryOne(contains("FROM user_account WHERE username=:u"), anyMap()))
                .thenAnswer(
                        inv -> {
                            Map<String, Object> args = inv.getArgument(1);
                            String u = String.valueOf(args.get("u"));
                            if ("locked_user".equals(u)) {
                                return Map.of(
                                        "id", 10L,
                                        "username", "locked_user",
                                        "password", "hash-1",
                                        "real_name", "测试用户",
                                        "role", "patient",
                                        "token_version", 1,
                                        "must_change_password", 0);
                            }
                            return Map.of(
                                    "id", 11L,
                                    "username", "other_user",
                                    "password", "hash-2",
                                    "real_name", "其他用户",
                                    "role", "patient",
                                    "token_version", 1,
                                    "must_change_password", 0);
                        });
        when(passwords.matches("wrong", "hash-1")).thenReturn(false);
        when(passwords.matches("correct", "hash-1")).thenReturn(true);
        when(passwords.matches("correct", "hash-2")).thenReturn(true);
        when(tokens.issue(any(), anyInt())).thenReturn("jwt-token");
        when(tokens.issueRefresh(any(), anyInt(), any())).thenReturn("refresh-token");
        when(crypto.sha256(any())).thenReturn("jti-hash");

        AuthController controller = new AuthController(db, passwords, tokens, crypto, false, 8, 30);

        for (int i = 0; i < 5; i++) {
            BizException ex =
                    assertThrows(
                            BizException.class,
                            () ->
                                    controller.login(
                                            Map.of("username", "locked_user", "password", "wrong"),
                                            new MockHttpServletResponse()));
            assertEquals("用户名或密码错误", ex.getMessage());
        }

        // 第 6 次即使密码正确也必须被临时锁定拦截
        BizException locked =
                assertThrows(
                        BizException.class,
                        () ->
                                controller.login(
                                        Map.of("username", "locked_user", "password", "correct"),
                                        new MockHttpServletResponse()));
        assertTrue(locked.getMessage().contains("5 分钟"));

        // 其他账号不受影响
        assertDoesNotThrow(
                () ->
                        controller.login(
                                Map.of("username", "other_user", "password", "correct"),
                                new MockHttpServletResponse()));
    }

    private static AuthController controllerWithClock(Db db, long[] now) {
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        TokenService tokens = mock(TokenService.class);
        SensitiveDataCrypto crypto = mock(SensitiveDataCrypto.class);
        when(passwords.matches("wrong", "hash-1")).thenReturn(false);
        when(passwords.matches("correct", "hash-1")).thenReturn(true);
        when(tokens.issue(any(), anyInt())).thenReturn("jwt-token");
        when(tokens.issueRefresh(any(), anyInt(), any())).thenReturn("refresh-token");
        when(crypto.sha256(any())).thenReturn("jti-hash");
        AuthController controller = new AuthController(db, passwords, tokens, crypto, false, 8, 30);
        controller.setClockForTest(() -> now[0]);
        return controller;
    }

    private static Db singleUserDb() {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM user_account WHERE username=:u"), anyMap()))
                .thenAnswer(
                        inv ->
                                Map.of(
                                        "id", 10L,
                                        "username", "locked_user",
                                        "password", "hash-1",
                                        "real_name", "测试用户",
                                        "role", "patient",
                                        "token_version", 1,
                                        "must_change_password", 0));
        return db;
    }

    private static void failTimes(AuthController controller, String user, int times) {
        for (int i = 0; i < times; i++) {
            assertThrows(
                    BizException.class,
                    () ->
                            controller.login(
                                    Map.of("username", user, "password", "wrong"),
                                    new MockHttpServletResponse()));
        }
    }

    @Test
    void failuresOutsideTheWindowDecayInsteadOfAccumulatingForever() {
        long[] now = {1_000_000L};
        AuthController controller = controllerWithClock(singleUserDb(), now);

        failTimes(controller, "locked_user", 4);
        // 11 分钟后（超出 10 分钟计数窗口）再失败一次：旧计数作废，不应直接锁定
        now[0] += 11 * 60_000L;
        failTimes(controller, "locked_user", 1);
        assertDoesNotThrow(
                () ->
                        controller.login(
                                Map.of("username", "locked_user", "password", "correct"),
                                new MockHttpServletResponse()));

        // 同一窗口内再连续失败 5 次才会锁定
        failTimes(controller, "locked_user", 5);
        BizException locked =
                assertThrows(
                        BizException.class,
                        () ->
                                controller.login(
                                        Map.of("username", "locked_user", "password", "correct"),
                                        new MockHttpServletResponse()));
        assertTrue(locked.getMessage().contains("5 分钟"));
    }

    @Test
    void lockExpiresAfterLockoutDuration() {
        long[] now = {2_000_000L};
        AuthController controller = controllerWithClock(singleUserDb(), now);

        failTimes(controller, "locked_user", 5);
        now[0] += 5 * 60_000L + 1;
        assertDoesNotThrow(
                () ->
                        controller.login(
                                Map.of("username", "locked_user", "password", "correct"),
                                new MockHttpServletResponse()));
    }

    @Test
    void trackedFailureKeysStayBoundedUnderSpreadUsernames() {
        long[] now = {3_000_000L};
        AuthController controller = controllerWithClock(singleUserDb(), now);

        // 各试一次、互不重复的用户名：旧实现只清"已过期锁定"，表会无界增长
        for (int i = 0; i < 2600; i++) {
            failTimes(controller, "spread_user_" + i, 1);
        }
        assertTrue(
                controller.trackedFailureKeys() <= 2048,
                "计数表必须有界，实际=" + controller.trackedFailureKeys());
    }
}
