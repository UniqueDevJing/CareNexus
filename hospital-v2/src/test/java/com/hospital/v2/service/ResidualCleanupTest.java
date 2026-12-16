package com.hospital.v2.service;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import java.lang.reflect.Method;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** 阶段三补齐：范围外残余问题的回归门禁。 */
@SpringBootTest
class ResidualCleanupTest {
    @Autowired ClinicalOrderService orders;
    @Autowired MedicalRecordService records;
    @Autowired WaitlistService waitlist;
    @Autowired RegistrationService registrations;
    @Autowired FhirR4Service fhir;
    @Autowired Db db;

    private long paidRegistration(long daysAhead) {
        LocalDate date = LocalDate.now().plusDays(daysAhead);
        return db.insert(
                "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                        + "VALUES(1,1,1,1,:date,'AM','PAID','PAID')",
                Map.of("date", date));
    }

    @Test
    void examPricingComesFromServerCatalog() {
        long reg = paidRegistration(61);
        assertThrows(
                BizException.class,
                () ->
                        orders.createExam(
                                Map.of(
                                        "registrationId",
                                        reg,
                                        "patientId",
                                        1L,
                                        "itemName",
                                        "血常规",
                                        "itemCode",
                                        "UNKNOWN_ITEM",
                                        "fee",
                                        "0.01"),
                                1L),
                "目录外检查项目不得开立");
        assertThrows(
                BizException.class,
                () ->
                        orders.createExam(
                                Map.of(
                                        "registrationId",
                                        reg,
                                        "patientId",
                                        1L,
                                        "itemName",
                                        "血常规",
                                        "fee",
                                        "5.00"),
                                1L),
                "缺少目录编码不得开立");
        Map<String, Object> exam =
                orders.createExam(
                        Map.of(
                                "registrationId",
                                reg,
                                "patientId",
                                1L,
                                "itemName",
                                "篡改名称",
                                "itemCode",
                                "CBC",
                                "fee",
                                "0.01"),
                        1L);
        assertEquals(
                new java.math.BigDecimal("20.00"),
                new java.math.BigDecimal(String.valueOf(exam.get("fee"))),
                "检查费用必须取目录价");
        assertEquals("血常规", String.valueOf(exam.get("item_name")), "检查名称必须取目录名称");
    }

    @Test
    void recordSubmitRequiresDiagnosisAndTreatment() {
        long reg = paidRegistration(62);
        long recordId =
                db.insert(
                        "INSERT INTO medical_record(registration_id,patient_id,doctor_id,diagnosis,treatment,status) "
                                + "VALUES(:reg,1,1,'','  ','DRAFT')",
                        Map.of("reg", reg));
        BizException e = assertThrows(BizException.class, () -> records.submit(recordId, reg));
        assertTrue(e.getMessage().contains("诊断"), e.getMessage());
        assertEquals(
                "DRAFT",
                db.queryOne(
                                "SELECT status FROM medical_record WHERE id=:id",
                                Map.of("id", recordId))
                        .get("status"),
                "校验失败不得归档");
    }

    private long suggestion(int redFlag, long dept) {
        return db.insert(
                "INSERT INTO triage_suggestion(run_id,patient_id,department_id,doctor_id,confidence,red_flag,status) "
                        + "VALUES(1,1,:dept,1,0.90,:red,'CONFIRMED')",
                Map.of("dept", dept, "red", redFlag));
    }

    @Test
    void redFlagCannotWaitlistOrRegisterOrdinaryDepartment() {
        long red = suggestion(1, 1L);
        String date = LocalDate.now().plusDays(3).toString();
        assertThrows(
                BizException.class, () -> waitlist.join(1L, red, 1L, 1L, date, "AM"), "红旗不得候补普通门诊");
        assertThrows(BizException.class, () -> registrations.register(red, 1L), "红旗不得挂普通门诊");
        assertThrows(
                BizException.class,
                () -> waitlist.join(1L, null, 1L, 1L, date, "AM"),
                "候补必须绑定已确认分诊建议");
    }

    @Test
    void fhirSyncDrillIsDemoGatedButReadOnlyMappingStays() {
        // 测试环境未开启演示开关：演练写端点 403，只读映射可用
        BizException e = assertThrows(BizException.class, () -> fhir.simulateHisSync(null));
        assertEquals(403, e.getCode());
        assertEquals("CapabilityStatement", fhir.capabilityStatement().get("resourceType"));
        assertEquals("Bundle", fhir.slotBundle(null).get("resourceType"));
    }

    @SuppressWarnings("unchecked")
    private List<Long> appointmentIds(Map<String, Object> bundle) {
        List<Map<String, Object>> entries = (List<Map<String, Object>>) bundle.get("entry");
        return entries.stream()
                .map(
                        entry -> {
                            Map<String, Object> resource =
                                    (Map<String, Object>) entry.get("resource");
                            return Long.valueOf(String.valueOf(resource.get("id")));
                        })
                .toList();
    }

    @Test
    void fhirAppointmentSearchDefaultsToBoundedWindow() {
        LocalDate today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE);
        long oldId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(1,1,1,1,:date,'AM','CANCELLED','UNPAID')",
                        Map.of("date", today.minusDays(120)));
        long recentId =
                db.insert(
                        "INSERT INTO registration(patient_id,department_id,doctor_id,schedule_id,work_date,period,status,payment_status) "
                                + "VALUES(1,1,1,1,:date,'PM','CANCELLED','UNPAID')",
                        Map.of("date", today.plusDays(5)));
        List<Long> defaultIds = appointmentIds(fhir.appointmentBundle());
        assertFalse(defaultIds.contains(oldId), "无 from/to 时默认时间窗不应返回 120 天前的预约");
        assertTrue(defaultIds.contains(recentId), "默认时间窗应保留近日预约");
        assertTrue(
                appointmentIds(
                                fhir.appointmentBundle(
                                        null,
                                        null,
                                        today.minusDays(130).toString(),
                                        today.minusDays(110).toString(),
                                        50))
                        .contains(oldId),
                "显式 from/to 仍可查询历史时间窗");
        Map<String, Object> capability = fhir.capabilityStatement();
        assertTrue(
                String.valueOf(capability.get("description")).contains("30"),
                "CapabilityStatement 应说明默认时间窗");
    }

    @Test
    void missingHistoryRendersAsNotRecordedInPrompts() throws Exception {
        for (Class<?> type : new Class<?>[] {PreTriageService.class, ReActTriageAgent.class}) {
            Method m = type.getDeclaredMethod("recordedOrNot", Object.class);
            m.setAccessible(true);
            assertEquals("未记录", m.invoke(null, new Object[] {null}));
            assertEquals("未记录", m.invoke(null, "  "));
            assertEquals("未记录", m.invoke(null, "—"));
            assertEquals("青霉素过敏", m.invoke(null, "青霉素过敏"));
        }
    }
}
