package com.hospital.v2.port;

import com.hospital.v2.dao.Db;
import com.hospital.v2.service.ScheduleAvailabilityPolicy;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

/** 本地独立运行的排班与号源适配器。 */
@Component
public class StandaloneScheduleInventoryAdapter implements ScheduleInventoryPort {
    private final Db db;

    public StandaloneScheduleInventoryAdapter(Db db) {
        this.db = db;
    }

    @Override
    public List<Map<String, Object>> listAvailableSlots(long doctorId, long patientId, String today) {
        List<Map<String, Object>> slots = db.query("SELECT id, work_date, period, remain_num FROM doctor_schedule "
                        + "WHERE doctor_id=:doc AND status=1 AND remain_num>0 AND work_date>=:today "
                        + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                        + "AND r.doctor_id=:doc "
                        + "AND r.work_date=doctor_schedule.work_date AND r.period=doctor_schedule.period "
                        + "AND r.status NOT IN ('CANCEL','CANCELLED','EXPIRED')) "
                        + "ORDER BY work_date, period",
                Map.of("doc", doctorId, "today", today, "patient", patientId));
        return ScheduleAvailabilityPolicy.filter(slots);
    }

    @Override
    public Map<String, Object> findBookableSlot(Long scheduleId, long doctorId, long departmentId, long patientId, String today) {
        if (scheduleId == null) {
            return db.query("SELECT id, work_date, period FROM doctor_schedule WHERE doctor_id=:doc AND status=1 "
                            + "AND remain_num>0 AND work_date>=:today "
                            + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                            + "AND r.doctor_id=:doc "
                            + "AND r.work_date=doctor_schedule.work_date AND r.period=doctor_schedule.period "
                            + "AND r.status NOT IN ('CANCEL','CANCELLED','EXPIRED')) "
                            + "ORDER BY work_date, period",
                    Map.of("doc", doctorId, "today", today, "patient", patientId)).stream()
                    .filter(row -> ScheduleAvailabilityPolicy.isBookable(row.get("work_date"), row.get("period")))
                    .findFirst().orElse(null);
        }
        Map<String, Object> sched = db.queryOne(
                "SELECT id, work_date, period FROM doctor_schedule WHERE id=:id AND doctor_id=:doc "
                        + "AND department_id=:dept AND status=1 AND remain_num>0 AND work_date>=:today",
                Map.of("id", scheduleId, "doc", doctorId, "dept", departmentId, "today", today));
        if (sched == null || !ScheduleAvailabilityPolicy.isBookable(sched.get("work_date"), sched.get("period"))) {
            return null;
        }
        return sched;
    }

    @Override
    public boolean tryReserveSlot(long scheduleId, long doctorId, long departmentId, String today) {
        return db.update("UPDATE doctor_schedule SET remain_num=remain_num-1 "
                        + "WHERE id=:id AND doctor_id=:doc AND department_id=:dept "
                        + "AND remain_num>0 AND status=1 AND work_date>=:today",
                Map.of("id", scheduleId, "doc", doctorId, "dept", departmentId, "today", today)) > 0;
    }

    @Override
    public void releaseSlot(long scheduleId) {
        db.update("UPDATE doctor_schedule SET remain_num=LEAST(total_num, remain_num+1) WHERE id=:id AND remain_num<total_num",
                Map.of("id", scheduleId));
    }
}
