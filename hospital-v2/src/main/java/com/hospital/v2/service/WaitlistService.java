package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 门诊候补队列与供需错峰调控服务： 1. 当目标科室/时段可约号源不足时，允许患者加入按优先级（急重/复诊优先 + FIFO）排序的候补队列； 2.
 * 当患者退号或医生/服务台开启弹性加号时，自动顺位唤醒队首候补患者； 3. 提供分科室供需负荷统计，辅助服务台与医生及时加号或分流。
 */
@Service
public class WaitlistService {
    private final Db db;

    public WaitlistService(Db db) {
        this.db = db;
    }

    /** 加入候补。优先级完全由服务端按分诊紧急度决定（见 serverPriority）， 不接受患者传入的 priority，避免自报高优先级插队；同级按登记顺序 FIFO。 */
    @Transactional
    public Map<String, Object> join(
            long patientId,
            Long suggestionId,
            long departmentId,
            Long doctorId,
            String workDate,
            String period) {
        if (!ScheduleAvailabilityPolicy.isBookable(workDate, period)) {
            throw new BizException("目标时段已过预约截止时间，请选择后续时段");
        }
        // 同一患者候补登记串行化：仅靠 SELECT 判重无法阻止并发双写。
        if (db.queryOne(
                        "SELECT id FROM patient_profile WHERE id=:patient FOR UPDATE",
                        Map.of("patient", patientId))
                == null) {
            throw new BizException("患者档案不存在，无法登记候补");
        }
        int priority = assertNotRedFlagBypass(patientId, suggestionId, departmentId, workDate);
        Map<String, Object> existing =
                db.queryOne(
                        "SELECT id, status FROM schedule_waitlist WHERE patient_id=:patient AND department_id=:dept "
                                + "AND work_date=:date AND period=:period AND status IN ('WAITING','PROMOTED') LIMIT 1",
                        Map.of(
                                "patient",
                                patientId,
                                "dept",
                                departmentId,
                                "date",
                                workDate,
                                "period",
                                period));
        if (existing != null) {
            throw new BizException("您已在该时段候补队列中，请勿重复登记");
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("patient", patientId);
        params.put("suggestion", suggestionId);
        params.put("dept", departmentId);
        params.put("doctor", doctorId);
        params.put("date", workDate);
        params.put("period", period.toUpperCase());
        params.put("priority", priority);
        long id;
        try {
            id =
                    db.insert(
                            "INSERT INTO schedule_waitlist(patient_id, suggestion_id, department_id, doctor_id, work_date, period, priority, status, note) "
                                    + "VALUES (:patient, :suggestion, :dept, :doctor, :date, :period, :priority, 'WAITING', '已登记候补，有退号或加号时自动顺位通知')",
                            params);
        } catch (DuplicateKeyException e) {
            throw new BizException("您已在该时段候补队列中，请勿重复登记");
        }
        Map<String, Object> row =
                db.queryOne(
                        "SELECT w.*, dep.name AS department_name, doc.name AS doctor_name "
                                + "FROM schedule_waitlist w LEFT JOIN department dep ON dep.id=w.department_id "
                                + "LEFT JOIN doctor doc ON doc.id=w.doctor_id WHERE w.id=:id",
                        Map.of("id", id));
        return row == null ? Map.of("id", id, "status", "WAITING") : row;
    }

    public List<Map<String, Object>> forPatient(long patientId) {
        return db.query(
                "SELECT w.*, dep.name AS department_name, doc.name AS doctor_name "
                        + "FROM schedule_waitlist w LEFT JOIN department dep ON dep.id=w.department_id "
                        + "LEFT JOIN doctor doc ON doc.id=w.doctor_id "
                        + "WHERE w.patient_id=:patient ORDER BY w.id DESC LIMIT 20",
                Map.of("patient", patientId));
    }

    @Transactional
    public Map<String, Object> cancel(long patientId, long waitlistId) {
        int aff =
                db.update(
                        "UPDATE schedule_waitlist SET status='CANCELLED', update_time=CURRENT_TIMESTAMP, note='患者主动取消候补' "
                                + "WHERE id=:id AND patient_id=:patient AND status IN ('WAITING','PROMOTED')",
                        Map.of("id", waitlistId, "patient", patientId));
        if (aff == 0) throw new BizException("候补记录不存在或已结束");
        return Map.of("id", waitlistId, "status", "CANCELLED");
    }

    /** 当退号或弹性加号释放出号源时，顺位唤醒同科室同时段的下一位候补患者。 */
    @Transactional
    public void promoteNextIfWaiting(long departmentId, Object workDate, Object period) {
        if (workDate == null || period == null) return;
        Map<String, Object> next =
                db.queryOne(
                        "SELECT id FROM schedule_waitlist WHERE department_id=:dept AND work_date=:date "
                                + "AND period=:period AND status='WAITING' ORDER BY priority DESC, id ASC LIMIT 1 FOR UPDATE",
                        Map.of(
                                "dept",
                                departmentId,
                                "date",
                                String.valueOf(workDate),
                                "period",
                                String.valueOf(period)));
        if (next == null) return;
        db.update(
                "UPDATE schedule_waitlist SET status='PROMOTED', update_time=CURRENT_TIMESTAMP, "
                        + "note='已有余号释放或医生加号，请尽快返回导诊台选号预约' WHERE id=:id AND status='WAITING'",
                Map.of("id", next.get("id")));
    }

    /** 红旗/危机患者不得经候补绕过危机锁定走普通门诊：候补必须绑定本人已确认、 非红旗的分诊建议；红旗建议仅可候补急诊科（与人工复核 CONFIRM 口径一致）。 */
    /** 校验候补资格并返回服务端优先级：EMERGENCY/红旗=3，URGENT_TODAY=2，其余（ROUTINE）=1。 */
    private int assertNotRedFlagBypass(
            long patientId, Long suggestionId, long departmentId, String workDate) {
        if (suggestionId == null) {
            throw new BizException("候补必须绑定已确认的分诊建议，请先完成分诊");
        }
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT patient_id, status, red_flag, urgency_level FROM triage_suggestion WHERE id=:id",
                        Map.of("id", suggestionId));
        if (sug == null
                || !String.valueOf(patientId).equals(String.valueOf(sug.get("patient_id")))) {
            throw new BizException("无权使用其他患者的分诊建议候补");
        }
        if (!"CONFIRMED".equals(String.valueOf(sug.get("status")))) {
            throw new BizException("分诊建议尚未确认，暂不能候补，请等待人工复核");
        }
        if ("URGENT_TODAY".equals(String.valueOf(sug.get("urgency_level")))
                && !LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE)
                        .toString()
                        .equals(workDate)) {
            throw new BizException(403, "当日紧急分诊只能候补当日号源，未来普通号不符合紧急度要求，请走急诊或联系医护");
        }
        boolean redFlag = sug.get("red_flag") instanceof Number red && red.intValue() == 1;
        if (redFlag) {
            Map<String, Object> dept =
                    db.queryOne(
                            "SELECT code FROM department WHERE id=:id", Map.of("id", departmentId));
            if (dept == null || !"emerg".equalsIgnoreCase(String.valueOf(dept.get("code")))) {
                throw new BizException("命中危急征象的患者不能候补普通门诊，请按急诊指引就诊");
            }
        }
        return serverPriority(String.valueOf(sug.get("urgency_level")), redFlag);
    }

    /** 服务端优先级映射（纯函数，便于单测）：只认分诊紧急度与红旗，不认客户端自报。 */
    static int serverPriority(String urgencyLevel, boolean redFlag) {
        if (redFlag || "EMERGENCY".equals(urgencyLevel)) return 3;
        if ("URGENT_TODAY".equals(urgencyLevel)) return 2;
        return 1;
    }

    /** 统计各科室当日及近 7 日号源饱和度与候补积压，供服务台与医生端协同扩容。 */
    public List<Map<String, Object>> departmentLoadSummary() {
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        return db.query(
                "SELECT dep.id AS department_id, dep.name AS department_name, "
                        + "COALESCE(SUM(s.total_num), 0) AS total_quota, "
                        + "COALESCE(SUM(s.remain_num), 0) AS remain_quota, "
                        + "COALESCE(SUM(s.total_num - s.remain_num), 0) AS booked_count, "
                        + "(SELECT COUNT(*) FROM schedule_waitlist w WHERE w.department_id=dep.id "
                        + " AND w.work_date>=:today AND w.status='WAITING') AS waitlist_count "
                        + "FROM department dep "
                        + "LEFT JOIN doctor_schedule s ON s.department_id=dep.id AND s.status=1 AND s.work_date>=:today "
                        + "GROUP BY dep.id, dep.name ORDER BY waitlist_count DESC, booked_count DESC, dep.id ASC",
                Map.of("today", today));
    }
}
