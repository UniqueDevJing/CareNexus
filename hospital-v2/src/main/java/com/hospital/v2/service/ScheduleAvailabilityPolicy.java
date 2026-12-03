package com.hospital.v2.service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

/**
 * 统一处理门诊号源的时间边界。
 * 排班表只有 AM/PM 时段，因此当天上午在 12:00 截止、下午在 18:00 截止；
 * 截止后不能继续展示或提交该时段，避免数据库只按日期判断导致过期号源出现。
 */
public final class ScheduleAvailabilityPolicy {
    public static final ZoneId HOSPITAL_ZONE = ZoneId.of("Asia/Shanghai");
    private static final LocalTime AM_END = LocalTime.NOON;
    private static final LocalTime PM_END = LocalTime.of(18, 0);

    private ScheduleAvailabilityPolicy() {}

    public static boolean isBookable(Object workDate, Object period) {
        return isBookable(workDate, period, LocalDateTime.now(HOSPITAL_ZONE));
    }

    static boolean isBookable(Object workDate, Object period, LocalDateTime now) {
        if (workDate == null || period == null) return false;
        final LocalDate date;
        try {
            date = LocalDate.parse(String.valueOf(workDate));
        } catch (RuntimeException ex) {
            return false;
        }
        if (date.isAfter(now.toLocalDate())) return true;
        if (date.isBefore(now.toLocalDate())) return false;
        return switch (String.valueOf(period).trim().toUpperCase()) {
            case "AM" -> now.toLocalTime().isBefore(AM_END);
            case "PM" -> now.toLocalTime().isBefore(PM_END);
            default -> false;
        };
    }

    public static List<Map<String, Object>> filter(List<Map<String, Object>> rows) {
        return rows.stream()
                .filter(row -> isBookable(row.get("work_date"), row.get("period")))
                .toList();
    }
}
