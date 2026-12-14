package com.hospital.v2.boot;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

/**
 * 生产事故回归：patient_profile.user_id 重复行曾使启动迁移抛 SQLException，
 * 后端反复重启全站 502。脏数据只应 WARN 并跳过唯一索引，不得阻断启动。
 */
@SpringBootTest(properties =
        "spring.datasource.url=jdbc:h2:mem:migration_dup_tolerance;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class MigrationDuplicateToleranceTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired TriageWorkflowMigration migration;

    @Test
    void duplicateOwnershipRowsDoNotBlockStartup() {
        try { jdbc.execute("DROP INDEX uk_patient_user"); } catch (Exception ignored) { }
        jdbc.update("INSERT INTO user_account(id,username,password,role) VALUES (987654,'dup-owner','x','patient')");
        jdbc.update("INSERT INTO patient_profile(user_id,name) VALUES (987654,'dup-a'),(987654,'dup-b')");
        try {
            assertDoesNotThrow(() -> migration.run(new DefaultApplicationArguments()));
        } finally {
            jdbc.update("DELETE FROM patient_profile WHERE user_id=987654");
            jdbc.update("DELETE FROM user_account WHERE id=987654");
        }
    }
}
