package com.hospital.v2.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.Base64;
import java.util.Locale;

/**
 * Fail-closed startup checks for the MySQL production profile.
 *
 * The local H2 profile intentionally has safe demo defaults. The MySQL profile
 * is different: starting with placeholder credentials or a silent mock provider
 * would make a deployment appear healthy while not being fit for clinical use.
 */
@Component
@Profile("mysql")
public final class ProductionConfigValidator {
    /** application.yml 中公开的本地 H2 演示 AES 默认值；非 validation 环境禁止使用。 */
    static final String KNOWN_LOCAL_AES_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";

    public ProductionConfigValidator(
            @Value("${hospital.auth.jwt-secret}") String jwtSecret,
            @Value("${hospital.crypto.aes-key}") String aesKey,
            @Value("${hospital.llm.mode:real}") String llmMode,
            @Value("${hospital.llm.api-key}") String llmApiKey,
            @Value("${hospital.llm.base-url}") String llmBaseUrl,
            @Value("${hospital.llm.allow-mock:false}") boolean allowMock,
            @Value("${hospital.environment:production}") String environment,
            @Value("${hospital.demo-mode:false}") boolean demoMode,
            @Value("${hospital.auth.cookie-secure:false}") boolean cookieSecure,
            @Value("${hospital.seed-demo-data:false}") boolean seedDemoData,
            @Value("${hospital.schedule.seed-demo:false}") boolean seedDemoSchedules) {
        boolean validation = "validation".equalsIgnoreCase(trim(environment));
        if (!validation) {
            // 真实生产姿态：演示/种子/不安全 Cookie/已知本地密钥一律 fail-closed。
            // validation 隔离演示（含当前公网演示入口）不受此组校验影响。
            if (demoMode) {
                throw new IllegalStateException("生产 MySQL profile 禁止开启 hospital.demo-mode（模拟充值/模拟支付）；"
                        + "仅明确标记为 validation 的隔离演示环境可开启");
            }
            if (!cookieSecure) {
                throw new IllegalStateException("生产 MySQL profile 要求 AUTH_COOKIE_SECURE=true（HTTPS 入口）；"
                        + "仅 validation 隔离演示环境可在 HTTP 下使用 false");
            }
            if (seedDemoData) {
                throw new IllegalStateException("生产 MySQL profile 禁止 HOSPITAL_SEED_DEMO_DATA=true（演示账号/合成数据种子）；"
                        + "仅 validation 隔离演示环境可开启");
            }
            if (seedDemoSchedules) {
                throw new IllegalStateException("生产 MySQL profile 禁止 HOSPITAL_SEED_DEMO_SCHEDULES=true（演示排班自愈）；"
                        + "仅 validation 隔离演示环境可开启，真实排班应来自医院排班系统");
            }
            if (KNOWN_LOCAL_AES_KEY.equals(trim(aesKey))) {
                throw new IllegalStateException("生产 CARENEXUS_AES_KEY 禁止使用 application.yml 中公开的本地演示默认值，"
                        + "必须注入独立随机生成的 Base64 32 字节密钥");
            }
        }
        requireSecret("AUTH_JWT_SECRET", jwtSecret, 32);
        requireIndependentAesKey(aesKey);

        if ("real".equalsIgnoreCase(trim(llmMode))) {
            requireSecret("LLM_API_KEY", llmApiKey, 1);
            try {
                URI uri = URI.create(trim(llmBaseUrl));
                if (!"https".equalsIgnoreCase(uri.getScheme())) {
                    throw new IllegalStateException("生产 LLM_BASE_URL 必须使用 HTTPS");
                }
            } catch (IllegalArgumentException e) {
                throw new IllegalStateException("生产 LLM_BASE_URL 不是合法 URL", e);
            }
        } else if (!(allowMock && validation)) {
            throw new IllegalStateException("生产 MySQL profile 只允许真实模型；Mock 仅能用于明确标记为 validation 的隔离环境");
        }
    }

    private static void requireSecret(String name, String value, int minLength) {
        String normalized = trim(value);
        String lower = normalized.toLowerCase(Locale.ROOT);
        if (normalized.length() < minLength || lower.matches(".*(replace[-_ ]?with|change[-_ ]?me|local[-_ ]?only|default).*")) {
            throw new IllegalStateException(name + " 未配置为生产随机值");
        }
    }

    private static void requireIndependentAesKey(String value) {
        try {
            byte[] decoded = Base64.getDecoder().decode(trim(value));
            if (decoded.length != 32) throw new IllegalArgumentException();
        } catch (Exception e) {
            throw new IllegalStateException("生产 CARENEXUS_AES_KEY 必须是独立的 Base64 32 字节 AES-256 密钥", e);
        }
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }
}
