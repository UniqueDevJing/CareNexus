package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import com.hospital.v2.security.AuthPrincipal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * HL7 FHIR R4 模拟对接与 HIS 防腐层观测服务： 将本地 MySQL 排班、挂号与患者资源映射为标准 HL7 FHIR R4 JSON 资源， 用于在未接入真实医院内网 HIS
 * 前验证协议格式、同步延迟与审计追踪。
 */
@Service
public class FhirR4Service {
    private final Db db;
    private final PaymentService payments;

    public FhirR4Service(Db db, PaymentService payments) {
        this.db = db;
        this.payments = payments;
    }

    public Map<String, Object> capabilityStatement() {
        Map<String, Object> cs = new LinkedHashMap<>();
        cs.put("resourceType", "CapabilityStatement");
        cs.put("status", "active");
        cs.put("kind", "instance");
        cs.put("fhirVersion", "4.0.1");
        cs.put("format", List.of("json"));
        cs.put("software", Map.of("name", "CareNexus-HIS-Simulation-Adapter", "version", "1.0.0"));
        cs.put(
                "implementation",
                Map.of("description", "模拟三甲医院 HIS / HL7 FHIR R4 排班与预约网关（非真实医院内网）"));
        cs.put(
                "description",
                "只读模拟映射。Appointment 未提供 from/to 时默认仅返回就诊日期在今日前后 30 天内、最多 20 条记录；"
                        + "可用 patientId/status/from/to 过滤，limit 上限 100。");
        cs.put(
                "rest",
                List.of(
                        Map.of(
                                "mode",
                                "server",
                                "resource",
                                List.of(
                                        Map.of(
                                                "type",
                                                "Slot",
                                                "interaction",
                                                List.of(Map.of("code", "search-type")),
                                                "searchParam",
                                                List.of(
                                                        Map.of(
                                                                "name",
                                                                "departmentId",
                                                                "type",
                                                                "token"))),
                                        Map.of(
                                                "type",
                                                "Appointment",
                                                "interaction",
                                                List.of(Map.of("code", "search-type")),
                                                "searchParam",
                                                List.of(
                                                        Map.of(
                                                                "name",
                                                                "patientId",
                                                                "type",
                                                                "reference"),
                                                        Map.of("name", "status", "type", "token"),
                                                        Map.of("name", "from", "type", "date"),
                                                        Map.of("name", "to", "type", "date"),
                                                        Map.of(
                                                                "name", "limit", "type",
                                                                "number")))))));
        return cs;
    }

