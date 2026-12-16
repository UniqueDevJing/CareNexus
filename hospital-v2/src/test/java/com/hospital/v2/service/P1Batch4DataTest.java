package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.boot.SchemaMigrationRunner;
import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** P1 数据层批：版本化迁移记录、CHECK/FK 约束、挂号活动唯一性、api_key 加密迁移。 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:hospital_p1b4;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.demo-mode=true"
        })
class P1Batch4DataTest {
    @Autowired Db db;
    @Autowired SchemaMigrationRunner migrations;

    @Test
    void migrationsRecordedAndIdempotentOnRerun() throws Exception {
        Number count =
                (Number)
                        db.queryOne("SELECT COUNT(*) AS c FROM schema_migration", Map.of())
                                .get("c");
        assertEquals(7, count.intValue(), "七条迁移应全部记录");
        migrations.run(null); // 二次启动幂等：不重复执行、不报错
        Number after =
                (Number)
                        db.queryOne("SELECT COUNT(*) AS c FROM schema_migration", Map.of())
                                .get("c");
        assertEquals(7, after.intValue());
    }

    @Test
    void checkConstraintsRejectNegativeAmountsAndBadRole() {
        assertThrows(
                Exception.class,
                () -> db.update("UPDATE patient_profile SET balance=-1 WHERE id=1", Map.of()));
        assertThrows(
                Exception.class,
                () -> db.insert("INSERT INTO bill (patient_id, amount) VALUES (1, -5)", Map.of()));
        assertThrows(
                Exception.class,
                () ->
                        db.insert(
                                "INSERT INTO user_account (username, password, role) VALUES ('badrole', 'x', 'superuser')",
                                Map.of()));
    }

    @Test
    void foreignKeyRejectsOrphanDoctor() {
        assertThrows(
                Exception.class,
                () ->
                        db.insert(
                                "INSERT INTO doctor (name, department_id) VALUES ('孤儿医生', 999999)",
                                Map.of()));
    }

    @Test
    void activeRegistrationUniqueAcrossStatusesButTerminalRowsCoexist() {
        long schedule =
                db.insert(
                        "INSERT INTO doctor_schedule (doctor_id, department_id, work_date, period, total_num, remain_num) "
                                + "VALUES (1, 1, :d, 'AM', 10, 10)",
                        Map.of("d", LocalDate.now().plusDays(30)));
        String insert =
                "INSERT INTO registration (patient_id, department_id, doctor_id, schedule_id, work_date, period, status) "
                        + "VALUES (1, 1, 1, :sid, :d, 'AM', :status)";
        Map<String, Object> base = Map.of("sid", schedule, "d", LocalDate.now().plusDays(30));
        long first = db.insert(insert, withStatus(base, "AWAITING_PAYMENT"));
        // 活动状态互斥：AWAITING_PAYMENT 存在时同槽 PAID 不得并存（旧含 status 唯一键放行）。
        assertThrows(Exception.class, () -> db.insert(insert, withStatus(base, "PAID")));
        // 取消后可重约；重复取消（终态多行）不撞键。
        db.update("UPDATE registration SET status='CANCELLED' WHERE id=:id", Map.of("id", first));
        long second = db.insert(insert, withStatus(base, "PAID"));
        db.update("UPDATE registration SET status='CANCELLED' WHERE id=:id", Map.of("id", second));
        long third = db.insert(insert, withStatus(base, "AWAITING_PAYMENT"));
        assertTrue(third > 0);
    }

    @Test
    void activeWaitlistUniqueAcrossStatusesButTerminalRowsCoexist() {
        LocalDate date = LocalDate.now().plusDays(31);
        String insert =
                "INSERT INTO schedule_waitlist (patient_id, department_id, work_date, period, priority, status) "
                        + "VALUES (1, 1, :d, 'AM', 1, :status)";
        long first = db.insert(insert, Map.of("d", date, "status", "WAITING"));
        assertThrows(
                Exception.class,
                () -> db.insert(insert, Map.of("d", date, "status", "WAITING")),
                "同一患者同一科室同时段不得有两条活动候补");
        assertThrows(
                Exception.class,
                () -> db.insert(insert, Map.of("d", date, "status", "PROMOTED")),
                "WAITING 与 PROMOTED 同属活动状态，不得并存");
        db.update(
                "UPDATE schedule_waitlist SET status='CANCELLED' WHERE id=:id",
                Map.of("id", first));
        // 终态可多行共存，且不阻塞重新登记活动候补。
        long cancelledAgain = db.insert(insert, Map.of("d", date, "status", "CANCELLED"));
        long second = db.insert(insert, Map.of("d", date, "status", "PROMOTED"));
        assertTrue(cancelledAgain > 0 && second > 0);
        db.update(
                "UPDATE schedule_waitlist SET status='CANCELLED' WHERE id=:id",
                Map.of("id", second));
        assertTrue(db.insert(insert, Map.of("d", date, "status", "WAITING")) > 0);
    }

    @Test
    void legacyPlaintextApiKeyEncryptedOnMigrationRerun() throws Exception {
        long id =
                db.insert(
                        "INSERT INTO ai_model_config (name, model, api_key) VALUES ('legacy', 'm', 'sk-plain-123')",
                        Map.of());
        db.update("DELETE FROM schema_migration WHERE version='20261214.01'", Map.of());
        migrations.run(null);
        String stored =
                String.valueOf(
                        db.queryOne(
                                        "SELECT api_key FROM ai_model_config WHERE id=:id",
                                        Map.of("id", id))
                                .get("api_key"));
        assertTrue(stored.startsWith("v1:"), "存量明文 api_key 应被加密: " + stored);
        assertFalse(stored.contains("sk-plain-123"));
    }

    @Test
    void precheckScriptRunsCleanOnSeedData() throws Exception {
        String sql =
                java.nio.file.Files.readString(
                        java.nio.file.Path.of("../deploy/precheck-data.sql"));
        for (String stmt : sql.split(";")) {
            String cleaned = stmt.replaceAll("(?m)^--.*$", "").trim();
            if (cleaned.isEmpty()) continue;
            var rows = db.query(cleaned, Map.of());
            for (var row : rows) {
                Object cnt = row.get("cnt");
                if (cnt instanceof Number n) assertEquals(0, n.intValue(), "预检应为 0: " + row);
            }
        }
    }

    private Map<String, Object> withStatus(Map<String, Object> base, String status) {
        java.util.Map<String, Object> copy = new java.util.HashMap<>(base);
        copy.put("status", status);
        return copy;
    }
}
