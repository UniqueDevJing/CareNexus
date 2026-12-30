package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.dao.Db;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 预约挂号：悲观锁（SELECT ... FOR UPDATE）扣减号源 + 不可重复预约 + 标记分诊命中。 */
@Service
public class RegistrationService {
    private final Db db;
    private final PaymentService payments;
    private final BookingPreferenceService preferences;
    private final PaymentWindow window;

    public RegistrationService(
            Db db,
            PaymentService payments,
            BookingPreferenceService preferences,
            PaymentWindow window) {
        this.db = db;
        this.payments = payments;
        this.preferences = preferences;
        this.window = window;
    }

    @Transactional
    public Map<String, Object> register(Long suggestionId, Long patientId) {
        return register(suggestionId, patientId, null);
    }

    public List<Map<String, Object>> availableSlots(Long suggestionId, Long patientId) {
        Map<String, Object> sug = confirmedSuggestion(suggestionId, patientId, false);
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        List<Map<String, Object>> slots =
                db.query(
                        "SELECT s.id, s.work_date, s.period, s.total_num, s.remain_num, s.doctor_id, d.name AS doctor_name "
                                + "FROM doctor_schedule s LEFT JOIN doctor d ON d.id=s.doctor_id "
                                + "WHERE s.doctor_id=:doc AND s.status=1 AND s.remain_num>0 AND s.work_date>=:today "
                                + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                                + "AND r.work_date=s.work_date AND r.period=s.period "
                                + "AND r.status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')) "
                                + "ORDER BY s.work_date, s.period",
                        Map.of("doc", sug.get("doctor_id"), "today", today, "patient", patientId));
        List<Map<String, Object>> bookable = ScheduleAvailabilityPolicy.filter(slots);
        if (bookable.isEmpty() && sug.get("department_id") != null) {
            List<Map<String, Object>> deptSlots =
                    db.query(
                            "SELECT s.id, s.work_date, s.period, s.total_num, s.remain_num, s.doctor_id, d.name AS doctor_name "
                                    + "FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id "
                                    + "WHERE d.department_id=:dept AND s.status=1 AND s.remain_num>0 AND s.work_date>=:today "
                                    + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                                    + "AND r.work_date=s.work_date AND r.period=s.period "
                                    + "AND r.status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')) "
                                    + "ORDER BY s.work_date, s.period, s.doctor_id",
                            Map.of(
                                    "dept",
                                    sug.get("department_id"),
                                    "today",
                                    today,
                                    "patient",
                                    patientId));
            bookable = ScheduleAvailabilityPolicy.filter(deptSlots);
        }
        if ("URGENT_TODAY".equals(String.valueOf(sug.get("urgency_level")))) {
            // 当日紧急分诊不得约未来普通号：号源列表只保留当日，无当日号源走急诊/人工路径。
            bookable =
                    bookable.stream()
                            .filter(row -> today.equals(String.valueOf(row.get("work_date"))))
                            .toList();
        }
        List<Map<String, Object>> messages =
                db.query(
                        "SELECT content FROM pre_triage_message WHERE session_id=:session AND role='user' ORDER BY id",
                        Map.of("session", sug.get("session_id")));
        String conversation =
                messages.stream()
                        .map(row -> String.valueOf(row.get("content")))
                        .collect(java.util.stream.Collectors.joining("，"));
        List<Map<String, Object>> ranked =
                preferences.rank(bookable.stream().limit(12).toList(), conversation);
        for (Map<String, Object> row : ranked) {
            int total = ((Number) row.get("total_num")).intValue();
            int remain = ((Number) row.get("remain_num")).intValue();
            row.put(
                    "time_slots",
                    ScheduleAvailabilityPolicy.splitTimeWindows(row.get("period"), total, remain));
        }
        return ranked;
    }