    public Map<String, Object> slotBundle(Long departmentId) {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        String sql =
                "SELECT s.id, s.doctor_id, s.department_id, s.work_date, s.period, s.total_num, s.remain_num, s.status, "
                        + "d.name AS doctor_name, dep.name AS department_name "
                        + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN department dep ON dep.id=s.department_id "
                        + "WHERE s.work_date>=:today "
                        + (departmentId != null ? "AND s.department_id=:dept " : "")
                        + "ORDER BY s.work_date, s.period, s.id LIMIT 30";
        Map<String, Object> params =
                departmentId != null
                        ? Map.of("today", today, "dept", departmentId)
                        : Map.of("today", today);
        List<Map<String, Object>> rows = db.query(sql, params);
        List<Map<String, Object>> entries = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            boolean free =
                    ((Number) row.get("status")).intValue() == 1
                            && ((Number) row.get("remain_num")).intValue() > 0;
            String date = String.valueOf(row.get("work_date"));
            boolean am = "AM".equalsIgnoreCase(String.valueOf(row.get("period")));
            Map<String, Object> slot = new LinkedHashMap<>();
            slot.put("resourceType", "Slot");
            slot.put("id", String.valueOf(row.get("id")));
            slot.put("status", free ? "free" : "busy");
            slot.put("start", date + (am ? "T08:00:00+08:00" : "T13:30:00+08:00"));
            slot.put("end", date + (am ? "T12:00:00+08:00" : "T18:00:00+08:00"));
            slot.put(
                    "serviceType",
                    List.of(Map.of("text", String.valueOf(row.get("department_name")))));
            slot.put(
                    "schedule",
                    Map.of(
                            "reference",
                            "Practitioner/" + row.get("doctor_id"),
                            "display",
                            String.valueOf(row.get("doctor_name"))));
            slot.put(
                    "comment",
                    "remain=" + row.get("remain_num") + "/total=" + row.get("total_num"));
            entries.add(
                    Map.of(
                            "fullUrl",
                            "urn:carenexus:fhir:Slot:" + row.get("id"),
                            "resource",
                            slot));
        }
        return bundle("searchset", entries);
    }

    public Map<String, Object> appointmentBundle() {
        return appointmentBundle(null, null, null, null, 20);
    }

    public Map<String, Object> appointmentBundle(
            Long patientId, String status, String from, String to, Integer limit) {
        StringBuilder sql =
                new StringBuilder(
                        "SELECT r.id, r.patient_id, r.doctor_id, r.department_id, r.schedule_id, r.work_date, r.period, r.status, "
                                + "dep.name AS department_name, doc.name AS doctor_name "
                                + "FROM registration r LEFT JOIN department dep ON dep.id=r.department_id "
                                + "LEFT JOIN doctor doc ON doc.id=r.doctor_id WHERE 1=1 ");
        Map<String, Object> params = new LinkedHashMap<>();
        if (patientId != null) {
            sql.append("AND r.patient_id=:patient ");
            params.put("patient", patientId);
        }
        if (status != null && !status.isBlank()) {
            String normalized = status.trim().toLowerCase(java.util.Locale.ROOT);
            sql.append("AND r.status=:status ");
            params.put(
                    "status",
                    switch (normalized) {
                        case "pending" -> "AWAITING_PAYMENT";
                        case "booked" -> "PAID";
                        case "fulfilled" -> "DONE";
                        case "cancelled" -> "CANCELLED";
                        default -> normalized.toUpperCase(java.util.Locale.ROOT);
                    });
        }
        boolean hasFrom = from != null && !from.isBlank();
        boolean hasTo = to != null && !to.isBlank();
        if (!hasFrom && !hasTo) {
            LocalDate today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE);
            sql.append("AND r.work_date BETWEEN :defaultFrom AND :defaultTo ");
            params.put("defaultFrom", today.minusDays(30));
            params.put("defaultTo", today.plusDays(30));
        }
        if (hasFrom) {
            LocalDate parsed = parseDate(from, "from");
            sql.append("AND r.work_date>=:from ");
            params.put("from", parsed);
        }
        if (hasTo) {
            LocalDate parsed = parseDate(to, "to");
            sql.append("AND r.work_date<=:to ");
            params.put("to", parsed);
        }
        int safeLimit = limit == null ? 20 : Math.max(1, Math.min(limit, 100));
        sql.append("ORDER BY r.id DESC LIMIT :limit");
        params.put("limit", safeLimit);
        List<Map<String, Object>> rows = db.query(sql.toString(), params);
        List<Map<String, Object>> entries = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            String rawStatus = String.valueOf(row.get("status"));
            String fhirStatus =
                    switch (rawStatus) {
                        case "DONE" -> "fulfilled";
                        case "CANCEL", "CANCELLED", "EXPIRED" -> "cancelled";
                        case "AWAITING_PAYMENT" -> "pending";
                        default -> "booked";
                    };
            Map<String, Object> appt = new LinkedHashMap<>();
            appt.put("resourceType", "Appointment");
            appt.put("id", String.valueOf(row.get("id")));
            appt.put("status", fhirStatus);
            appt.put(
                    "serviceType",
                    List.of(Map.of("text", String.valueOf(row.get("department_name")))));
            appt.put("slot", List.of(Map.of("reference", "Slot/" + row.get("schedule_id"))));
            appt.put(
                    "participant",
                    List.of(
                            Map.of(
                                    "actor",
                                    Map.of("reference", "Patient/" + row.get("patient_id")),
                                    "status",
                                    "accepted"),
                            Map.of(
                                    "actor",
                                    Map.of(
                                            "reference",
                                            "Practitioner/" + row.get("doctor_id"),
                                            "display",
                                            String.valueOf(row.get("doctor_name"))),
                                    "status",
                                    "accepted")));
            entries.add(
                    Map.of(
                            "fullUrl",
                            "urn:carenexus:fhir:Appointment:" + row.get("id"),
                            "resource",
                            appt));
        }
        return bundle("searchset", entries);
    }

    public Map<String, Object> gatewayStatus() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        Map<String, Object> counts =
                db.queryOne(
                        "SELECT (SELECT COUNT(*) FROM doctor_schedule WHERE work_date>=:today AND status=1) AS active_slots, "
                                + "(SELECT COUNT(*) FROM registration WHERE work_date>=:today AND status IN ('AWAITING_PAYMENT','PAID')) AS active_appointments, "
                                + "(SELECT COUNT(*) FROM payment_record WHERE channel IN ('WECHAT','ALIPAY','MEDICAL_INSURANCE')) AS sandbox_payments",
                        Map.of("today", today));
        List<Map<String, Object>> recentSyncs =
                db.query(
                        "SELECT id, operator, action, target, detail, create_time FROM operation_audit "
                                + "WHERE action IN ('HIS_FHIR_SYNC','SANDBOX_PAY_SUCCESS') ORDER BY id DESC LIMIT 10",
                        Map.of());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", "SIMULATED_HIS_FHIR_R4");
        out.put("fhirVersion", "4.0.1");
        out.put("counts", counts == null ? Map.of() : counts);
        out.put("recentEvents", recentSyncs);
        return out;
    }

    public Map<String, Object> simulateHisSync(AuthPrincipal principal) {
        // HIS 同步是演练写端点（写审计、冒充同步完成），仅演示环境可用；
        // 只读 FHIR 映射（metadata/Slot/Appointment）不受门禁影响。
        if (!payments.isDemoModeEffective()) {
            throw new BizException(403, "HIS/FHIR 同步演练仅在显式演示环境可用，当前环境已禁用");
        }
        long t0 = System.currentTimeMillis();
        Map<String, Object> slots = slotBundle(null);
        Map<String, Object> appts = appointmentBundle();
        long costMs = Math.max(1L, System.currentTimeMillis() - t0);
        int slotTotal = ((Number) slots.get("total")).intValue();
        int apptTotal = ((Number) appts.get("total")).intValue();
        String op = principal == null ? "ops" : principal.username();
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:op,:act,:tgt,:det)",
                Map.of(
                        "op",
                        op,
                        "act",
                        "HIS_FHIR_SYNC",
                        "tgt",
                        "fhir:r4:bundle",
                        "det",
                        "模拟 HIS/FHIR R4 同步完成：Slot="
                                + slotTotal
                                + "，Appointment="
                                + apptTotal
                                + "，耗时 "
                                + costMs
                                + " ms"));
        return Map.of(
                "status",
                "SYNCED",
                "fhirVersion",
                "4.0.1",
                "syncedSlots",
                slotTotal,
                "syncedAppointments",
                apptTotal,
                "costMs",
                costMs,
                "syncedAt",
                OffsetDateTime.now(ZoneOffset.ofHours(8)).toString());
    }

    private LocalDate parseDate(String value, String field) {
        try {
            return LocalDate.parse(value.trim());
        } catch (RuntimeException e) {
            throw new BizException("FHIR 查询参数 " + field + " 必须是 YYYY-MM-DD 日期");
        }
    }

    private Map<String, Object> bundle(String type, List<Map<String, Object>> entries) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("resourceType", "Bundle");
        b.put("type", type);
        b.put("timestamp", OffsetDateTime.now(ZoneOffset.ofHours(8)).toString());
        b.put("total", entries.size());
        b.put("entry", entries);
        return b;
    }
}
