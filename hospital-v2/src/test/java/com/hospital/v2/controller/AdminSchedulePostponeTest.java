package com.hospital.v2.controller;

import static org.junit.jupiter.api.Assertions.*;

import com.hospital.v2.common.Result;
import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** R3 回归：排班顺延不再因目标日期存在软删（status=0）排班而静默跳过。 */
@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:admin_schedule_postpone;MODE=MySQL;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE",
            "hospital.security.rate-limit.enabled=false"
        })
class AdminSchedulePostponeTest {
    @Autowired AdminController admin;
    @Autowired Db db;

    @Test
    @SuppressWarnings("unchecked")
    void postponeRevivesSoftDeletedTargetSlot() {
        LocalDate sourceDate = LocalDate.now().plusDays(60);
        LocalDate targetDate = sourceDate.plusDays(3);
        db.insert(
                "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                        + "VALUES(1,1,:date,'AM',12,9,1)",
                Map.of("date", sourceDate));
        long softDeletedId =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',5,0,0)",
                        Map.of("date", targetDate));

        Result<?> result = admin.schedulePostpone(1L, sourceDate.toString(), 3);
        Map<String, Object> data = (Map<String, Object>) result.data();
        assertEquals(0, ((Number) data.get("created")).intValue());
        assertEquals(1, ((Number) data.get("revived")).intValue());
        assertEquals(0, ((Number) data.get("skipped")).intValue());

        Map<String, Object> revived =
                db.queryOne(
                        "SELECT status, total_num, remain_num, department_id FROM doctor_schedule WHERE id=:id",
                        Map.of("id", softDeletedId));
        assertEquals(1, ((Number) revived.get("status")).intValue());
        assertEquals(12, ((Number) revived.get("total_num")).intValue());
        assertEquals(12, ((Number) revived.get("remain_num")).intValue());
        assertEquals(1, ((Number) revived.get("department_id")).intValue());
    }

    @Test
    @SuppressWarnings("unchecked")
    void postponeSkipsActiveTargetWithoutMutatingIt() {
        LocalDate sourceDate = LocalDate.now().plusDays(80);
        LocalDate targetDate = sourceDate.plusDays(3);
        db.insert(
                "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                        + "VALUES(1,1,:date,'AM',10,8,1)",
                Map.of("date", sourceDate));
        long existingId =
                db.insert(
                        "INSERT INTO doctor_schedule(doctor_id,department_id,work_date,period,total_num,remain_num,status) "
                                + "VALUES(1,1,:date,'AM',9,7,1)",
                        Map.of("date", targetDate));

        Result<?> result = admin.schedulePostpone(1L, sourceDate.toString(), 3);
        Map<String, Object> data = (Map<String, Object>) result.data();
        assertEquals(1, ((Number) data.get("created")).intValue());
        assertEquals(0, ((Number) data.get("revived")).intValue());
        assertEquals(1, ((Number) data.get("skipped")).intValue());

        Map<String, Object> existing =
                db.queryOne(
                        "SELECT status, total_num, remain_num FROM doctor_schedule WHERE id=:id",
                        Map.of("id", existingId));
        assertEquals(1, ((Number) existing.get("status")).intValue());
        assertEquals(9, ((Number) existing.get("total_num")).intValue());
        assertEquals(7, ((Number) existing.get("remain_num")).intValue());
    }
}
