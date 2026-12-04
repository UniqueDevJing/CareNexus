package com.hospital.v2.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * 挂号支付窗口。过期释放调度器和患者端倒计时必须读同一份时长与时区，
 * 否则页面会显示一个和真实作废时间不一致的截止时刻。
 */
@Component
public class PaymentWindow {
    public static final ZoneId HOSPITAL_ZONE = ZoneId.of("Asia/Shanghai");
    private final int minutes;

    public PaymentWindow(@Value("${hospital.payment.window-minutes:15}") int minutes) {
        this.minutes = Math.max(1, minutes);
    }

    public int minutes() {
        return minutes;
    }

    public LocalDateTime now() {
        return LocalDateTime.now(HOSPITAL_ZONE);
    }

    public LocalDateTime deadlineFrom(Object createdAt) {
        LocalDateTime created = toLocalDateTime(createdAt);
        return created == null ? null : created.plusMinutes(minutes);
    }

    public static LocalDateTime toLocalDateTime(Object value) {
        if (value instanceof LocalDateTime dateTime) return dateTime;
        if (value instanceof java.sql.Timestamp timestamp) return timestamp.toLocalDateTime();
        return null;
    }
}
