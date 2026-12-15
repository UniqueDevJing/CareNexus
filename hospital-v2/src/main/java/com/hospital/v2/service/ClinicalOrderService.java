package com.hospital.v2.service;

import com.hospital.v2.common.BizException;
import com.hospital.v2.common.InputValidation;
import com.hospital.v2.common.Pagination;
import com.hospital.v2.dao.Db;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 医嘱业务：医生开检查/处方，检查结果与发药由工作人员回填。 每张收费医嘱只生成一张幂等账单，未支付处方不会进入药房发药队列。 */
@Service
public class ClinicalOrderService {
    private final Db db;
    private final PaymentService payments;
    private final CareEpisodeService episodes;

    public ClinicalOrderService(Db db, PaymentService payments, CareEpisodeService episodes) {
        this.db = db;
        this.payments = payments;
        this.episodes = episodes;
    }

    @Transactional
    public Map<String, Object> createExam(Map<String, Object> body, long doctorId) {
        long patientId = requiredId(body, "patientId");
        long registrationId = requiredId(body, "registrationId");
        assertDoctorRegistration(registrationId, patientId, doctorId);
        InputValidation.maxLength("检查项目编码", body.get("itemCode"), 64);
        String itemCode = text(body.get("itemCode"));
        if (itemCode.isBlank()) throw new BizException("检查项目编码不能为空");
        // 费用只认服务端检查目录：客户端传入的 itemName/fee 一律不参与计价，防止 0 元或篡改金额。
        Map<String, Object> catalog =
                db.queryOne(
                        "SELECT code,name,fee FROM exam_catalog WHERE code=:code AND status='ACTIVE'",
                        Map.of("code", itemCode));
        if (catalog == null) throw new BizException("检查目录中不存在或已停用该项目");
        String name = requiredText(catalog.get("name"), "检查项目名称", 128);
        BigDecimal fee = positiveAmount(catalog.get("fee"), "检查费用");
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("registration", registrationId);
        p.put("patient", patientId);
        p.put("doctor", doctorId);
        p.put("code", text(catalog.get("code")));
        p.put("name", name);
        p.put("fee", fee);
        long id =
                db.insert(
                        "INSERT INTO exam_order(registration_id,patient_id,doctor_id,item_code,item_name,fee,status) "
                                + "VALUES(:registration,:patient,:doctor,:code,:name,:fee,'ORDERED')",
                        p);
        long billId = payments.createExaminationBill(id, patientId, fee);
        episodes.onOrdersIssued(registrationId, "DOCTOR", doctorId);
        return examDetail(id, patientId, billId);
    }

