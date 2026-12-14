package com.hospital.v2.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Spring Boot 4 默认 Jackson 3（tools.jackson），不再注册 Jackson 2 的 ObjectMapper bean；
 * 现有代码（TokenService/AdminController）仍注入 Jackson 2 ObjectMapper，故显式提供。
 */
@Configuration
public class JacksonConfig {

    @Bean
    public ObjectMapper objectMapper() {
        return new ObjectMapper();
    }
}
