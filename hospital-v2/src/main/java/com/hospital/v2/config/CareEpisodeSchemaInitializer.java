package com.hospital.v2.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 为已有 MySQL 安装补齐门诊任务表。 生产 profile 不执行 schema.sql，因此新版本必须具备幂等的启动迁移；所有语句均为 CREATE IF NOT EXISTS。 */
@Component
@Order(3)
public final class CareEpisodeSchemaInitializer implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public CareEpisodeSchemaInitializer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        ensureSchema();
    }

    private void ensureSchema() {
        ensureEpisodeColumn();
        ensureMemoryColumn();
        jdbc.execute(
                "CREATE TABLE IF NOT EXISTS care_episode ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT, patient_id BIGINT NOT NULL, "
                        + "episode_type VARCHAR(24) NOT NULL DEFAULT 'OUTPATIENT', "
                        + "status VARCHAR(32) NOT NULL DEFAULT 'INTAKE', current_action VARCHAR(64), "
                        + "summary VARCHAR(1000), version INT NOT NULL DEFAULT 0, "
                        + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                        + "update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, close_time DATETIME, "
                        + "PRIMARY KEY (id), KEY idx_episode_patient_status (patient_id, status), KEY idx_episode_update (update_time)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        jdbc.execute(
                "CREATE TABLE IF NOT EXISTS care_episode_event ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT, episode_id BIGINT NOT NULL, event_type VARCHAR(48) NOT NULL, "
                        + "from_status VARCHAR(32), to_status VARCHAR(32), actor_role VARCHAR(24) NOT NULL DEFAULT 'SYSTEM', "
                        + "actor_id BIGINT, payload_json TEXT, idempotency_key VARCHAR(128), "
                        + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), "
                        + "UNIQUE KEY uk_episode_event_idempotency (episode_id, idempotency_key), "
                        + "KEY idx_episode_event (episode_id, create_time)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        jdbc.execute(
                "CREATE TABLE IF NOT EXISTS agent_task ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT, episode_id BIGINT NOT NULL, task_type VARCHAR(48) NOT NULL, "
                        + "status VARCHAR(24) NOT NULL DEFAULT 'OPEN', priority VARCHAR(16) NOT NULL DEFAULT 'NORMAL', "
                        + "title VARCHAR(128) NOT NULL, detail VARCHAR(1000), assigned_role VARCHAR(24), assigned_id BIGINT, due_time DATETIME, "
                        + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, claim_time DATETIME, complete_time DATETIME, "
                        + "disposition_note VARCHAR(512), PRIMARY KEY (id), "
                        + "KEY idx_agent_task_episode (episode_id, status), KEY idx_agent_task_role (assigned_role, status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        jdbc.execute(
                "CREATE TABLE IF NOT EXISTS care_case_fact ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT, episode_id BIGINT NOT NULL, patient_id BIGINT NOT NULL, "
                        + "fact_key VARCHAR(64) NOT NULL, fact_value VARCHAR(512) NOT NULL, normalized_value VARCHAR(512), "
                        + "source_type VARCHAR(24) NOT NULL DEFAULT 'PATIENT_TEXT', "
                        + "status VARCHAR(24) NOT NULL DEFAULT 'EXTRACTED', confidence DECIMAL(4,3) NOT NULL DEFAULT 0.000, "
                        + "source_text VARCHAR(1000), captured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                        + "confirmed_at DATETIME, confirmed_by VARCHAR(64), PRIMARY KEY (id), "
                        + "KEY idx_case_fact_episode (episode_id, status, id), KEY idx_case_fact_patient (patient_id, episode_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        jdbc.execute(
                "CREATE TABLE IF NOT EXISTS schedule_waitlist ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT, patient_id BIGINT NOT NULL, "
                        + "suggestion_id BIGINT, department_id BIGINT NOT NULL, doctor_id BIGINT, "
                        + "work_date DATE NOT NULL, period VARCHAR(8) NOT NULL, "
                        + "priority INT NOT NULL DEFAULT 1, status VARCHAR(24) NOT NULL DEFAULT 'WAITING', "
                        + "assigned_registration_id BIGINT, note VARCHAR(255), "
                        + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                        + "update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                        + "active_key VARCHAR(128) GENERATED ALWAYS AS (CASE WHEN status IN ('WAITING','PROMOTED') THEN CONCAT(patient_id, '-', department_id, '-', work_date, '-', period) ELSE NULL END), "
                        + "PRIMARY KEY (id), "
                        + "UNIQUE KEY uk_waitlist_active_slot (active_key), "
                        + "KEY idx_waitlist_lookup (department_id, work_date, period, status, priority, id), "
                        + "KEY idx_waitlist_patient (patient_id, status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        try {
            jdbc.execute("ALTER TABLE agent_task ADD COLUMN assigned_id BIGINT");
        } catch (org.springframework.jdbc.BadSqlGrammarException alreadyExists) {
            // Existing installations already contain the column.
        }
        ensureFamilyPatientColumns();
    }

    private void ensureFamilyPatientColumns() {
        String[] alters = {
            "ALTER TABLE patient_profile ADD COLUMN relation VARCHAR(16) NOT NULL DEFAULT 'SELF'",
            "ALTER TABLE patient_profile ADD COLUMN is_default TINYINT NOT NULL DEFAULT 1",
            "ALTER TABLE patient_profile ADD COLUMN is_pregnant TINYINT NOT NULL DEFAULT 0",
            "ALTER TABLE patient_profile ADD COLUMN gestational_weeks INT DEFAULT NULL",
            "ALTER TABLE patient_profile DROP INDEX uk_patient_user",
            "CREATE INDEX idx_patient_user ON patient_profile (user_id)",
            "ALTER TABLE department ADD COLUMN min_age INT NOT NULL DEFAULT 0",
            "ALTER TABLE department ADD COLUMN max_age INT NOT NULL DEFAULT 150",
            "ALTER TABLE department ADD COLUMN allowed_gender VARCHAR(8) NOT NULL DEFAULT 'ALL'",
            "ALTER TABLE department ADD COLUMN location_guide VARCHAR(255)",
            "ALTER TABLE care_case_fact ADD COLUMN polarity VARCHAR(12) NOT NULL DEFAULT 'POSITIVE'",
            "ALTER TABLE triage_suggestion ADD COLUMN urgency_level VARCHAR(24) DEFAULT 'ROUTINE'",
            "ALTER TABLE triage_suggestion ADD COLUMN alt_department_id BIGINT DEFAULT NULL",
            "ALTER TABLE triage_suggestion ADD COLUMN alt_condition VARCHAR(255) DEFAULT NULL",
            "ALTER TABLE triage_suggestion ADD COLUMN pre_visit_advice VARCHAR(512) DEFAULT NULL",
            "ALTER TABLE agent_task ADD COLUMN claim_time DATETIME",
            "ALTER TABLE agent_task ADD COLUMN disposition_note VARCHAR(512)"
        };
        for (String sql : alters) {
            try {
                jdbc.execute(sql);
            } catch (RuntimeException ignored) {
                // 幂等迁移：已存在列或索引时跳过。
            }
        }
    }

    private void ensureEpisodeColumn() {
        try {
            jdbc.execute("ALTER TABLE pre_triage_session ADD COLUMN episode_id BIGINT");
        } catch (org.springframework.jdbc.BadSqlGrammarException alreadyExists) {
            // MySQL/H2 both report a grammar error for an already existing column; this is the
            // expected idempotent path.
        }
    }

    private void ensureMemoryColumn() {
        try {
            jdbc.execute("ALTER TABLE pre_triage_session ADD COLUMN memory_summary VARCHAR(1000)");
        } catch (org.springframework.jdbc.BadSqlGrammarException alreadyExists) {
            // Existing installations already contain the column.
        }
    }
}