    @Transactional
    public Map<String, Object> createPrescription(Map<String, Object> body, long doctorId) {
        long registrationId = requiredId(body, "registrationId");
        long patientId = requiredId(body, "patientId");
        assertDoctorRegistration(registrationId, patientId, doctorId);
        Map<String, Object> profile =
                db.queryOne(
                        "SELECT allergic_history FROM patient_profile WHERE id=:patient",
                        Map.of("patient", patientId));
        String allergy = text(profile == null ? null : profile.get("allergic_history"));
        Object rawItems = body.get("items");
        if (!(rawItems instanceof List<?> items) || items.isEmpty() || items.size() > 20) {
            throw new BizException("处方至少需要一项药品，最多 20 项");
        }
        List<Map<String, Object>> normalized = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (Object raw : items) {
            if (!(raw instanceof Map<?, ?> item)) throw new BizException("处方药品格式错误");
            String drugCode = text(item.get("drugCode"));
            InputValidation.maxLength("药品编码", drugCode, 64);
            if (drugCode.isBlank()) throw new BizException("处方药品必须从药品目录中选择有效药品编码");
            Map<String, Object> catalog =
                    db.queryOne(
                            "SELECT code,name,ingredient,price FROM drug_catalog WHERE code=:code AND status='ACTIVE'",
                            Map.of("code", drugCode));
            if (catalog == null) throw new BizException("药品目录中不存在或已停用该药品");
            String drugName = requiredText(catalog.get("name"), "药品名称", 128);
            String ingredient = text(catalog.get("ingredient"));
            if (allergyConflict(allergy, drugName + " " + ingredient)) {
                throw new BizException("患者过敏史与药品“" + drugName + "”存在冲突，请改用其他方案并由医生确认");
            }
            String dosage = requiredText(item.get("dosage"), 64);
            String frequency = requiredText(item.get("frequency"), 64);
            int days = positiveInt(item.get("days"), "用药天数");
            BigDecimal quantity = positiveAmount(item.get("quantity"), "药品数量");
            // 药品单价只取目录价，忽略客户端传入的 unitPrice，避免篡改与负价。
            BigDecimal unitPrice = nonNegativeAmount(catalog.get("price"), "药品单价");
            BigDecimal amount =
                    unitPrice.multiply(quantity).setScale(2, java.math.RoundingMode.HALF_UP);
            total = total.add(amount);
            normalized.add(
                    Map.of(
                            "code",
                            drugCode,
                            "name",
                            drugName,
                            "dosage",
                            dosage,
                            "frequency",
                            frequency,
                            "days",
                            days,
                            "quantity",
                            quantity,
                            "unitPrice",
                            unitPrice,
                            "amount",
                            amount));
        }
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("registration", registrationId);
        p.put("patient", patientId);
        p.put("doctor", doctorId);
        InputValidation.maxLength("处方备注", body.get("note"), 512);
        p.put("total", total);
        p.put("note", text(body.get("note")));
        long prescriptionId =
                db.insert(
                        "INSERT INTO prescription(registration_id,patient_id,doctor_id,status,total_amount,note) "
                                + "VALUES(:registration,:patient,:doctor,'ISSUED',:total,:note)",
                        p);
        for (Map<String, Object> item : normalized) {
            Map<String, Object> row = new LinkedHashMap<>(item);
            row.put("prescription", prescriptionId);
            db.insert(
                    "INSERT INTO prescription_item(prescription_id,drug_code,drug_name,dosage,frequency,days,quantity,unit_price,amount) "
                            + "VALUES(:prescription,:code,:name,:dosage,:frequency,:days,:quantity,:unitPrice,:amount)",
                    row);
        }
        long billId = payments.createPrescriptionBill(prescriptionId, patientId, total);
        episodes.onOrdersIssued(registrationId, "DOCTOR", doctorId);
        return prescriptionDetail(prescriptionId, patientId, billId);
    }

    /** 保留三参数入口供旧调用方使用；新的控制器必须传入角色，避免把护士接口 当成“知道 ID 就能写入”的无权限入口。 */
    public Map<String, Object> recordExamResult(long examId, String result, long staffId) {
        return recordExamResult(examId, result, staffId, "nurse");
    }

