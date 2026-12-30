package com.hospital.v2.boot;

import com.hospital.v2.security.SensitiveDataCrypto;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * 版本化数据层迁移（P1 数据层批）。
 *
 * <p>方案选择：自研轻量迁移而非 Flyway。现有库由 schema.sql + 多个幂等 ApplicationRunner 初始化器共同维护，Flyway baseline
 * 接管需要先对存量 MySQL 做基线标记、且其校验和机制会与初始化器继续改 schema 的现状冲突； 离线构建环境引入新依赖也有成本。这里用 schema_migration 记录表 +
 * 代码内版本化步骤实现同等语义：每步幂等、成功才记录；失败时记录告警且下次启动重试，其中 mysql profile 对任何迁移失败
 * fail-closed（抛异常拒绝启动），避免生产库约束缺失仍带病上线；非 mysql profile 仅告警，便于本地修复。配合 deploy/precheck-data.sql
 * 预检并修复脏数据。
 *
 * <p>新环境：schema.sql/data.sql 建表灌种子后本运行器补齐约束，与存量升级走同一路径。
 */
@Component
@Order(10)
public final class SchemaMigrationRunner implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(SchemaMigrationRunner.class);

    private final DataSource dataSource;
    private final SensitiveDataCrypto crypto;
    private final Environment environment;

    public SchemaMigrationRunner(
            DataSource dataSource, SensitiveDataCrypto crypto, Environment environment) {
        this.dataSource = dataSource;
        this.crypto = crypto;
        this.environment = environment;
    }

    private record Migration(String version, String name, MigrationStep step) {}

    @FunctionalInterface
    private interface MigrationStep {
        void apply(Connection c) throws Exception;
    }

    @Override
    public void run(ApplicationArguments args) {
        List<Migration> migrations =
                List.of(
                        new Migration(
                                "20261214.01",
                                "ai_model_config.api_key 加密落库",
                                this::encryptApiKeys),
                        new Migration(
                                "20261214.02", "金额非负与角色枚举 CHECK 约束", this::addCheckConstraints),
                        new Migration("20261214.03", "关键外键与索引", this::addForeignKeys),
                        new Migration(
                                "20261214.04", "挂号活动状态唯一性", this::registrationActiveUniqueness),
                        new Migration(
                                "20261216.01",
                                "挂号唯一口径收敛为患者+日期+时段",
                                this::registrationActiveUniquenessByPatientSlot),
                        new Migration(
                                "20261216.02",
                                "候补活动唯一性（患者+科室+日期+时段）",
                                this::waitlistActiveUniqueness),
                        new Migration(
                                "20261216.03", "挂号支付窗口独立计时起点", this::registrationPaymentStart),
                        new Migration(
                                "20261230.01",
                                "knowledge_segment 向量模型与维度版本化",
                                this::knowledgeSegmentEmbeddingVersion));
        try (Connection c = dataSource.getConnection()) {
            ensureMigrationTable(c);
            List<String> failures = new ArrayList<>();
            for (Migration m : migrations) {
                if (alreadyApplied(c, m.version())) continue;
                try {
                    m.step().apply(c);
                    recordApplied(c, m);
                    log.info("schema migration {} {} applied", m.version(), m.name());
                } catch (Exception e) {
                    // 未记录成功，下次启动自动重试；生产 mysql profile 对迁移失败 fail-closed，避免约束缺失静默上线。
                    failures.add(m.version() + " " + m.name() + ": " + e.getMessage());
                    log.error(
                            "schema migration {} {} FAILED, will retry next startup: {}",
                            m.version(),
                            m.name(),
                            e.getMessage());
                }
            }
            if (!failures.isEmpty() && environment.acceptsProfiles(Profiles.of("mysql"))) {
                throw new IllegalStateException("关键数据层迁移失败，拒绝在生产 profile 启动: " + failures);
            }
        } catch (SQLException e) {
            log.warn("schema migration runner unavailable: {}", e.getMessage());
        }
    }

    // ---------- 20261214.01 api_key 加密 ----------
    private void encryptApiKeys(Connection c) throws Exception {
        if (!tableExists(c, "ai_model_config")) return;
        widenColumn(c, "ai_model_config", "api_key", 512);
        List<Object[]> rows = new ArrayList<>();
        try (Statement st = c.createStatement();
                ResultSet rs =
                        st.executeQuery(
                                "SELECT id, api_key FROM ai_model_config WHERE api_key IS NOT NULL AND api_key <> ''")) {
            while (rs.next()) rows.add(new Object[] {rs.getLong(1), rs.getString(2)});
        }
        int migrated = 0;
        try (PreparedStatement ps =
                c.prepareStatement("UPDATE ai_model_config SET api_key=? WHERE id=?")) {
            for (Object[] row : rows) {
                String value = (String) row[1];
                if (crypto.isEncrypted(value)) continue;
                ps.setString(1, crypto.encrypt(value));
                ps.setLong(2, (Long) row[0]);
                ps.executeUpdate();
                migrated++;
            }
        }
        if (migrated > 0)
            log.info("ai_model_config.api_key: {} legacy plaintext values encrypted", migrated);
    }

    // ---------- 20261214.02 CHECK 约束 ----------
    private void addCheckConstraints(Connection c) throws Exception {
        String[][] checks = {
            {"patient_profile", "ck_patient_balance_nonneg", "balance >= 0"},
            {"bill", "ck_bill_amount_nonneg", "amount >= 0"},
            {"payment_record", "ck_payment_amount_nonneg", "amount >= 0"},
            // balance_ledger.amount 为带符号流水，只约束结余。
            {"balance_ledger", "ck_ledger_balance_after_nonneg", "balance_after >= 0"},
            {"exam_order", "ck_exam_fee_nonneg", "fee >= 0"},
            {"prescription", "ck_prescription_total_nonneg", "total_amount >= 0"},
            {"prescription_item", "ck_rx_item_price_nonneg", "unit_price >= 0 AND amount >= 0"},
            {"doctor", "ck_doctor_fee_nonneg", "registration_fee >= 0"},
            {
                "user_account",
                "ck_user_role_enum",
                "role IN ('admin','ops_admin','nurse','triage_nurse','receptionist','frontdesk',"
                        + "'clinical','clinical_lead','doctor','patient')"
            },
        };
        List<String> failures = new ArrayList<>();
        for (String[] check : checks) {
            if (!tableExists(c, check[0]) || constraintExists(c, check[1])) continue;
            try (Statement st = c.createStatement()) {
                st.execute(
                        "ALTER TABLE "
                                + check[0]
                                + " ADD CONSTRAINT "
                                + check[1]
                                + " CHECK ("
                                + check[2]
                                + ")");
            } catch (SQLException e) {
                failures.add(check[1] + ": " + e.getMessage());
            }
        }
        if (!failures.isEmpty()) {
            throw new SQLException(
                    "CHECK 约束未全部建立（多为存量脏数据，先跑 deploy/precheck-data.sql）: " + failures);
        }
    }

    // ---------- 20261214.03 外键与索引 ----------
    private void addForeignKeys(Connection c) throws Exception {
        // {表, 列, 引用表, 约束名}；孤儿风险高的表同样尝试，失败则保留索引并告警重试。
        String[][] fks = {
            {"doctor", "department_id", "department", "fk_doctor_department"},
            {"doctor_schedule", "doctor_id", "doctor", "fk_schedule_doctor"},
            {"doctor_schedule", "department_id", "department", "fk_schedule_department"},
            {"patient_profile", "user_id", "user_account", "fk_patient_user"},
            {"registration", "patient_id", "patient_profile", "fk_registration_patient"},
            {"registration", "department_id", "department", "fk_registration_department"},
            {"registration", "schedule_id", "doctor_schedule", "fk_registration_schedule"},
            {"bill", "patient_id", "patient_profile", "fk_bill_patient"},
            {"payment_record", "bill_id", "bill", "fk_payment_bill"},
            {"balance_ledger", "patient_id", "patient_profile", "fk_ledger_patient"},
            {"exam_order", "registration_id", "registration", "fk_exam_registration"},
            {"prescription", "registration_id", "registration", "fk_prescription_registration"},
            {"prescription_item", "prescription_id", "prescription", "fk_rx_item_prescription"},
            {"pharmacy_dispense", "prescription_id", "prescription", "fk_dispense_prescription"},
            {"medical_record", "registration_id", "registration", "fk_record_registration"},
            {"knowledge_doc", "base_id", "knowledge_base", "fk_knowledge_doc_base"},
            {"knowledge_segment", "doc_id", "knowledge_doc", "fk_knowledge_segment_doc"},
            {"care_episode", "patient_id", "patient_profile", "fk_episode_patient"},
            {"care_episode_event", "episode_id", "care_episode", "fk_episode_event_episode"},
            {"care_case_fact", "episode_id", "care_episode", "fk_case_fact_episode"},
            {"agent_task", "episode_id", "care_episode", "fk_agent_task_episode"},
            {"refresh_token", "user_id", "user_account", "fk_refresh_token_user"},
        };
        List<String> failures = new ArrayList<>();
        for (String[] fk : fks) {
            if (!tableExists(c, fk[0]) || !tableExists(c, fk[2]) || constraintExists(c, fk[3]))
                continue;
            ensureIndex(c, fk[0], "idx_" + fk[3].substring(3), fk[1]);
            try (Statement st = c.createStatement()) {
                st.execute(
                        "ALTER TABLE "
                                + fk[0]
                                + " ADD CONSTRAINT "
                                + fk[3]
                                + " FOREIGN KEY ("
                                + fk[1]
                                + ") REFERENCES "
                                + fk[2]
                                + "(id)");
            } catch (SQLException e) {
                failures.add(fk[3] + ": " + e.getMessage());
            }
        }
        if (!failures.isEmpty()) {
            throw new SQLException("外键未全部建立（多为孤儿数据，先跑 deploy/precheck-data.sql）: " + failures);
        }
    }

    // ---------- 20261214.04 挂号活动状态唯一性 ----------
    /**
     * 旧唯一键含 status：同一时段可并存 AWAITING_PAYMENT+PAID 两张活动单， 且重复取消会撞键。改为生成列 active_key：仅活动状态
     * （AWAITING_PAYMENT/PAID/CHECKED_IN）生成键值，终态为 NULL； 唯一索引对 NULL 不冲突（MySQL/H2 一致），故终态多行共存、重复取消不撞键，
     * 活动单同患者+医生+日期+时段至多一张。
     */
    private void registrationActiveUniqueness(Connection c) throws Exception {
        if (!tableExists(c, "registration")) return;
        if (!columnExists(c, "registration", "active_key")) {
            String expr =
                    "CASE WHEN status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN') "
                            + "THEN CONCAT(patient_id, '-', work_date, '-', period) ELSE NULL END";
            try (Statement st = c.createStatement()) {
                // 不写 STORED：H2 不接受该关键字，MySQL 默认 VIRTUAL 生成列同样可建唯一索引。
                st.execute(
                        "ALTER TABLE registration ADD COLUMN active_key VARCHAR(128) "
                                + "GENERATED ALWAYS AS ("
                                + expr
                                + ")");
            }
        }
        // 先建新唯一索引成功后再删旧键，避免脏数据时两头落空。
        if (!indexExists(c, "registration", "uk_reg_active_slot")) {
            try (Statement st = c.createStatement()) {
                st.execute("CREATE UNIQUE INDEX uk_reg_active_slot ON registration(active_key)");
            }
        }
        dropIndexIfExists(c, "registration", "uk_reg_patient_active");
        dropIndexIfExists(c, "registration", "uk_reg_patient");
    }

    // ---------- 20261216.01 唯一口径收敛：同一患者同一天同一时段仅一张活动挂号（不区分医生） ----------
    private void registrationActiveUniquenessByPatientSlot(Connection c) throws Exception {
        if (!tableExists(c, "registration") || !columnExists(c, "registration", "active_key"))
            return;
        String product = c.getMetaData().getDatabaseProductName();
        if (product == null || !product.toLowerCase().contains("mysql")) return;
        String expr = null;
        try (PreparedStatement ps =
                        c.prepareStatement(
                                "SELECT GENERATION_EXPRESSION FROM information_schema.columns "
                                        + "WHERE table_schema=DATABASE() AND table_name='registration' AND column_name='active_key'");
                ResultSet rs = ps.executeQuery()) {
            if (rs.next()) expr = rs.getString(1);
        }
        if (expr != null && expr.contains("doctor_id")) {
            try (Statement st = c.createStatement()) {
                try {
                    st.execute("DROP INDEX uk_reg_active_slot ON registration");
                } catch (SQLException ignored) {
                }
                st.execute("ALTER TABLE registration DROP COLUMN active_key");
            }
        }
        registrationActiveUniqueness(c);
    }

    // ---------- 20261216.02 候补活动唯一性：同一患者同一科室同一天同一时段仅一条活动候补 ----------
    private void waitlistActiveUniqueness(Connection c) throws Exception {
        if (!tableExists(c, "schedule_waitlist")) return;
        // 存量重复先确定性去重：同组优先保留 PROMOTED，其次保留最早登记行，其余取消。
        java.util.Map<String, List<long[]>> groups = new java.util.LinkedHashMap<>();
        try (Statement st = c.createStatement();
                ResultSet rs =
                        st.executeQuery(
                                "SELECT id, patient_id, department_id, work_date, period, status "
                                        + "FROM schedule_waitlist WHERE status IN ('WAITING','PROMOTED') ORDER BY id ASC")) {
            while (rs.next()) {
                String key =
                        rs.getLong(2)
                                + "-"
                                + rs.getLong(3)
                                + "-"
                                + rs.getString(4)
                                + "-"
                                + rs.getString(5);
                boolean promoted = "PROMOTED".equalsIgnoreCase(rs.getString(6));
                groups.computeIfAbsent(key, ignored -> new ArrayList<>())
                        .add(new long[] {rs.getLong(1), promoted ? 0L : 1L});
            }
        }
        int cancelled = 0;
        try (PreparedStatement ps =
                c.prepareStatement(
                        "UPDATE schedule_waitlist SET status='CANCELLED', update_time=CURRENT_TIMESTAMP, note=? "
                                + "WHERE id=? AND status IN ('WAITING','PROMOTED')")) {
            for (List<long[]> group : groups.values()) {
                if (group.size() <= 1) continue;
                group.sort(
                        (a, b) ->
                                a[1] != b[1] ? Long.compare(a[1], b[1]) : Long.compare(a[0], b[0]));
                for (int i = 1; i < group.size(); i++) {
                    ps.setString(1, "迁移去重：同一时段存在重复活动候补，已自动取消多余记录");
                    ps.setLong(2, group.get(i)[0]);
                    cancelled += ps.executeUpdate();
                }
            }
        }
        if (!columnExists(c, "schedule_waitlist", "active_key")) {
            String expr =
                    "CASE WHEN status IN ('WAITING','PROMOTED') "
                            + "THEN CONCAT(patient_id, '-', department_id, '-', work_date, '-', period) ELSE NULL END";
            try (Statement st = c.createStatement()) {
                st.execute(
                        "ALTER TABLE schedule_waitlist ADD COLUMN active_key VARCHAR(128) "
                                + "GENERATED ALWAYS AS ("
                                + expr
                                + ")");
            }
        }
        if (!indexExists(c, "schedule_waitlist", "uk_waitlist_active_slot")) {
            try (Statement st = c.createStatement()) {
                st.execute(
                        "CREATE UNIQUE INDEX uk_waitlist_active_slot ON schedule_waitlist(active_key)");
            }
        }
        if (cancelled > 0) {
            log.info(
                    "schedule_waitlist: {} duplicate active rows cancelled before unique index",
                    cancelled);
        }
    }

    // ---------- 20261216.03 挂号支付窗口计时起点：改约可重置而不改写挂号创建时间 ----------
    private void registrationPaymentStart(Connection c) throws Exception {
        if (!tableExists(c, "registration")) return;
        if (!columnExists(c, "registration", "payment_started_at")) {
            try (Statement st = c.createStatement()) {
                st.execute(
                        "ALTER TABLE registration ADD COLUMN payment_started_at DATETIME DEFAULT NULL");
            }
        }
        try (Statement st = c.createStatement()) {
            st.execute(
                    "UPDATE registration SET payment_started_at=create_time WHERE payment_started_at IS NULL");
        }
    }

    // ---------- 基础设施 ----------
    private void ensureMigrationTable(Connection c) throws SQLException {
        try (Statement st = c.createStatement()) {
            st.execute(
                    "CREATE TABLE IF NOT EXISTS schema_migration ("
                            + "version VARCHAR(32) NOT NULL, name VARCHAR(128) NOT NULL, "
                            + "applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (version))");
        }
    }

    private boolean alreadyApplied(Connection c, String version) throws SQLException {
        try (PreparedStatement ps =
                c.prepareStatement("SELECT COUNT(*) FROM schema_migration WHERE version=?")) {
            ps.setString(1, version);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() && rs.getInt(1) > 0;
            }
        }
    }

    private void recordApplied(Connection c, Migration m) throws SQLException {
        try (PreparedStatement ps =
                c.prepareStatement("INSERT INTO schema_migration (version, name) VALUES (?, ?)")) {
            ps.setString(1, m.version());
            ps.setString(2, m.name());
            ps.executeUpdate();
        }
    }

    private boolean tableExists(Connection c, String table) throws SQLException {
        try (ResultSet rs =
                c.getMetaData().getTables(c.getCatalog(), null, table, new String[] {"TABLE"})) {
            if (rs.next()) return true;
        }
        try (ResultSet rs =
                c.getMetaData()
                        .getTables(null, null, table.toUpperCase(), new String[] {"TABLE"})) {
            return rs.next();
        }
    }

    private boolean columnExists(Connection c, String table, String column) throws SQLException {
        try (ResultSet rs = c.getMetaData().getColumns(c.getCatalog(), null, table, column)) {
            if (rs.next()) return true;
        }
        try (ResultSet rs =
                c.getMetaData().getColumns(null, null, table.toUpperCase(), column.toUpperCase())) {
            return rs.next();
        }
    }

    private boolean constraintExists(Connection c, String name) {
        String[] queries = {
            "SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_name=?",
            "SELECT COUNT(*) FROM information_schema.table_constraints WHERE UPPER(constraint_name)=UPPER(?)"
        };
        for (String sql : queries) {
            try (PreparedStatement ps = c.prepareStatement(sql)) {
                ps.setString(1, name);
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next() && rs.getInt(1) > 0) return true;
                }
            } catch (SQLException ignored) {
                // 方言差异时按不存在处理，ALTER 失败会被上层记录告警。
            }
        }
        return false;
    }

    private boolean indexExists(Connection c, String table, String index) {
        try (ResultSet rs =
                c.getMetaData().getIndexInfo(c.getCatalog(), null, table, false, false)) {
            while (rs.next()) {
                if (index.equalsIgnoreCase(rs.getString("INDEX_NAME"))) return true;
            }
        } catch (SQLException ignored) {
        }
        try (ResultSet rs =
                c.getMetaData().getIndexInfo(null, null, table.toUpperCase(), false, false)) {
            while (rs.next()) {
                if (index.equalsIgnoreCase(rs.getString("INDEX_NAME"))) return true;
            }
        } catch (SQLException ignored) {
        }
        return false;
    }

    private void ensureIndex(Connection c, String table, String index, String column) {
        if (indexExists(c, table, index)) return;
        try (Statement st = c.createStatement()) {
            st.execute("CREATE INDEX " + index + " ON " + table + "(" + column + ")");
        } catch (SQLException e) {
            log.warn("create index {} on {} failed: {}", index, table, e.getMessage());
        }
    }

    private void dropIndexIfExists(Connection c, String table, String index) {
        // MySQL 唯一键是索引；H2 中 UNIQUE KEY 建的是约束（索引名带后缀），两种都试。
        String[] candidates =
                isMysql(c)
                        ? new String[] {"ALTER TABLE " + table + " DROP INDEX " + index}
                        : new String[] {
                            "ALTER TABLE " + table + " DROP CONSTRAINT IF EXISTS " + index,
                            "DROP INDEX IF EXISTS " + index
                        };
        for (String sql : candidates) {
            try (Statement st = c.createStatement()) {
                st.execute(sql);
            } catch (SQLException e) {
                log.warn(
                        "drop index {} on {} via [{}] failed: {}",
                        index,
                        table,
                        sql,
                        e.getMessage());
            }
        }
    }

    private void widenColumn(Connection c, String table, String column, int length) {
        String sql =
                isMysql(c)
                        ? "ALTER TABLE "
                                + table
                                + " MODIFY COLUMN "
                                + column
                                + " VARCHAR("
                                + length
                                + ")"
                        : "ALTER TABLE "
                                + table
                                + " ALTER COLUMN "
                                + column
                                + " VARCHAR("
                                + length
                                + ")";
        try (Statement st = c.createStatement()) {
            st.execute(sql);
        } catch (SQLException e) {
            log.warn("widen {}.{} failed: {}", table, column, e.getMessage());
        }
    }

    // ---------- 20261230.01 knowledge_segment 向量模型与维度版本化 ----------
    private void knowledgeSegmentEmbeddingVersion(Connection c) throws Exception {
        if (!tableExists(c, "knowledge_segment")) return;
        try (Statement st = c.createStatement()) {
            if (!columnExists(c, "knowledge_segment", "embedding_model")) {
                st.execute("ALTER TABLE knowledge_segment ADD COLUMN embedding_model VARCHAR(64)");
            }
            if (!columnExists(c, "knowledge_segment", "embedding_dim")) {
                st.execute("ALTER TABLE knowledge_segment ADD COLUMN embedding_dim INT");
            }
        }
    }

    private boolean isMysql(Connection c) {
        try {
            return c.getMetaData().getDatabaseProductName().toLowerCase().contains("mysql");
        } catch (SQLException e) {
            return false;
        }
    }
}
