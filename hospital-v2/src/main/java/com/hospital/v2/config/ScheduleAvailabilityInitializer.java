package com.hospital.v2.config;

import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

/**
 * 演示环境的号源自愈：数据包中的固定日期会自然过期，导致“智能分诊成功但永远无号源”。
 * 排班自愈由 hospital.schedule.seed-demo 控制（mysql 生产默认关闭且非 validation 开启会启动失败），
 * 只为没有任何未来可用排班的医生新增未来号源，不修改历史排班。
 * 补齐弱口令演示账号是更强的动作，单独门禁：本地 H2 演示可执行；
 * mysql profile 下仅 validation + demo-mode 同时成立时执行，真实生产永不创建演示账号。
 */
@Component
@Order(4)
public final class ScheduleAvailabilityInitializer implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final HospitalProps props;
    private final Environment environment;
    private final boolean demoMode;
    private final String environmentName;

    public ScheduleAvailabilityInitializer(JdbcTemplate jdbc, HospitalProps props,
                                           Environment environment,
                                           @Value("${hospital.demo-mode:false}") boolean demoMode,
                                           @Value("${hospital.environment:local}") String environmentName) {
        this.jdbc = jdbc;
        this.props = props;
        this.environment = environment;
        this.demoMode = demoMode;
        this.environmentName = environmentName;
    }

    private static final String DEMO_BCRYPT_123456 =
            "$2b$10$L3wrGhs7ygQYYc6q8TnbiuzxYNGR7gH636.tJ8puL4IkDUscaKzYq";

    @Override
    public void run(ApplicationArguments args) {
        ensureDemoRoleAccounts();
        ensureFutureDemoSchedules();
    }

    /** 兼容升级前初始化的演示库：补齐六角色体验账号（frontdesk / clinical / ops / nurse），不覆盖已有账号密码。 */
    private void ensureDemoRoleAccounts() {
        if (!props.getSchedule().isSeedDemo()) return;
        boolean isMysql = environment != null && environment.matchesProfiles("mysql");
        if (isMysql && !(demoMode && "validation".equalsIgnoreCase(
                environmentName == null ? "" : environmentName.trim()))) {
            return;
        }
        List<String[]> accounts = List.of(
                new String[]{"nurse", "导诊护士", "nurse", "13900000004"},
                new String[]{"frontdesk", "门诊服务台", "receptionist", "13900000005"},
                new String[]{"clinical", "临床负责人", "clinical_lead", "13900000006"},
                new String[]{"ops", "平台运营", "ops_admin", "13900000007"}
        );
        for (String[] acc : accounts) {
            Integer exists = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM user_account WHERE username=?", Integer.class, acc[0]);
            if (exists != null && exists > 0) continue;
            jdbc.update("INSERT INTO user_account (username, password, real_name, role, phone) VALUES (?, ?, ?, ?, ?)",
                    acc[0], DEMO_BCRYPT_123456, acc[1], acc[2], acc[3]);
        }
    }

    private void ensureFutureDemoSchedules() {
        if (!props.getSchedule().isSeedDemo()) return;
        List<Map<String, Object>> doctors = jdbc.queryForList("SELECT id, department_id FROM doctor ORDER BY id");
        String today = LocalDate.now(ZoneId.of("Asia/Shanghai")).toString();
        LocalDate from = LocalDate.parse(today).plusDays(1);
        for (Map<String, Object> doctor : doctors) {
            long doctorId = ((Number) doctor.get("id")).longValue();
            long departmentId = ((Number) doctor.get("department_id")).longValue();
            List<Map<String, Object>> candidates = jdbc.queryForList(
                    "SELECT work_date, period FROM doctor_schedule WHERE doctor_id=? AND status=1 "
                            + "AND remain_num>0 AND work_date>=?", doctorId, today);
            boolean hasBookable = candidates.stream()
                    .anyMatch(row -> ScheduleAvailabilityPolicy.isBookable(row.get("work_date"), row.get("period")));
            if (hasBookable) continue;
            for (int offset = 0; offset < 7; offset++) {
                LocalDate date = from.plusDays(offset);
                addIfMissing(doctorId, departmentId, date, "AM");
                addIfMissing(doctorId, departmentId, date, "PM");
            }
        }
    }

    private void addIfMissing(long doctorId, long departmentId, LocalDate date, String period) {
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM doctor_schedule WHERE doctor_id=? AND work_date=? AND period=?",
                Integer.class, doctorId, date, period);
        if (exists != null && exists > 0) return;
        int quota = ScheduleAvailabilityPolicy.defaultQuotaFor(departmentId, period);
        jdbc.update("INSERT INTO doctor_schedule "
                        + "(doctor_id, department_id, work_date, period, total_num, remain_num, status) "
                        + "VALUES (?, ?, ?, ?, ?, ?, 1)",
                doctorId, departmentId, date, period, quota, quota);
    }
}
