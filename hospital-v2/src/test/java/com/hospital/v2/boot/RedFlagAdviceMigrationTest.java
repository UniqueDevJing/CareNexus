package com.hospital.v2.boot;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 危急征象规则 6 的建议文案修正回归测试。
 *
 * <p>规则 6 的关键词含「意识模糊」，成人同样会命中，但旧文案写死了「儿科急诊」， 四十岁患者会收到去儿科的建议。这段修正只存在于启动迁移里（生产库不会重播种子数据），
 * 因此必须由测试守住，否则老库上线后依然会给成人派儿科建议。
 */
@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:redflag_advice_migration;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class RedFlagAdviceMigrationTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired TriageWorkflowMigration migration;

    @Test
    void rewritesPaediatricAdviceToAgeNeutralEmergencyAdvice() throws Exception {
        jdbc.update("DELETE FROM red_flag_rule WHERE id=6");
        jdbc.update(
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) "
                        + "VALUES (6, '高热惊厥', '高热惊厥,抽搐,意识模糊,角弓反张', 1, ?)",
                "儿科急诊，防误吸，退热并排查颅内感染");

        migration.run(new DefaultApplicationArguments());

        Map<String, Object> row =
                jdbc.queryForMap("SELECT name, advice FROM red_flag_rule WHERE id=6");
        assertEquals("惊厥或意识障碍", row.get("name"));
        assertTrue(
                String.valueOf(row.get("advice")).contains("立即转急诊科"),
                "应改为不限定年龄的急诊指引：" + row.get("advice"));
        assertTrue(
                !String.valueOf(row.get("advice")).contains("儿科"),
                "成人命中时不应再被建议去儿科：" + row.get("advice"));
    }

    @Test
    void keepsClinicianMaintainedAdvice() throws Exception {
        jdbc.update("DELETE FROM red_flag_rule WHERE id=6");
        jdbc.update(
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) "
                        + "VALUES (6, '惊厥或意识障碍', '高热惊厥,抽搐,意识模糊,角弓反张', 1, ?)",
                "管理员自定义：立即转急诊并通知神经内科会诊");

        migration.run(new DefaultApplicationArguments());

        String advice =
                jdbc.queryForObject("SELECT advice FROM red_flag_rule WHERE id=6", String.class);
        assertEquals("管理员自定义：立即转急诊并通知神经内科会诊", advice, "启动迁移不得覆盖管理员后来维护的规则");
    }

    @Test
    void upgradesLegacySeedKeywordsSoExistingDatabasesMatchCurrentRules() throws Exception {
        // 还原 2026-12-14 初始种子（生产库由它初始化，data.sql 后续补词不会自动生效）
        String[][] legacy = {
            {"2", "呼吸困难", "呼吸困难,喘憋,紫绀,窒息感,端坐呼吸", "立即转急诊科，评估气道、氧合，备气管插管"},
            {"3", "卒中征象", "偏瘫,口角歪斜,言语不清,意识丧失,晕厥", "立即转急诊科，启动卒中绿色通道，记录发病时间"},
            {"4", "消化道大出血", "呕血,黑便,便血,失血性休克", "立即转急诊科，建立双静脉通道，备血"},
            {"5", "剧烈腹痛", "剧烈腹痛,板状腹", "急诊排查消化道穿孔、主动脉夹层、肠梗阻"},
            {"6", "惊厥或意识障碍", "高热惊厥,抽搐,意识模糊,角弓反张", "立即转急诊科，评估意识状态与抽搐后误吸风险，排查颅内感染与代谢异常"},
        };
        for (String[] row : legacy) {
            jdbc.update("DELETE FROM red_flag_rule WHERE id=?", Integer.parseInt(row[0]));
            jdbc.update(
                    "INSERT INTO red_flag_rule(id,name,keywords,level,advice) VALUES (?,?,?,1,?)",
                    Integer.parseInt(row[0]),
                    row[1],
                    row[2],
                    row[3]);
        }

        migration.run(new DefaultApplicationArguments());

        assertTrue(keywordsOf(2).contains("喘不上气"), "规则 2 应补齐呼吸困难口语词：" + keywordsOf(2));
        assertTrue(keywordsOf(3).contains("一边脸歪"), "规则 3 应补齐「一边脸歪」：" + keywordsOf(3));
        assertTrue(keywordsOf(3).contains("说话含糊"), "规则 3 应补齐「说话含糊」：" + keywordsOf(3));
        assertTrue(keywordsOf(4).contains("呕出咖啡样"), "规则 4 应补齐咖啡样呕吐物：" + keywordsOf(4));
        assertTrue(keywordsOf(5).contains("硬得像木板"), "规则 5 应补齐板状腹口语词：" + keywordsOf(5));
        assertTrue(keywordsOf(6).contains("神志模糊"), "规则 6 应补齐意识障碍同义词：" + keywordsOf(6));
    }

    @Test
    void doesNotOverwriteAdminCustomisedKeywords() throws Exception {
        jdbc.update("DELETE FROM red_flag_rule WHERE id=3");
        jdbc.update(
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) "
                        + "VALUES (3,'卒中征象','管理员自定义卒中词',1,'立即转急诊科，启动卒中绿色通道，记录发病时间')");

        migration.run(new DefaultApplicationArguments());

        assertEquals("管理员自定义卒中词", keywordsOf(3), "关键词已被管理员维护时迁移不得覆盖");
    }

    private String keywordsOf(int id) {
        return jdbc.queryForObject(
                "SELECT keywords FROM red_flag_rule WHERE id=?", String.class, id);
    }
}
