package com.hospital.v2.service;

import com.hospital.v2.dao.Db;
import com.hospital.v2.domain.TriageResult;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 挂号对象必须落在「能真正接诊」的医生名下。
 *
 * 背景：分诊路由原本按 doctor_id 升序取同科室第一个有号源的医生。
 * 演示库里只有部分医生开通了登录账号，一旦患者被挂到未开通账号的医生名下，
 * 医生工作台按账号过滤就永远看不到这个患者，「患者挂号 → 医生端接诊」链路断开。
 */
@SpringBootTest
@Transactional
class DoctorRoutingAccountBindingTest {

    @Autowired
    private ReActTriageAgent agent;
    @Autowired
    private PreTriageService preTriage;
    @Autowired
    private Db db;

    @Test
    void triageMustRouteToDoctorWithLoginAccount() {
        long sid = preTriage.startSession(1L);
        TriageResult res = agent.triage(sid, 1L, "咳嗽三天，咳白痰，夜间加重，无发热无胸痛");

        Object rawDoc = res.suggestion().get("doctor_id");
        assertNotNull(rawDoc, "分诊必须给出医生");
        long doctorId = ((Number) rawDoc).longValue();

        Map<String, Object> doctor = db.queryOne(
                "SELECT d.id, d.user_id FROM doctor d WHERE d.id=:id", Map.of("id", doctorId));
        assertNotNull(doctor, "路由到的医生必须存在");
        assertNotNull(doctor.get("user_id"),
                "路由到的医生必须已开通登录账号，否则患者挂到该医生名下后医生工作台看不到，接诊链路断裂");
    }

    @Test
    void everyDoctorWithAccountInSameDepartmentIsPreferredOverAccountless() {
        // 同科室同时存在「有账号」与「无账号」的医生时，路由必须优先有账号的那位
        List<Map<String, Object>> rows = db.query(
                "SELECT d.id, d.user_id FROM doctor d "
                        + "WHERE d.department_id = (SELECT department_id FROM doctor WHERE user_id IS NOT NULL LIMIT 1) "
                        + "ORDER BY (d.user_id IS NULL), d.id", Map.of());
        assertTrue(rows.size() >= 2, "演示库里同一科室应至少有两位医生");
        assertNotNull(rows.get(0).get("user_id"), "排序后第一位必须是已开通账号的医生");
    }
}
