package com.hospital.v2.controller;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.SensitiveDataCrypto;
import com.hospital.v2.security.TokenService;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * P2：登录枚举时序——账号不存在时也必须执行一次完整的 BCrypt matches（dummy 哈希），
 * 与“账号存在但密码错误”路径耗时一致，且错误口径相同。
 */
class AuthLoginTimingTest {

    /** 记录 matches 调用与目标哈希的计数编码器（底层仍为真实 BCrypt）。 */
    private static final class CountingEncoder implements PasswordEncoder {
        private final BCryptPasswordEncoder delegate = new BCryptPasswordEncoder();
        final List<String> matchedHashes = new ArrayList<>();

        @Override public String encode(CharSequence raw) { return delegate.encode(raw); }

        @Override public boolean matches(CharSequence raw, String encoded) {
            matchedHashes.add(encoded);
            return delegate.matches(raw, encoded);
        }
    }

    private AuthController controller(Db db, PasswordEncoder encoder) {
        return new AuthController(db, encoder, mock(TokenService.class),
                mock(SensitiveDataCrypto.class), false, 8, 30);
    }

    @Test
    void unknownUserStillRunsBcryptMatchesAgainstDummyHash() {
        Db db = mock(Db.class);
        when(db.queryOne(anyString(), anyMap())).thenReturn(null);
        CountingEncoder encoder = new CountingEncoder();

        BizException e = assertThrows(BizException.class, () -> controller(db, encoder).login(
                Map.of("username", "no-such-user", "password", "whatever123"),
                mock(HttpServletResponse.class)));

        assertEquals("用户名或密码错误", e.getMessage());
        assertEquals(1, encoder.matchedHashes.size(), "不存在账号也必须做一次 BCrypt 校验");
        assertEquals(AuthController.DUMMY_PASSWORD_HASH, encoder.matchedHashes.get(0));
        assertTrue(AuthController.DUMMY_PASSWORD_HASH.startsWith("$2a$10$"),
                "dummy 哈希 cost 须与默认编码器一致，否则时序仍可区分");
    }

    @Test
    void wrongPasswordRunsExactlyOneBcryptMatches() {
        Db db = mock(Db.class);
        String realHash = new BCryptPasswordEncoder().encode("correct-password");
        when(db.queryOne(anyString(), anyMap())).thenReturn(Map.of(
                "id", 1L, "username", "patient", "password", realHash,
                "real_name", "张小明", "role", "patient", "token_version", 0,
                "must_change_password", 0));
        CountingEncoder encoder = new CountingEncoder();

        BizException e = assertThrows(BizException.class, () -> controller(db, encoder).login(
                Map.of("username", "patient", "password", "wrong-password"),
                mock(HttpServletResponse.class)));

        assertEquals("用户名或密码错误", e.getMessage());
        assertEquals(List.of(realHash), encoder.matchedHashes);
    }
}
