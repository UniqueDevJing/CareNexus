package com.hospital.v2.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ProductionConfigValidatorTest {
    private static final String AES_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";

    @Test
    void accepts_explicit_production_provider_configuration() {
        assertDoesNotThrow(() -> new ProductionConfigValidator(
                "a-production-jwt-secret-with-more-than-32-bytes",
                AES_KEY,
                "real",
                "sk-production-key",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                false,
                "production"));
    }

    @Test
    void rejects_placeholder_or_mock_provider_configuration() {
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                "replace-with-a-long-random-secret",
                AES_KEY,
                "real",
                "sk-production-key",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                false,
                "production"));
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                "a-production-jwt-secret-with-more-than-32-bytes",
                AES_KEY,
                "mock",
                "sk-production-key",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
                false,
                "production"));
    }

    @Test
    void rejects_non_https_provider_endpoint() {
        assertThrows(IllegalStateException.class, () -> new ProductionConfigValidator(
                "a-production-jwt-secret-with-more-than-32-bytes",
                AES_KEY,
                "real",
                "sk-production-key",
                "http://llm.internal/v1",
                false,
                "production"));
    }

    @Test
    void allows_mock_only_in_explicit_validation_environment() {
        assertDoesNotThrow(() -> new ProductionConfigValidator(
                "a-validation-jwt-secret-with-more-than-32-bytes",
                AES_KEY,
                "mock",
                "validation-not-a-real-key",
                "http://llm-mock/v1",
                true,
                "validation"));
    }
}
