package com.hospital.v2.service;

import com.hospital.v2.dao.Db;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 挂号支付窗口。过期释放调度器和患者端倒计时必须读同一份时长与时区， 否则页面会显示一个和真实作废时间不一致的截止时刻。 */
@Component
public class PaymentWindow {
    public static final ZoneId HOSPITAL_ZONE = ZoneId.of("Asia/Shanghai");
    private final int minutes;
    private final Db db;

    public PaymentWindow(Db db, @Value("${hospital.payment.window-minutes:15}") int minutes) {
        this.db = db;
        this.minutes = Math.max(1, minutes);
    }

    public int minutes() {
        return minutes;
    }

    public LocalDateTime now() {
        // 以数据库时间为准，避免数据库时区与 JVM 时区不一致导致支付窗口误判。
        Map<String, Object> row =
                db.queryOne("SELECT CAST(CURRENT_TIMESTAMP AS DATETIME) AS db_now", Map.of());
        Object rawNow = row == null || row.isEmpty() ? null : row.values().iterator().next();
        LocalDateTime dbNow = toLocalDateTime(rawNow);
        return dbNow == null ? LocalDateTime.now(HOSPITAL_ZONE) : dbNow;
    }

    public LocalDateTime deadlineFrom(Object createdAt) {
        LocalDateTime created = toLocalDateTime(createdAt);
        return created == null ? null : created.plusMinutes(minutes);
    }

    /** 支付窗口优先从改约等场景重置的计时起点算起，缺省回退到挂号创建时间。 */
    public LocalDateTime deadlineFrom(Object paymentStartedAt, Object createdAt) {
        Object basis = paymentStartedAt == null ? createdAt : paymentStartedAt;
        return deadlineFrom(basis);
    }

    public static LocalDateTime toLocalDateTime(Object value) {
        if (value instanceof LocalDateTime dateTime) return dateTime;
        if (value instanceof java.sql.Timestamp timestamp) return timestamp.toLocalDateTime();
        if (value instanceof java.time.OffsetDateTime offset) return offset.toLocalDateTime();
        if (value instanceof java.time.ZonedDateTime zoned) return zoned.toLocalDateTime();
        if (value instanceof java.util.Date date)
            return new java.sql.Timestamp(date.getTime()).toLocalDateTime();
        return null;
    }
}
