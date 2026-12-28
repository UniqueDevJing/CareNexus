package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.hospital.v2.dao.Db;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:hospital_dashboard_health;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
class DashboardToolHealthTest {
    @Autowired DashboardService dashboard;
    @Autowired Db db;

    @Test
    void aggregatesPerToolLatencyAndFailureRate() {
        db.update(
                "INSERT INTO mcp_tool_call_log (tool_code, source, input_json, output_json, status, cost_ms) "
                        + "VALUES ('dept_probe', 'agent', '{}', '{}', 'SUCCESS', 10), "
                        + "('dept_probe', 'agent', '{}', '{}', 'SUCCESS', 20), "
                        + "('dept_probe', 'agent', '{}', '{}', 'FAILED', 100)",
                Map.of());

        List<Map<String, Object>> health = dashboard.toolHealth();
        assertFalse(health.isEmpty());
        Map<String, Object> probe =
                health.stream()
                        .filter(m -> "dept_probe".equals(m.get("toolCode")))
                        .findFirst()
                        .orElseThrow();
        assertEquals(3L, probe.get("totalCalls"));
        assertEquals(1L, probe.get("failedCalls"));
        assertEquals(33.3, probe.get("failureRate"));
        assertTrue(
                ((Number) probe.get("p95Ms")).longValue()
                        >= ((Number) probe.get("p50Ms")).longValue());
        assertTrue(dashboard.overview().containsKey("toolHealth"));
    }
}