    @Transactional
    public Map<String, Object> register(Long suggestionId, Long patientId, Long scheduleId) {
        // 同一患者的预约必须串行化。仅查询“已有预约”无法阻止两个并发请求同时通过，
        // 而把状态字段放进唯一键又会允许 AWAITING_PAYMENT 与 PAID 并存。
        if (db.queryOne(
                        "SELECT id FROM patient_profile WHERE id=:patient FOR UPDATE",
                        Map.of("patient", patientId))
                == null) {
            throw new BizException("患者档案不存在，无法提交预约");
        }
        Map<String, Object> sug = confirmedSuggestion(suggestionId, patientId, true);
        long dept = ((Number) sug.get("department_id")).longValue();
        long doc = ((Number) sug.get("doctor_id")).longValue();

        // The selected slot is checked again inside the booking transaction; displayed availability
        // is only a snapshot.
        String today = LocalDate.now(ScheduleAvailabilityPolicy.HOSPITAL_ZONE).toString();
        Map<String, Object> sched =
                scheduleId == null
                        ? db
                                .query(
                                        "SELECT id, doctor_id, work_date, period FROM doctor_schedule WHERE doctor_id=:doc AND status=1 "
                                                + "AND remain_num>0 AND work_date>=:today "
                                                + "AND NOT EXISTS (SELECT 1 FROM registration r WHERE r.patient_id=:patient "
                                                + "AND r.doctor_id=:doc "
                                                + "AND r.work_date=doctor_schedule.work_date AND r.period=doctor_schedule.period "
                                                + "AND r.status NOT IN ('CANCEL','CANCELLED','EXPIRED')) "
                                                + "ORDER BY work_date, period",
                                        Map.of("doc", doc, "today", today, "patient", patientId))
                                .stream()
                                .filter(
                                        row ->
                                                ScheduleAvailabilityPolicy.isBookable(
                                                        row.get("work_date"), row.get("period")))
                                .filter(
                                        row ->
                                                !"URGENT_TODAY"
                                                                .equals(
                                                                        String.valueOf(
                                                                                sug.get(
                                                                                        "urgency_level")))
                                                        || today.equals(
                                                                String.valueOf(
                                                                        row.get("work_date"))))
                                .findFirst()
                                .orElse(null)
                        : db.queryOne(
                                "SELECT id, doctor_id, work_date, period FROM doctor_schedule WHERE id=:id "
                                        + "AND department_id=:dept AND status=1 AND remain_num>0 AND work_date>=:today",
                                Map.of("id", scheduleId, "dept", dept, "today", today));
        if (sched == null
                || !ScheduleAvailabilityPolicy.isBookable(
                        sched.get("work_date"), sched.get("period"))) {
            throw new BizException("所选号源已过号或不可约，请刷新后重选");
        }
        if ("URGENT_TODAY".equals(String.valueOf(sug.get("urgency_level")))
                && !today.equals(String.valueOf(sched.get("work_date")))) {
            throw new BizException(403, "当日紧急分诊只能预约当日号源，未来普通号不符合紧急度要求，请走急诊或联系医护");
        }
        if (sched.get("doctor_id") instanceof Number schedDoc && schedDoc.longValue() != doc) {
            boolean confirmedDocHasBookable =
                    !ScheduleAvailabilityPolicy.filter(
                                    db.query(
                                            "SELECT id, work_date, period FROM doctor_schedule WHERE doctor_id=:doc AND status=1 AND remain_num>0 AND work_date>=:today",
                                            Map.of("doc", doc, "today", today)))
                            .isEmpty();
            if (confirmedDocHasBookable) {
                throw new BizException("所选号源不属于已确认的接诊医生，请刷新后重选");
            }
            doc = schedDoc.longValue();
        }

        Map<String, Object> existing =
                db.queryOne(
                        "SELECT id FROM registration WHERE patient_id=:patient AND work_date=:date AND period=:period "
                                + "AND status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN') LIMIT 1",
                        Map.of(
                                "patient",
                                patientId,
                                "date",
                                sched.get("work_date"),
                                "period",
                                sched.get("period")));
        if (existing != null) {
            throw new BizException("您已预约该日期该时段，请到就医进展查看现有预约");
        }

        long schedId = ((Number) sched.get("id")).longValue();
        int aff =
                db.update(
                        "UPDATE doctor_schedule SET remain_num=remain_num-1 "
                                + "WHERE id=:id AND doctor_id=:doc AND department_id=:dept "
                                + "AND remain_num>0 AND status=1 AND work_date>=:today",
                        Map.of("id", schedId, "doc", doc, "dept", dept, "today", today));
        if (aff == 0) throw new BizException("号源已被抢光，请重试");

        Map<String, Object> ins = new LinkedHashMap<>();
        ins.put("suggestion_id", suggestionId);
        ins.put("patient_id", patientId);
        ins.put("department_id", dept);
        ins.put("doctor_id", doc);
        ins.put("schedule_id", schedId);
        ins.put("work_date", sched.get("work_date"));
        ins.put("period", sched.get("period"));
        long regId;
        try {
            regId =
                    db.insert(
                            "INSERT INTO registration (suggestion_id, patient_id, department_id, doctor_id, "
                                    + "schedule_id, work_date, period, status, payment_status) VALUES "
                                    + "(:suggestion_id,:patient_id,:department_id,:doctor_id,:schedule_id,:work_date,:period,'AWAITING_PAYMENT','UNPAID')",
                            ins);
        } catch (DuplicateKeyException e) {
            db.update(
                    "UPDATE doctor_schedule SET remain_num=remain_num+1 WHERE id=:id",
                    Map.of("id", schedId));
            throw new BizException("您已预约该时段，不可重复预约");
        }

        db.update(
                "UPDATE triage_suggestion SET registered=1, status='REGISTERED' WHERE id=:id",
                Map.of("id", suggestionId));
        Map<String, Object> doctor =
                db.queryOne("SELECT registration_fee FROM doctor WHERE id=:id", Map.of("id", doc));
        BigDecimal fee =
                doctor == null || doctor.get("registration_fee") == null
                        ? new BigDecimal("30.00")
                        : new BigDecimal(String.valueOf(doctor.get("registration_fee")));
        long billId = payments.createRegistrationBill(regId, patientId, fee);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("registration_id", regId);
        out.put("department_id", dept);
        out.put("doctor_id", doc);
        out.put("work_date", sched.get("work_date"));
        out.put("period", sched.get("period"));
        out.put("bill_id", billId);
        out.put("payment_status", "UNPAID");
        out.put("payment_window_minutes", window.minutes());
        Map<String, Object> timing =
                db.queryOne(
                        "SELECT create_time, payment_started_at FROM registration WHERE id=:id",
                        Map.of("id", regId));
        out.put(
                "payment_deadline",
                window.deadlineFrom(
                        timing == null ? null : timing.get("payment_started_at"),
                        timing == null ? null : timing.get("create_time")));
        return out;
    }

