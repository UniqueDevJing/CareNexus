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
    public static final int MAX_ELASTIC_TOTAL_QUOTA = 35;

    /**
     * 按科室需求热度与就诊时段差异化核定基础号源配额：
     * 热门门诊（呼吸/心内/消化/神内，dept 1~4）上午高峰核定 24 号、下午 20 号；
     * 其余科室上午 20 号、下午 16 号，避免一刀切造成早高峰拥堵与下午闲置。
     */
    public static int defaultQuotaFor(long departmentId, String period) {
        boolean highDemandDept = departmentId >= 1 && departmentId <= 4;
        boolean isAm = "AM".equalsIgnoreCase(String.valueOf(period).trim());
        if (highDemandDept) return isAm ? 24 : 20;
        return isAm ? 20 : 16;
    }

    private ScheduleAvailabilityPolicy() {}

    public static boolean isBookable(Object workDate, Object period) {
        return isBookable(workDate, period, LocalDateTime.now(HOSPITAL_ZONE));
    }

    /** 到院签到只能发生在预约当天，不能把未来预约提前签到，也不能把过号预约伪装成已到院。 */
    public static boolean isCheckInOpen(Object workDate, Object period) {
        LocalDateTime now = LocalDateTime.now(HOSPITAL_ZONE);
        try {
            return LocalDate.parse(String.valueOf(workDate)).equals(now.toLocalDate())
                    && isBookable(workDate, period, now);
        } catch (RuntimeException ex) {
            return false;
        }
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
