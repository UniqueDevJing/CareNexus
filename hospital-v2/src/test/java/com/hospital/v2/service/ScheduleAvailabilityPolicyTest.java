package com.hospital.v2.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

class ScheduleAvailabilityPolicyTest {
    private final LocalDate today = LocalDate.of(2026, 12, 3);

    @Test
    void todayMorningExpiresAtNoon() {
        assertTrue(ScheduleAvailabilityPolicy.isBookable(today, "AM",
                LocalDateTime.of(2026, 12, 3, 11, 59)));
        assertFalse(ScheduleAvailabilityPolicy.isBookable(today, "AM",
                LocalDateTime.of(2026, 12, 3, 12, 0)));
        assertFalse(ScheduleAvailabilityPolicy.isBookable(today, "AM",
                LocalDateTime.of(2026, 12, 3, 21, 0)));
    }

    @Test
    void todayAfternoonExpiresAtSixPmAndTomorrowRemainsBookable() {
        assertTrue(ScheduleAvailabilityPolicy.isBookable(today, "PM",
                LocalDateTime.of(2026, 12, 3, 17, 59)));
        assertFalse(ScheduleAvailabilityPolicy.isBookable(today, "PM",
                LocalDateTime.of(2026, 12, 3, 18, 0)));
        assertTrue(ScheduleAvailabilityPolicy.isBookable(today.plusDays(1), "AM",
                LocalDateTime.of(2026, 12, 3, 21, 0)));
    }
}
