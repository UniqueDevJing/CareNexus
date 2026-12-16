package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** P2：候补优先级由服务端按分诊紧急度决定，join 入口不再接受客户端 priority， 因此患者无法自报高优先级插队；同级仍按登记顺序（id ASC）FIFO。 */
class WaitlistPriorityTest {

    @Test
    void serverPriorityMapping() {
        assertEquals(3, WaitlistService.serverPriority("EMERGENCY", false));
        assertEquals(3, WaitlistService.serverPriority("ROUTINE", true));
        assertEquals(2, WaitlistService.serverPriority("URGENT_TODAY", false));
        assertEquals(1, WaitlistService.serverPriority("ROUTINE", false));
        assertEquals(1, WaitlistService.serverPriority(null, false));
    }

    @Test
    void joinPersistsServerDerivedPriority() {
        // EMERGENCY+红旗候补急诊科：服务端落库优先级 3；ROUTINE 为 1。
        // URGENT_TODAY 的 2 由上方纯函数映射覆盖（join 成功路径受当日时段截止影响，不做时间依赖断言）。
        assertEquals(3, joinAndCapturePriority("EMERGENCY", 1));
        assertEquals(1, joinAndCapturePriority("ROUTINE", 0));
    }

    private int joinAndCapturePriority(String urgency, int redFlag) {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM triage_suggestion"), anyMap()))
                .thenReturn(
                        Map.of(
                                "patient_id",
                                1L,
                                "status",
                                "CONFIRMED",
                                "red_flag",
                                redFlag,
                                "urgency_level",
                                urgency));
        when(db.queryOne(contains("FROM schedule_waitlist WHERE patient_id"), anyMap()))
                .thenReturn(null);
        when(db.queryOne(contains("SELECT code FROM department"), anyMap()))
                .thenReturn(Map.of("code", "emerg"));
        when(db.insert(anyString(), anyMap())).thenReturn(99L);
        when(db.queryOne(contains("FROM schedule_waitlist w"), anyMap()))
                .thenReturn(Map.of("id", 99L, "status", "WAITING"));

        String date =
                LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(1).toString();
        new WaitlistService(db).join(1L, 7L, 1L, null, date, "AM");

        ArgumentCaptor<Map<String, Object>> params = ArgumentCaptor.forClass(Map.class);
        verify(db).insert(contains("INSERT INTO schedule_waitlist"), params.capture());
        return ((Number) params.getValue().get("priority")).intValue();
    }

    @Test
    void uniqueIndexDuplicateMapsToFriendlyMessage() {
        Db db = mock(Db.class);
        when(db.queryOne(contains("FROM triage_suggestion"), anyMap()))
                .thenReturn(
                        Map.of(
                                "patient_id",
                                1L,
                                "status",
                                "CONFIRMED",
                                "red_flag",
                                0,
                                "urgency_level",
                                "ROUTINE"));
        when(db.queryOne(contains("FROM schedule_waitlist WHERE patient_id"), anyMap()))
                .thenReturn(null);
        when(db.queryOne(contains("SELECT code FROM department"), anyMap()))
                .thenReturn(Map.of("code", "resp"));
        when(db.insert(anyString(), anyMap()))
                .thenThrow(
                        new org.springframework.dao.DuplicateKeyException(
                                "uk_waitlist_active_slot"));
        String date =
                LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).plusDays(1).toString();
        com.hospital.v2.common.BizException e =
                assertThrows(
                        com.hospital.v2.common.BizException.class,
                        () -> new WaitlistService(db).join(1L, 7L, 1L, null, date, "AM"));
        assertTrue(e.getMessage().contains("请勿重复登记"), e.getMessage());
    }
}
