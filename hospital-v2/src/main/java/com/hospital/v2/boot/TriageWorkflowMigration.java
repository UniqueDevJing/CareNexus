package com.hospital.v2.boot;

import com.hospital.v2.security.SensitiveDataCrypto;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Adds the human-handoff and billing fields to an existing production database.
 *
 * <p>The MySQL profile deliberately disables Spring's schema initializer. This small idempotent
 * migration keeps an existing CareNexus volume compatible with the exception-routing workflow
 * without replaying seed data.
 */
@Component
@Order(1)
public final class TriageWorkflowMigration implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(TriageWorkflowMigration.class);
    private final DataSource dataSource;
    private final SensitiveDataCrypto crypto;

    public TriageWorkflowMigration(DataSource dataSource, SensitiveDataCrypto crypto) {
        this.dataSource = dataSource;
        this.crypto = crypto;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        if (!tableExists("triage_suggestion")) return;
        addColumnIfMissing("triage_suggestion", "manual_question", "VARCHAR(256)");
        addColumnIfMissing("triage_suggestion", "review_note", "VARCHAR(512)");
        addColumnIfMissing("triage_suggestion", "reviewer", "VARCHAR(64)");
        addColumnIfMissing("triage_suggestion", "reviewer_role", "VARCHAR(32)");
        addColumnIfMissing("triage_suggestion", "review_time", "DATETIME");
        addColumnIfMissing("triage_suggestion", "red_flag_level", "TINYINT");
        addColumnIfMissing("triage_suggestion", "red_flag_advice", "VARCHAR(512)");
        // confidence 落库口径统一为校准分；模型原始自评分单列保留，便于审计与后续校准。
        addColumnIfMissing("triage_suggestion", "raw_confidence", "DECIMAL(5,4)");
        addColumnIfMissing("doctor", "registration_fee", "DECIMAL(10,2) NOT NULL DEFAULT 30.00");
        addColumnIfMissing("patient_profile", "phone", "VARCHAR(20)");
        addColumnIfMissing("patient_profile", "balance", "DECIMAL(10,2) NOT NULL DEFAULT 0.00");
        addColumnIfMissing("patient_profile", "id_card_hash", "VARCHAR(64)");
        addColumnIfMissing(
                "registration", "payment_status", "VARCHAR(16) NOT NULL DEFAULT 'UNPAID'");
        addColumnIfMissing("user_account", "token_version", "INT NOT NULL DEFAULT 0");
        migrateRegistrationUniqueness();
        migrateMedicalRecordUniqueness();
        migrateOwnershipIndexes();
        normalizeUnpaidRegistrations();
        backfillUrgencyLevel();
        resizeSensitiveColumns();
        validateScheduleData();
        normalizeRedFlagRules();
        createBillingTables();
        createClinicalOrderTables();
        createMedicalRecordAddendumTable();
        encryptLegacySensitiveData();
    }

    /** 修正旧种子中把“持续加重/大汗”等非特异词当作硬急诊规则的问题，并补齐高危场景。 */
    private void normalizeRedFlagRules() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            // 只修复旧版本已知的错误种子；管理员后来维护过的规则不得被启动迁移覆盖。
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='胸痛,胸口剧痛,压榨感,压榨性胸痛,放射痛,濒死感' "
                            + "WHERE id=1 AND keywords IN ('胸痛,压榨感,放射痛,濒死感,持续加重,大汗','胸痛,压榨感,放射痛,濒死感')");
            // 旧库种子补词：data.sql 里新增的口语/同义词只对新建库生效，生产库不会重播种子，
            // 导致「一边脸歪」「喘不上气」「呕出咖啡样」「硬得像木板」「神志模糊」等已在仓库里的
            // 红旗表述在老库上匹配不到（预问诊安全门禁与分诊引擎都读这张表）。仅在关键词仍等于
            // 旧种子原文时升级，管理员维护过的规则不覆盖。
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='呼吸困难,喘憋,紫绀,窒息感,端坐呼吸,喘不上气,嘴唇发紫,嘴唇发青,口唇发绀,说话断断续续' "
                            + "WHERE id=2 AND keywords='呼吸困难,喘憋,紫绀,窒息感,端坐呼吸'");
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='偏瘫,口角歪斜,一边脸歪,言语不清,说话含糊,意识丧失,晕厥' "
                            + "WHERE id=3 AND keywords='偏瘫,口角歪斜,言语不清,意识丧失,晕厥'");
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='呕血,呕出咖啡样,咖啡样血块,黑便,便血,失血性休克' "
                            + "WHERE id=4 AND keywords='呕血,黑便,便血,失血性休克'");
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='剧烈腹痛,板状腹,硬得像木板,像木板一样,蔓延全腹' "
                            + "WHERE id=5 AND keywords IN ('剧烈腹痛,板状腹,持续加重','剧烈腹痛,板状腹')");
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='高热惊厥,抽搐,意识模糊,角弓反张,神志模糊,四肢厥冷,癫痫大发作' "
                            + "WHERE id=6 AND keywords='高热惊厥,抽搐,意识模糊,角弓反张'");
            // 危机闭环补词：只扩已知旧种子，管理员维护过的规则不覆盖（与上面同一原则）。
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='想自杀,自杀计划,不想活了,想死,活不下去,割腕,跳楼,上吊,轻生,伤害自己,自残' "
                            + "WHERE id=12 AND keywords='想自杀,自杀计划,不想活了,伤害自己,自残'");
            // 非特异词误当硬急诊规则：裸词「安眠药」「视物模糊」会把"按医嘱服安眠药""视物模糊两天"
            // 这类普通主诉直接判成急诊/危机接管。预问诊安全门禁改为对齐规则表后，这两条会放大成
            // 误锁会话，所以与上面「持续加重/大汗」同一原则收紧为带过量/急症语境的词组。
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='血压骤升,视物模糊伴剧烈头痛,剧烈头痛伴呕吐' "
                            + "WHERE id=9 AND keywords='血压骤升,视物模糊,剧烈头痛伴呕吐'");
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET keywords='误服农药,误喝农药,喝了农药,农药,药物过量,一氧化碳中毒,中毒昏迷,"
                            + "误服大量,误服了大量,误服了一大把,误服安眠药,安眠药过量,安眠药吃多了,安眠药吃了一把,"
                            + "过量服用安眠药,吞服大量安眠药,吞了大量安眠药' "
                            + "WHERE id=14 AND keywords='误服农药,误喝农药,喝了农药,农药,药物过量,一氧化碳中毒,"
                            + "中毒昏迷,误服大量,安眠药'");
            // 规则 6 的关键词含「意识模糊」，成人同样会命中，但旧文案写死了「儿科急诊」，
            // 四十岁患者会收到去儿科的建议。改成不限定年龄的通用急诊指引。
            statement.executeUpdate(
                    "UPDATE red_flag_rule SET name='惊厥或意识障碍', "
                            + "advice='立即转急诊科，评估意识状态与抽搐后误吸风险，排查颅内感染与代谢异常' "
                            + "WHERE id=6 AND advice='儿科急诊，防误吸，退热并排查颅内感染'");
            String[] inserts = {
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) SELECT 11,'孕期出血腹痛','孕期出血,怀孕出血,孕妇出血,孕期腹痛',1,'立即联系急诊或妇产科急诊，避免自行用药' WHERE NOT EXISTS (SELECT 1 FROM red_flag_rule WHERE id=11)",
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) SELECT 12,'自伤或自杀风险','想自杀,自杀计划,不想活了,想死,活不下去,割腕,跳楼,上吊,轻生,伤害自己,自残',1,'立即联系急诊与家属，确保患者处于安全环境' WHERE NOT EXISTS (SELECT 1 FROM red_flag_rule WHERE id=12)",
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) SELECT 13,'重大外伤','车祸,交通事故,高处坠落,摔倒后昏迷,开放性伤口',1,'立即转急诊，避免搬动并评估颈椎和内出血' WHERE NOT EXISTS (SELECT 1 FROM red_flag_rule WHERE id=13)",
                "INSERT INTO red_flag_rule(id,name,keywords,level,advice) SELECT 14,'严重中毒','误服农药,药物过量,一氧化碳中毒,中毒昏迷',1,'立即联系急诊或中毒救治中心，保留可疑物品' WHERE NOT EXISTS (SELECT 1 FROM red_flag_rule WHERE id=14)"
            };
            for (String sql : inserts) statement.executeUpdate(sql);
        }
    }

    /** 旧版本把未付款挂号默认写成 PAID，启动时纠正为可支付状态。 */
    private void normalizeUnpaidRegistrations() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.executeUpdate(
                    "UPDATE registration SET status='AWAITING_PAYMENT' "
                            + "WHERE status='PAID' AND payment_status='UNPAID'");
        }
    }

    /**
     * urgency_level 列是后加的，老数据一律为 NULL。 护士复核队列按这个字段分诊级，前端拿不到值只能显示占位符，
     * 这里按「命中红旗即急诊、否则常规」回填，避免队列里出现无意义的空级。
     */
    private void backfillUrgencyLevel() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.executeUpdate(
                    "UPDATE triage_suggestion SET urgency_level='EMERGENCY' "
                            + "WHERE (urgency_level IS NULL OR urgency_level='') AND red_flag=1");
            statement.executeUpdate(
                    "UPDATE triage_suggestion SET urgency_level='ROUTINE' "
                            + "WHERE urgency_level IS NULL OR urgency_level=''");
        }
    }

    /**
     * 挂号唯一性已由 SchemaMigrationRunner 20261214.04 接管（生成列 active_key 活动状态唯一）。此处只清理最旧的
     * uk_reg_patient，不得再重建含 status 的 uk_reg_patient_active，否则会与活动唯一键互相拆台。
     */
    private void migrateRegistrationUniqueness() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            try {
                statement.execute("ALTER TABLE registration DROP INDEX uk_reg_patient");
            } catch (SQLException ignored) {
            }
        }
    }

    /** 一个挂号只能对应一份正式病历；重复提交由服务层转为草稿更新。 */
    private void migrateMedicalRecordUniqueness() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            long duplicateGroups =
                    countDuplicateGroups(
                            statement,
                            "SELECT COUNT(*) FROM (SELECT registration_id FROM medical_record "
                                    + "GROUP BY registration_id HAVING COUNT(*)>1) d");
            if (duplicateGroups > 0) {
                // 脏数据不应阻断启动导致全站不可用；跳过唯一索引，待人工修复后下次启动自动补建。
                log.warn(
                        "medical_record 存在 {} 组重复 registration_id，跳过 uk_record_registration 创建，请人工修复",
                        duplicateGroups);
                return;
            }
            try {
                statement.execute(
                        "CREATE UNIQUE INDEX uk_record_registration ON medical_record(registration_id)");
            } catch (SQLException ignored) {
                /* 已存在或旧数据库方言不支持时保持现有约束 */
            }
        }
    }

    /** 身份归属必须一对一，且医生队列/患者档案查询不能全表扫描。 */
    private void migrateOwnershipIndexes() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            for (String[] spec :
                    new String[][] {
                        {"patient_profile", "uk_patient_user"}, {"doctor", "uk_doctor_user"}
                    }) {
                long duplicateGroups =
                        countDuplicateGroups(
                                statement,
                                "SELECT COUNT(*) FROM (SELECT user_id FROM "
                                        + spec[0]
                                        + " WHERE user_id IS NOT NULL GROUP BY user_id HAVING COUNT(*)>1) d");
                if (duplicateGroups > 0) {
                    // 脏数据不应阻断启动导致全站不可用；跳过该表唯一索引，待人工修复后下次启动自动补建。
                    log.warn(
                            "{} 存在 {} 组重复 user_id，跳过 {} 创建，请人工修复",
                            spec[0],
                            duplicateGroups,
                            spec[1]);
                    continue;
                }
                try {
                    statement.execute(
                            "CREATE UNIQUE INDEX " + spec[1] + " ON " + spec[0] + "(user_id)");
                } catch (SQLException ignored) {
                }
            }
            try {
                statement.execute(
                        "CREATE INDEX idx_record_registration ON medical_record(registration_id)");
            } catch (SQLException ignored) {
            }
            try {
                statement.execute("CREATE INDEX idx_record_patient ON medical_record(patient_id)");
            } catch (SQLException ignored) {
            }
            try {
                statement.execute("CREATE INDEX idx_record_doctor ON medical_record(doctor_id)");
            } catch (SQLException ignored) {
            }
        }
    }

    private long countDuplicateGroups(Statement statement, String sql) throws SQLException {
        try (ResultSet rows = statement.executeQuery(sql)) {
            return rows.next() ? rows.getLong(1) : 0;
        }
    }

    private void validateScheduleData() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement();
                ResultSet rows =
                        statement.executeQuery(
                                "SELECT COUNT(*) FROM doctor_schedule "
                                        + "WHERE total_num<=0 OR remain_num<0 OR remain_num>total_num")) {
            rows.next();
            if (rows.getLong(1) > 0) {
                // 同理：排班脏数据只告警不阻断启动，避免全站不可用。
                log.warn(
                        "doctor_schedule 存在 {} 行 total_num/remain_num 异常数据，请人工修复", rows.getLong(1));
            }
        }
    }

    private void resizeSensitiveColumns() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            boolean h2 =
                    connection
                            .getMetaData()
                            .getDatabaseProductName()
                            .toLowerCase(java.util.Locale.ROOT)
                            .contains("h2");
            String alter =
                    h2
                            ? "ALTER TABLE %s ALTER COLUMN %s VARCHAR(96)"
                            : "ALTER TABLE %s MODIFY COLUMN %s VARCHAR(96)";
            for (String[] column :
                    new String[][] {
                        {"user_account", "phone"},
                        {"user_account", "id_card"},
                        {"patient_profile", "phone"},
                        {"patient_profile", "id_card"}
                    }) {
                try {
                    statement.execute(String.format(alter, column[0], column[1]));
                } catch (SQLException ignored) {
                    /* column may already be wide enough or legacy DDL differs */
                }
            }
        }
    }

    private void encryptLegacySensitiveData() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            encryptTable(connection, "user_account");
            encryptTable(connection, "patient_profile");
        }
    }

    private void encryptTable(Connection connection, String table) throws SQLException {
        try (var rows =
                connection
                        .createStatement()
                        .executeQuery(
                                "SELECT id, phone, id_card FROM "
                                        + table
                                        + " WHERE "
                                        + "(phone IS NOT NULL AND phone <> '' AND phone NOT LIKE 'v1:%') OR "
                                        + "(id_card IS NOT NULL AND id_card <> '' AND id_card NOT LIKE 'v1:%')")) {
            while (rows.next()) {
                long id = rows.getLong("id");
                String phone = rows.getString("phone");
                String idCard = rows.getString("id_card");
                try (var update =
                        connection.prepareStatement(
                                "UPDATE " + table + " SET phone=?, id_card=? WHERE id=?")) {
                    update.setString(1, crypto.encrypt(phone));
                    update.setString(2, crypto.encrypt(idCard));
                    update.setLong(3, id);
                    update.executeUpdate();
                }
            }
        }
    }

    private boolean tableExists(String table) throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            DatabaseMetaData metadata = connection.getMetaData();
            try (ResultSet result =
                    metadata.getTables(
                            connection.getCatalog(),
                            connection.getSchema(),
                            null,
                            new String[] {"TABLE"})) {
                while (result.next()) {
                    if (table.equalsIgnoreCase(result.getString("TABLE_NAME"))) return true;
                }
            }
        }
        return false;
    }

    private void addColumnIfMissing(String table, String column, String definition)
            throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            DatabaseMetaData metadata = connection.getMetaData();
            try (ResultSet result =
                    metadata.getColumns(
                            connection.getCatalog(), connection.getSchema(), null, null)) {
                while (result.next()) {
                    if (table.equalsIgnoreCase(result.getString("TABLE_NAME"))
                            && column.equalsIgnoreCase(result.getString("COLUMN_NAME"))) return;
                }
            }
            try (Statement statement = connection.createStatement()) {
                statement.execute(
                        "ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
            }
        }
    }

    private void createBillingTables() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS bill ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, patient_id BIGINT NOT NULL, "
                            + "bill_type VARCHAR(32) NOT NULL DEFAULT 'REGISTRATION', source_id BIGINT NULL, "
                            + "amount DECIMAL(10,2) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'UNPAID', "
                            + "description VARCHAR(512), paid_at DATETIME NULL, create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_bill_source (bill_type, source_id), KEY idx_bill_patient (patient_id), KEY idx_bill_status (status))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS payment_record ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, bill_id BIGINT NOT NULL, patient_id BIGINT NOT NULL, "
                            + "transaction_type VARCHAR(16) NOT NULL DEFAULT 'PAYMENT', amount DECIMAL(10,2) NOT NULL, "
                            + "channel VARCHAR(32) NOT NULL DEFAULT 'CASH', trade_no VARCHAR(128), status VARCHAR(16) NOT NULL DEFAULT 'SUCCESS', "
                            + "refund_reason VARCHAR(256), created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_payment_bill (bill_id), KEY idx_payment_patient (patient_id))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS balance_ledger ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, patient_id BIGINT NOT NULL, change_type VARCHAR(32) NOT NULL, "
                            + "amount DECIMAL(10,2) NOT NULL, balance_after DECIMAL(10,2) NOT NULL, ref_bill_id BIGINT NULL, "
                            + "remark VARCHAR(256), created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_balance_patient (patient_id), KEY idx_balance_created (created_at))");
        }
    }

    private void createClinicalOrderTables() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS exam_order ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, registration_id BIGINT NOT NULL, patient_id BIGINT NOT NULL, "
                            + "doctor_id BIGINT NOT NULL, item_code VARCHAR(32), item_name VARCHAR(128) NOT NULL, fee DECIMAL(10,2) NOT NULL, "
                            + "status VARCHAR(24) NOT NULL DEFAULT 'ORDERED', result_text TEXT, performed_by BIGINT, result_time DATETIME, "
                            + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_exam_patient (patient_id), KEY idx_exam_registration (registration_id), KEY idx_exam_status (status))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS prescription ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, registration_id BIGINT NOT NULL, patient_id BIGINT NOT NULL, doctor_id BIGINT NOT NULL, "
                            + "status VARCHAR(24) NOT NULL DEFAULT 'ISSUED', total_amount DECIMAL(10,2) NOT NULL, note VARCHAR(512), "
                            + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_rx_patient (patient_id), KEY idx_rx_registration (registration_id), KEY idx_rx_status (status))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS prescription_item ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, prescription_id BIGINT NOT NULL, drug_code VARCHAR(64), drug_name VARCHAR(128) NOT NULL, "
                            + "dosage VARCHAR(64) NOT NULL, frequency VARCHAR(64) NOT NULL, days INT NOT NULL, quantity DECIMAL(10,2) NOT NULL, "
                            + "unit_price DECIMAL(10,2) NOT NULL, amount DECIMAL(10,2) NOT NULL, dispense_status VARCHAR(16) NOT NULL DEFAULT 'PENDING', "
                            + "KEY idx_rx_item_prescription (prescription_id))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS pharmacy_dispense ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, prescription_id BIGINT NOT NULL, item_id BIGINT NOT NULL, pharmacist_id BIGINT, "
                            + "quantity DECIMAL(10,2) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'SUCCESS', dispense_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_dispense_item (item_id), KEY idx_dispense_rx (prescription_id))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS exam_catalog ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(64) NOT NULL UNIQUE, "
                            + "category VARCHAR(32) NOT NULL, name VARCHAR(128) NOT NULL, fee DECIMAL(10,2) NOT NULL, "
                            + "specimen VARCHAR(64), turnaround VARCHAR(64), status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE', "
                            + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_exam_catalog_status (status))");
            String[][] examSeeds = {
                {"CBC", "LAB", "血常规", "20.00", "静脉血", "1小时"},
                {"CRP", "LAB", "C反应蛋白", "30.00", "静脉血", "1小时"},
                {"BIOCHEM", "LAB", "生化全套", "80.00", "静脉血", "4小时"},
                {"LIVER_FUNC", "LAB", "肝功能", "40.00", "静脉血", "4小时"},
                {"LIPID", "LAB", "血脂四项", "35.00", "静脉血", "4小时"},
                {"ECG", "ECG", "十二导联心电图", "25.00", "床旁", "30分钟"},
                {"CHEST_XRAY", "IMAGING", "胸部X线正位片", "60.00", "影像科", "1小时"},
                {"CT_HEAD", "IMAGING", "头颅CT平扫", "220.00", "影像科", "2小时"},
                {"ULTRASOUND_ABDOMEN", "IMAGING", "腹部超声", "120.00", "超声科", "1小时"}
            };
            for (String[] seed : examSeeds) {
                statement.execute(
                        "INSERT INTO exam_catalog(code,category,name,fee,specimen,turnaround,status) "
                                + "SELECT '"
                                + seed[0]
                                + "','"
                                + seed[1]
                                + "','"
                                + seed[2]
                                + "',"
                                + seed[3]
                                + ",'"
                                + seed[4]
                                + "','"
                                + seed[5]
                                + "','ACTIVE' "
                                + "WHERE NOT EXISTS (SELECT 1 FROM exam_catalog WHERE code='"
                                + seed[0]
                                + "')");
            }
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS drug_catalog ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(64) NOT NULL UNIQUE, "
                            + "name VARCHAR(128) NOT NULL, ingredient VARCHAR(256) NOT NULL, spec VARCHAR(128), "
                            + "unit VARCHAR(32), price DECIMAL(10,2) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE', "
                            + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_drug_status (status))");
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS drug_allergen ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, ingredient VARCHAR(128) NOT NULL, "
                            + "allergen VARCHAR(128) NOT NULL, severity VARCHAR(16) NOT NULL DEFAULT 'WARNING', "
                            + "UNIQUE KEY uk_drug_allergen (ingredient, allergen))");
            statement.execute(
                    "INSERT INTO drug_catalog(code,name,ingredient,spec,unit,price,status) "
                            + "SELECT 'AMOXICILLIN_CAP','阿莫西林胶囊','青霉素类','0.25g*24','盒',18.00,'ACTIVE' "
                            + "WHERE NOT EXISTS (SELECT 1 FROM drug_catalog WHERE code='AMOXICILLIN_CAP')");
            statement.execute(
                    "INSERT INTO drug_catalog(code,name,ingredient,spec,unit,price,status) "
                            + "SELECT 'PENICILLIN_SODIUM','青霉素钠注射液','青霉素类','80万U','支',3.00,'ACTIVE' "
                            + "WHERE NOT EXISTS (SELECT 1 FROM drug_catalog WHERE code='PENICILLIN_SODIUM')");
            statement.execute(
                    "INSERT INTO drug_catalog(code,name,ingredient,spec,unit,price,status) "
                            + "SELECT 'CEFTRIAXONE','头孢曲松钠','头孢菌素类','1g','支',12.00,'ACTIVE' "
                            + "WHERE NOT EXISTS (SELECT 1 FROM drug_catalog WHERE code='CEFTRIAXONE')");
        }
    }

    private void createMedicalRecordAddendumTable() throws SQLException {
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement()) {
            statement.execute(
                    "CREATE TABLE IF NOT EXISTS medical_record_addendum ("
                            + "id BIGINT AUTO_INCREMENT PRIMARY KEY, record_id BIGINT NOT NULL, registration_id BIGINT NOT NULL, "
                            + "author VARCHAR(64) NOT NULL, reason VARCHAR(256) NOT NULL, content TEXT NOT NULL, "
                            + "create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                            + "KEY idx_record_addendum_record (record_id), KEY idx_record_addendum_registration (registration_id))");
        }
    }
}