    private Map<String, Object> confirmedSuggestion(
            Long suggestionId, Long patientId, boolean lock) {
        Map<String, Object> sug =
                db.queryOne(
                        "SELECT id, session_id, patient_id, department_id, doctor_id, status, red_flag, urgency_level FROM triage_suggestion WHERE id=:id"
                                + (lock ? " FOR UPDATE" : ""),
                        Map.of("id", suggestionId));
        if (sug == null) throw new BizException("分诊建议不存在");
        if (!String.valueOf(patientId).equals(String.valueOf(sug.get("patient_id")))) {
            throw new BizException("无权使用其他患者的分诊建议");
        }
        if (!"CONFIRMED".equals(String.valueOf(sug.get("status")))) {
            throw new BizException("分诊建议尚未确认，暂不能预约，请重新分诊或联系人工服务");
        }
        // 红旗建议即使被确认也只能挂急诊科，普通挂号不得绕过危机锁定
        if (sug.get("red_flag") instanceof Number red && red.intValue() == 1) {
            Map<String, Object> dept =
                    db.queryOne(
                            "SELECT code FROM department WHERE id=:id",
                            Map.of("id", sug.get("department_id")));
            if (dept == null || !"emerg".equalsIgnoreCase(String.valueOf(dept.get("code")))) {
                throw new BizException("命中危急征象的患者不能预约普通门诊，请按急诊指引就诊");
            }
        }
        return sug;
    }

    public List<Map<String, Object>> myRegistrations(Long patientId) {
        return myRegistrations(patientId, Pagination.of(null, Pagination.MAX_SIZE)).get("rows")
                        instanceof List<?> rows
                ? (List<Map<String, Object>>) rows
                : List.of();
    }

    public Map<String, Object> myRegistrations(Long patientId, Pagination.Page page) {
        Map<String, Object> params = new LinkedHashMap<>(page.params());
        params.put("p", patientId);
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT r.*, dep.name department_name, d.name doctor_name "
                                + "FROM registration r "
                                + "LEFT JOIN department dep ON dep.id=r.department_id "
                                + "LEFT JOIN doctor d ON d.id=r.doctor_id "
                                + "WHERE r.patient_id=:p ORDER BY r.work_date DESC, r.id DESC LIMIT :limit OFFSET :offset",
                        params);
        for (Map<String, Object> row : rows) {
            boolean awaiting =
                    "AWAITING_PAYMENT".equals(String.valueOf(row.get("status")))
                            && "UNPAID".equals(String.valueOf(row.get("payment_status")));
            row.put("payment_window_minutes", window.minutes());
            row.put(
                    "payment_deadline",
                    awaiting
                            ? window.deadlineFrom(
                                    row.get("payment_started_at"), row.get("create_time"))
                            : null);
        }
        long total =
                Pagination.total(
                        db.queryOne(
                                "SELECT COUNT(*) c FROM registration WHERE patient_id=:p",
                                Map.of("p", patientId)));
        return Pagination.envelope(rows, total, page);
    }
}