    @Transactional
    public Map<String, Object> recordExamResult(
            long examId, String result, long staffId, String role) {
        String normalizedRole = text(role).toLowerCase(Locale.ROOT);
        if (!Set.of("nurse", "triage_nurse", "admin").contains(normalizedRole)) {
            throw new BizException("仅护士或管理员可回填检查结果");
        }
        if (text(result).isBlank() || result.length() > 4000)
            throw new BizException("检查结果不能为空且不能超过 4000 个字符");
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT b.status,e.registration_id,e.patient_id FROM exam_order e JOIN bill b ON b.bill_type='EXAMINATION' AND b.source_id=e.id "
                                + "WHERE e.id=:id FOR UPDATE",
                        Map.of("id", examId));
        if (bill == null || !"PAID".equals(String.valueOf(bill.get("status")))) {
            throw new BizException("检查费用尚未支付，不能回填检查结果");
        }
        Map<String, Object> episode =
                db.queryOne(
                        "SELECT e.status FROM registration r "
                                + "JOIN triage_suggestion s ON s.id=r.suggestion_id "
                                + "JOIN pre_triage_session ps ON ps.id=s.session_id "
                                + "JOIN care_episode e ON e.id=ps.episode_id "
                                + "WHERE r.id=:registration AND r.patient_id=:patient FOR UPDATE",
                        Map.of(
                                "registration",
                                bill.get("registration_id"),
                                "patient",
                                bill.get("patient_id")));
        if (episode == null
                || !(CareEpisodeService.CHECKED_IN.equals(String.valueOf(episode.get("status")))
                        || CareEpisodeService.WAITING_DOCTOR.equals(
                                String.valueOf(episode.get("status")))
                        || CareEpisodeService.IN_CONSULTATION.equals(
                                String.valueOf(episode.get("status")))
                        || CareEpisodeService.ORDERS_PENDING.equals(
                                String.valueOf(episode.get("status")))
                        || CareEpisodeService.WAITING_RESULTS.equals(
                                String.valueOf(episode.get("status"))))) {
            throw new BizException("当前就医事件不允许回填检查结果");
        }
        int updated =
                db.update(
                        "UPDATE exam_order SET status='RESULT_READY', result_text=:result, performed_by=:staff, "
                                + "result_time=CURRENT_TIMESTAMP WHERE id=:id AND status IN ('ORDERED','SAMPLE_COLLECTED')",
                        Map.of("id", examId, "result", result.trim(), "staff", staffId));
        if (updated == 0) throw new BizException("检查单不存在或当前状态不可回填");
        long registrationId = ((Number) bill.get("registration_id")).longValue();
        Map<String, Object> remaining =
                db.queryOne(
                        "SELECT COUNT(*) cnt FROM exam_order WHERE registration_id=:reg AND status IN ('ORDERED','SAMPLE_COLLECTED')",
                        Map.of("reg", registrationId));
        boolean allReady = remaining != null && ((Number) remaining.get("cnt")).longValue() == 0L;
        episodes.onExamResultRecorded(registrationId, normalizedRole, staffId, allReady);
        db.insert(
                "INSERT INTO operation_audit(operator, action, target, detail) VALUES (:operator,:action,:target,:detail)",
                Map.of(
                        "operator",
                        normalizedRole + ":" + staffId,
                        "action",
                        "EXAM_RESULT_RECORDED",
                        "target",
                        "exam:" + examId,
                        "detail",
                        "registration=" + bill.get("registration_id")));
        return db.queryOne("SELECT * FROM exam_order WHERE id=:id", Map.of("id", examId));
    }

    /** 待回填检查结果：费用已支付且仍处于可回填状态，护士端据此录入结果。 */
    public List<Map<String, Object>> pendingExamResults() {
        return db.query(
                "SELECT e.id exam_id, e.registration_id, e.item_name, e.fee, e.status, e.create_time, "
                        + "pp.name patient_name, d.name doctor_name, dep.name department_name "
                        + "FROM exam_order e "
                        + "JOIN bill b ON b.bill_type='EXAMINATION' AND b.source_id=e.id AND b.status='PAID' "
                        + "LEFT JOIN patient_profile pp ON pp.id=e.patient_id "
                        + "LEFT JOIN doctor d ON d.id=e.doctor_id "
                        + "LEFT JOIN registration r ON r.id=e.registration_id "
                        + "LEFT JOIN department dep ON dep.id=r.department_id "
                        + "WHERE e.status IN ('ORDERED','SAMPLE_COLLECTED') ORDER BY e.id",
                Map.of());
    }

    public List<Map<String, Object>> patientExams(long patientId) {
        return (List<Map<String, Object>>)
                patientExams(patientId, Pagination.of(null, Pagination.MAX_SIZE)).get("rows");
    }

    public Map<String, Object> patientExams(long patientId, Pagination.Page page) {
        Map<String, Object> params = new LinkedHashMap<>(page.params());
        params.put("patient", patientId);
        List<Map<String, Object>> rows =
                db.query(
                        "SELECT e.*, d.name doctor_name, b.id bill_id, b.status bill_status "
                                + "FROM exam_order e LEFT JOIN doctor d ON d.id=e.doctor_id "
                                + "LEFT JOIN bill b ON b.bill_type='EXAMINATION' AND b.source_id=e.id "
                                + "WHERE e.patient_id=:patient ORDER BY e.id DESC LIMIT :limit OFFSET :offset",
                        params);
        long total =
                Pagination.total(
                        db.queryOne(
                                "SELECT COUNT(*) c FROM exam_order WHERE patient_id=:patient",
                                Map.of("patient", patientId)));
        return Pagination.envelope(rows, total, page);
    }

    public List<Map<String, Object>> listExamCatalog() {
        return db.query(
                "SELECT code, category, name, fee, specimen, turnaround FROM exam_catalog "
                        + "WHERE status='ACTIVE' ORDER BY category, id",
                Map.of());
    }

    public List<Map<String, Object>> doctorExams(long registrationId, long doctorId) {
        return db.query(
                "SELECT e.*, b.id bill_id, b.status bill_status FROM exam_order e "
                        + "LEFT JOIN bill b ON b.bill_type='EXAMINATION' AND b.source_id=e.id "
                        + "WHERE e.registration_id=:registration AND e.doctor_id=:doctor ORDER BY e.id DESC",
                Map.of("registration", registrationId, "doctor", doctorId));
    }

    public List<Map<String, Object>> patientPrescriptions(long patientId) {
        return (List<Map<String, Object>>)
                patientPrescriptions(patientId, Pagination.of(null, Pagination.MAX_SIZE))
                        .get("rows");
    }

    public Map<String, Object> patientPrescriptions(long patientId, Pagination.Page page) {
        Map<String, Object> params = new LinkedHashMap<>(page.params());
        params.put("patient", patientId);
        List<Map<String, Object>> prescriptions =
                db.query(
                        "SELECT p.*, d.name doctor_name, b.id bill_id, b.status bill_status "
                                + "FROM prescription p LEFT JOIN doctor d ON d.id=p.doctor_id "
                                + "LEFT JOIN bill b ON b.bill_type='PRESCRIPTION' AND b.source_id=p.id "
                                + "WHERE p.patient_id=:patient ORDER BY p.id DESC LIMIT :limit OFFSET :offset",
                        params);
        attachItems(prescriptions);
        long total =
                Pagination.total(
                        db.queryOne(
                                "SELECT COUNT(*) c FROM prescription WHERE patient_id=:patient",
                                Map.of("patient", patientId)));
        return Pagination.envelope(prescriptions, total, page);
    }

    /** 批量取本页处方明细，避免逐张处方查询（N+1）。 */
    private void attachItems(List<Map<String, Object>> prescriptions) {
        List<Long> ids =
                prescriptions.stream()
                        .map(p -> p.get("id"))
                        .filter(Number.class::isInstance)
                        .map(v -> ((Number) v).longValue())
                        .toList();
        Map<Long, List<Map<String, Object>>> grouped = new LinkedHashMap<>();
        if (!ids.isEmpty()) {
            for (Map<String, Object> item :
                    db.query(
                            "SELECT * FROM prescription_item WHERE prescription_id IN (:ids) ORDER BY id",
                            Map.of("ids", ids))) {
                long prescriptionId = ((Number) item.get("prescription_id")).longValue();
                grouped.computeIfAbsent(prescriptionId, k -> new ArrayList<>()).add(item);
            }
        }
        for (Map<String, Object> prescription : prescriptions) {
            long id = prescription.get("id") instanceof Number n ? n.longValue() : -1;
            prescription.put("items", grouped.getOrDefault(id, List.of()));
        }
    }

    public List<Map<String, Object>> doctorPrescriptions(long registrationId, long doctorId) {
        List<Map<String, Object>> prescriptions =
                db.query(
                        "SELECT p.*, b.id bill_id, b.status bill_status FROM prescription p "
                                + "LEFT JOIN bill b ON b.bill_type='PRESCRIPTION' AND b.source_id=p.id "
                                + "WHERE p.registration_id=:registration AND p.doctor_id=:doctor ORDER BY p.id DESC",
                        Map.of("registration", registrationId, "doctor", doctorId));
        attachItems(prescriptions);
        return prescriptions;
    }

    public List<Map<String, Object>> pharmacyQueue() {
        return db.query(
                "SELECT p.id prescription_id, p.patient_id, p.registration_id, p.total_amount, p.status, "
                        + "p.create_time, pp.name patient_name, d.name doctor_name, b.status bill_status "
                        + "FROM prescription p LEFT JOIN patient_profile pp ON pp.id=p.patient_id "
                        + "LEFT JOIN doctor d ON d.id=p.doctor_id "
                        + "JOIN bill b ON b.bill_type='PRESCRIPTION' AND b.source_id=p.id AND b.status='PAID' "
                        + "WHERE p.status IN ('ISSUED','DISPENSING') ORDER BY p.id",
                Map.of());
    }

    @Transactional
    public Map<String, Object> dispense(long prescriptionId, long staffId) {
        Map<String, Object> prescription =
                db.queryOne(
                        "SELECT id,patient_id,status FROM prescription WHERE id=:id FOR UPDATE",
                        Map.of("id", prescriptionId));
        if (prescription == null) throw new BizException("处方不存在");
        if (!("ISSUED".equals(prescription.get("status"))
                || "DISPENSING".equals(prescription.get("status")))) {
            throw new BizException("处方当前不可发药");
        }
        Map<String, Object> bill =
                db.queryOne(
                        "SELECT status FROM bill WHERE bill_type='PRESCRIPTION' AND source_id=:id",
                        Map.of("id", prescriptionId));
        if (bill == null || !"PAID".equals(bill.get("status")))
            throw new BizException("处方费用尚未支付，不能发药");
        List<Map<String, Object>> items =
                db.query(
                        "SELECT id,quantity FROM prescription_item WHERE prescription_id=:id AND dispense_status='PENDING' FOR UPDATE",
                        Map.of("id", prescriptionId));
        if (items.isEmpty()) throw new BizException("处方药品已全部发放");
        for (Map<String, Object> item : items) {
            db.insert(
                    "INSERT INTO pharmacy_dispense(prescription_id,item_id,pharmacist_id,quantity,status) "
                            + "VALUES(:prescription,:item,:staff,:quantity,'SUCCESS')",
                    Map.of(
                            "prescription",
                            prescriptionId,
                            "item",
                            item.get("id"),
                            "staff",
                            staffId,
                            "quantity",
                            item.get("quantity")));
            db.update(
                    "UPDATE prescription_item SET dispense_status='DISPENSED' WHERE id=:id AND dispense_status='PENDING'",
                    Map.of("id", item.get("id")));
        }
        db.update(
                "UPDATE prescription SET status='DISPENSED' WHERE id=:id",
                Map.of("id", prescriptionId));
        return prescriptionDetail(
                prescriptionId, ((Number) prescription.get("patient_id")).longValue(), null);
    }

    private Map<String, Object> examDetail(long id, long patientId, long billId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT e.*, b.status bill_status FROM exam_order e LEFT JOIN bill b "
                                + "ON b.bill_type='EXAMINATION' AND b.source_id=e.id WHERE e.id=:id AND e.patient_id=:patient",
                        Map.of("id", id, "patient", patientId));
        if (row != null) row.put("bill_id", billId);
        return row;
    }

    private Map<String, Object> prescriptionDetail(long id, long patientId, Long billId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT p.*, b.status bill_status FROM prescription p LEFT JOIN bill b "
                                + "ON b.bill_type='PRESCRIPTION' AND b.source_id=p.id WHERE p.id=:id AND p.patient_id=:patient",
                        Map.of("id", id, "patient", patientId));
        if (row != null) {
            row.put("bill_id", billId);
            row.put(
                    "items",
                    db.query(
                            "SELECT * FROM prescription_item WHERE prescription_id=:id ORDER BY id",
                            Map.of("id", id)));
        }
        return row;
    }

    private void assertDoctorRegistration(long registrationId, long patientId, long doctorId) {
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id FROM registration WHERE id=:registration AND patient_id=:patient AND doctor_id=:doctor "
                                + "AND status IN ('PAID','CHECKED_IN') AND payment_status='PAID'",
                        Map.of(
                                "registration",
                                registrationId,
                                "patient",
                                patientId,
                                "doctor",
                                doctorId));
        if (row == null) throw new BizException("医嘱必须绑定当前医生负责且已支付、未结诊的挂号");
    }

    private long requiredId(Map<String, Object> body, String key) {
        return requiredId(body.get(key), key);
    }

    private long requiredId(Object value, String key) {
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (Exception e) {
            throw new BizException("缺少有效字段：" + key);
        }
    }

    private String requiredText(Map<?, ?> body, String key, int max) {
        return requiredText(body.get(key), key, max);
    }

    private String requiredText(Object value, int max) {
        return requiredText(value, "药品字段", max);
    }

    private String requiredText(Object value, String key, int max) {
        String out = text(value);
        if (out.isBlank() || out.length() > max)
            throw new BizException(key + "不能为空且不能超过 " + max + " 个字符");
        return out;
    }

    private BigDecimal amount(Object value) {
        return nonNegativeAmount(value, "费用");
    }

    private BigDecimal positiveAmount(Object value, String label) {
        BigDecimal out = nonNegativeAmount(value, label);
        if (out.signum() <= 0) throw new BizException(label + "必须大于 0");
        return out;
    }

    private BigDecimal nonNegativeAmount(Object value, String label) {
        try {
            BigDecimal raw = new BigDecimal(String.valueOf(value));
            if (raw.signum() < 0 || raw.scale() > 2) throw new NumberFormatException();
            return raw.setScale(2, java.math.RoundingMode.UNNECESSARY);
        } catch (Exception e) {
            throw new BizException(label + "必须是有效的两位小数");
        }
    }

    private int positiveInt(Object value, String label) {
        try {
            int out = Integer.parseInt(String.valueOf(value));
            if (out > 0 && out <= 365) return out;
        } catch (Exception ignored) {
        }
        throw new BizException(label + "必须是 1-365 的整数");
    }

    private String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private boolean allergyConflict(String allergy, String drugName) {
        if (allergy.isBlank() || drugName.isBlank()) return false;
        String a = allergy.toLowerCase(java.util.Locale.ROOT);
        String d = drugName.toLowerCase(java.util.Locale.ROOT);
        if (a.contains(d)) return true;
        // 优先查询成分级过敏原关系表（drug_allergen），阻断同成分或交叉过敏药物。
        List<Map<String, Object>> allergenRows =
                db.query("SELECT ingredient, allergen FROM drug_allergen", Map.of());
        for (Map<String, Object> row : allergenRows) {
            String ing = text(row.get("ingredient")).toLowerCase(java.util.Locale.ROOT);
            String alg = text(row.get("allergen")).toLowerCase(java.util.Locale.ROOT);
            if (!ing.isBlank() && !alg.isBlank() && a.contains(alg) && d.contains(ing)) {
                return true;
            }
        }
        // 过敏史是自由文本（「青霉素过敏」），药品名往往更长（「青霉素钠注射液」），
        // 必须按过敏原词元反向匹配，只看「过敏史是否包含完整药品名」会漏掉整类药物。
        for (String token : a.split("[、，,;；/\\s]+")) {
            String allergen = token.replace("过敏", "").replace("阳性", "").replace("史", "").trim();
            if (allergen.length() >= 2 && d.contains(allergen)) return true;
        }
        if (a.contains("青霉素")) {
            for (String penicillin :
                    new String[] {
                        "阿莫西林", "氨苄西林", "哌拉西林", "苯唑西林", "amoxicillin", "ampicillin", "piperacillin"
                    }) {
                if (d.contains(penicillin)) return true;
            }
        }
        return a.contains("头孢") && d.contains("头孢");
    }
}
