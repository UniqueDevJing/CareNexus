package com.hospital.v2.security;

import com.hospital.v2.common.BizException;
import com.hospital.v2.dao.Db;
import java.util.Map;
import org.springframework.stereotype.Service;

/** 把登录账号映射到医生/患者业务主键，并阻止通过查询参数越权访问他人数据。 */
@Service
public class CurrentUserService {
    private final Db db;

    public CurrentUserService(Db db) {
        this.db = db;
    }

    public long patientId(AuthPrincipal p, Long requested) {
        if ("admin".equals(p.role()) && requested != null) return requested;
        requireRole(p, "patient");
        if (requested != null) {
            Map<String, Object> ownMember =
                    db.queryOne(
                            "SELECT id FROM patient_profile WHERE id=:id AND user_id=:u",
                            Map.of("id", requested, "u", p.userId()));
            if (ownMember == null) throw new BizException("禁止访问其他患者数据");
            return ((Number) ownMember.get("id")).longValue();
        }
        Map<String, Object> row =
                db.queryOne(
                        "SELECT id FROM patient_profile WHERE user_id=:u ORDER BY is_default DESC, id ASC LIMIT 1",
                        Map.of("u", p.userId()));
        if (row == null) throw new BizException("当前账号未绑定患者档案");
        return ((Number) row.get("id")).longValue();
    }

    public long doctorId(AuthPrincipal p, Long requested) {
        if ("admin".equals(p.role()) && requested != null) return requested;
        requireRole(p, "doctor");
        Map<String, Object> row =
                db.queryOne("SELECT id FROM doctor WHERE user_id=:u", Map.of("u", p.userId()));
        if (row == null) throw new BizException("当前账号未绑定医生档案，请联系管理员完成医生账号绑定");
        long own = ((Number) row.get("id")).longValue();
        if (requested != null && requested != own) throw new BizException("禁止访问其他医生数据");
        return own;
    }

    /** 校验当前患者账号是否拥有指定挂号单（含家庭就诊人），并返回挂号单的 patient_profile.id。 */
    public long registrationPatientId(AuthPrincipal p, long registrationId) {
        if ("admin".equals(p.role())) {
            Map<String, Object> row =
                    db.queryOne(
                            "SELECT patient_id FROM registration WHERE id=:id",
                            Map.of("id", registrationId));
            if (row == null) throw new BizException("挂号单不存在");
            return ((Number) row.get("patient_id")).longValue();
        }
        requireRole(p, "patient");
        Map<String, Object> row =
                db.queryOne(
                        "SELECT r.patient_id FROM registration r JOIN patient_profile pp ON pp.id=r.patient_id "
                                + "WHERE r.id=:id AND pp.user_id=:u",
                        Map.of("id", registrationId, "u", p.userId()));
        if (row == null) throw new BizException("无权操作其他患者的预约");
        return ((Number) row.get("patient_id")).longValue();
    }

    /** 校验当前患者账号是否拥有指定账单（含家庭就诊人），并返回账单的 patient_profile.id。 */
    public long billPatientId(AuthPrincipal p, long billId) {
        if ("admin".equals(p.role())) {
            Map<String, Object> row =
                    db.queryOne("SELECT patient_id FROM bill WHERE id=:id", Map.of("id", billId));
            if (row == null) throw new BizException("账单不存在");
            return ((Number) row.get("patient_id")).longValue();
        }
        requireRole(p, "patient");
        Map<String, Object> row =
                db.queryOne(
                        "SELECT b.patient_id FROM bill b JOIN patient_profile pp ON pp.id=b.patient_id "
                                + "WHERE b.id=:id AND pp.user_id=:u",
                        Map.of("id", billId, "u", p.userId()));
        if (row == null) throw new BizException("无权查看该账单");
        return ((Number) row.get("patient_id")).longValue();
    }

    public void assertPatientOwnsRecord(AuthPrincipal p, long recordId) {
        if ("admin".equals(p.role())) return;
        requireRole(p, "patient");
        assertExists(
                "SELECT m.id FROM medical_record m JOIN patient_profile pp ON pp.id=m.patient_id "
                        + "WHERE m.id=:id AND pp.user_id=:owner",
                recordId,
                p.userId(),
                "无权查看该病历");
    }

    public void assertPatientOwnsSession(AuthPrincipal p, long sessionId) {
        if ("admin".equals(p.role())) return;
        requireRole(p, "patient");
        assertExists(
                "SELECT s.id FROM pre_triage_session s JOIN patient_profile pp ON pp.id=s.patient_id "
                        + "WHERE s.id=:id AND pp.user_id=:owner",
                sessionId,
                p.userId(),
                "无权访问该预问诊会话");
    }

    public void assertPatientOwnsSuggestion(AuthPrincipal p, long suggestionId) {
        if ("admin".equals(p.role())) return;
        requireRole(p, "patient");
        assertExists(
                "SELECT s.id FROM triage_suggestion s JOIN patient_profile pp ON pp.id=s.patient_id "
                        + "WHERE s.id=:id AND pp.user_id=:owner",
                suggestionId,
                p.userId(),
                "无权使用该分诊建议挂号");
    }

    public void assertDoctorOwnsRecord(AuthPrincipal p, long recordId) {
        if ("admin".equals(p.role())) return;
        long doctorId = doctorId(p, null);
        assertExists(
                "SELECT id FROM medical_record WHERE id=:id AND doctor_id=:owner",
                recordId,
                doctorId,
                "无权查看或提交该病历");
    }

    public void assertDoctorOwnsRegistration(AuthPrincipal p, long registrationId) {
        if ("admin".equals(p.role())) return;
        long doctorId = doctorId(p, null);
        assertExists(
                "SELECT id FROM registration WHERE id=:id AND doctor_id=:owner",
                registrationId,
                doctorId,
                "无权操作该挂号");
    }

    private void assertExists(String sql, long id, long owner, String message) {
        if (db.queryOne(sql, Map.of("id", id, "owner", owner)) == null)
            throw new BizException(message);
    }

    private void requireRole(AuthPrincipal p, String role) {
        if (!role.equals(p.role())) throw new BizException("账号角色与资源不匹配");
    }
}
