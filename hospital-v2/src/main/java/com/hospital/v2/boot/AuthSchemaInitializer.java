package com.hospital.v2.boot;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 为已有安装补齐 P1 安全批次的表与列：refresh 轮换存储、临时密码强制改密标记、
 * 知识文档上传者。生产 profile 不执行 schema.sql，因此这里必须幂等。
 */
@Component
@Order(4)
public final class AuthSchemaInitializer implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public AuthSchemaInitializer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        jdbc.execute("CREATE TABLE IF NOT EXISTS refresh_token ("
                + "id BIGINT NOT NULL AUTO_INCREMENT, user_id BIGINT NOT NULL, "
                + "jti_hash VARCHAR(64) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE', "
                + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, consumed_time DATETIME, "
                + "PRIMARY KEY (id), UNIQUE KEY uk_refresh_jti (jti_hash), "
                + "KEY idx_refresh_user_status (user_id, status)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        addColumnIfMissing("user_account", "must_change_password", "TINYINT NOT NULL DEFAULT 0");
        addColumnIfMissing("knowledge_doc", "uploaded_by", "VARCHAR(64)");
    }

    private void addColumnIfMissing(String table, String column, String definition) {
        try {
            jdbc.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
        } catch (org.springframework.jdbc.BadSqlGrammarException alreadyExists) {
            // Existing installations already contain the column.
        }
    }
}
