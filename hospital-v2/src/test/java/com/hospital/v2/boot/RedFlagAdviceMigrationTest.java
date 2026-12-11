package com.hospital.v2.boot;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 危急征象规则 6 的建议文案修正回归测试。
 *
 * <p>规则 6 的关键词含「意识模糊」，成人同样会命中，但旧文案写死了「儿科急诊」，
 * 四十岁患者会收到去儿科的建议。这段修正只存在于启动迁移里（生产库不会重播种子数据），
 * 因此必须由测试守住，否则老库上线后依然会给成人派儿科建议。
 */
@SpringBootTest(properties =
        "spring.datasource.url=jdbc:h2:mem:redflag_advice_migration;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class RedFlagAdviceMigrationTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired TriageWorkflowMigration migration;

    @Test
    void rewritesPaediatricAdviceToAgeNeutralEmergencyAdvice() throws Exception {
        jdbc.update("DELETE FROM red_flag_rule WHERE id=6");
        jdbc.update("INSERT INTO red_flag_rule(id,name,keywords,level,advice) "
                        + "VALUES (6, '高热惊厥', '高热惊厥,抽搐,意识模糊,角弓反张', 1, ?)",
                "儿科急诊，防误吸，退热并排查颅内感染");

        migration.run(new DefaultApplicationArguments());

        Map<String, Object> row = jdbc.queryForMap(
                "SELECT name, advice FROM red_flag_rule WHERE id=6");
        assertEquals("惊厥或意识障碍", row.get("name"));
        assertTrue(String.valueOf(row.get("advice")).contains("立即转急诊科"),
                "应改为不限定年龄的急诊指引：" + row.get("advice"));
        assertTrue(!String.valueOf(row.get("advice")).contains("儿科"),
                "成人命中时不应再被建议去儿科：" + row.get("advice"));
    }

    @Test
    void keepsClinicianMaintainedAdvice() throws Exception {
        jdbc.update("DELETE FROM red_flag_rule WHERE id=6");
        jdbc.update("INSERT INTO red_flag_rule(id,name,keywords,level,advice) "
                        + "VALUES (6, '惊厥或意识障碍', '高热惊厥,抽搐,意识模糊,角弓反张', 1, ?)",
                "管理员自定义：立即转急诊并通知神经内科会诊");

        migration.run(new DefaultApplicationArguments());

        String advice = jdbc.queryForObject(
                "SELECT advice FROM red_flag_rule WHERE id=6", String.class);
        assertEquals("管理员自定义：立即转急诊并通知神经内科会诊", advice,
                "启动迁移不得覆盖管理员后来维护的规则");
    }
}
