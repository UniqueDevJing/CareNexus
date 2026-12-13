package com.hospital.v2.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ProductionConfigValidatorTest {
    /** 独立的测试用 32 字节 AES key（非 application.yml 公开的本地演示默认值）。 */
    private static final String AES_KEY = "Y2FyZW5leHVzLXByb2QtdGVzdC1rZXktMzJieXRlISE=";
    private static final String JWT = "a-production-jwt-secret-with-more-than-32-bytes";
    private static final String LLM_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";

    /** 真实生产姿态的合法基线：HTTPS Cookie、无演示/种子、真实模型。 */
    private static ProductionConfigValidator production(boolean demoMode, boolean cookieSecure,
                                                        boolean seedDemoData, boolean seedDemoSchedules,
                                                        String aesKey) {
        return new ProductionConfigValidator(
                JWT, aesKey, "real", "sk-production-key", LLM_URL,
                false, "production", demoMode, cookieSecure, seedDemoData, seedDemoSchedules);
    }

    /** validation 隔离演示姿态：允许 demo/种子/HTTP Cookie/Mock/本地 AES 默认值。 */
    private static ProductionConfigValidator validation() {
        return new ProductionConfigValidator(
                "a-validation-jwt-secret-with-more-than-32-bytes",
                ProductionConfigValidator.KNOWN_LOCAL_AES_KEY,
                "mock", "validation-not-a-real-key", "http://llm-mock/v1",
                true, "validation",
                true, false, true, true);
    }

    @Test
    void accepts_explicit_production_provider_configuration() {
        assertDoesNotThrow(() -> production(false, true, false, false, AES_KEY));
    }

    @Test
    void rejects_placeholder_or_mock_provider_configuration() {
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                "replace-with-a-long-random-secret",
                AES_KEY, "real", "sk-production-key", LLM_URL,
                false, "production", false, true, false, false));
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                JWT, AES_KEY, "mock", "sk-production-key", LLM_URL,
                false, "production", false, true, false, false));
    }

    @Test
    void rejects_non_https_provider_endpoint() {
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                JWT, AES_KEY, "real", "sk-production-key", "http://llm.internal/v1",
                false, "production", false, true, false, false));
    }

    @Test
    void allows_mock_only_in_explicit_validation_environment() {
        assertDoesNotThrow(ProductionConfigValidatorTest::validation);
    }

    @Test
    void rejects_demo_mode_in_production_but_allows_in_validation() {
        assertThrows(IllegalStateException.class,
                () -> production(true, true, false, false, AES_KEY));
        assertDoesNotThrow(ProductionConfigValidatorTest::validation);
    }

    @Test
    void rejects_insecure_cookie_seed_data_and_seed_schedules_in_production() {
        assertThrows(IllegalStateException.class,
                () -> production(false, false, false, false, AES_KEY));
        assertThrows(IllegalStateException.class,
                () -> production(false, true, true, false, AES_KEY));
        assertThrows(IllegalStateException.class,
                () -> production(false, true, false, true, AES_KEY));
    }

    @Test
    void rejects_known_local_aes_key_in_production_but_allows_in_validation() {
        assertThrows(IllegalStateException.class,
                () -> production(false, true, false, false,
                        ProductionConfigValidator.KNOWN_LOCAL_AES_KEY));
        assertDoesNotThrow(ProductionConfigValidatorTest::validation);
    }

    @Test
    void validation_allows_demo_seeds_and_http_cookie() {
        // 当前公网演示即此姿态（validation + demo-mode + HTTP）：不得启动失败。
        assertDoesNotThrow(ProductionConfigValidatorTest::validation);
    }
}
