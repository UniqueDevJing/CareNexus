-- CareNexus P1 数据层批上线前脏数据预检（只读，MySQL 8 / H2 均可执行）
-- 用法：部署前在目标库执行，逐项确认 count 为 0；非 0 时先修复数据再部署，
-- 否则对应约束迁移会失败：mysql profile 下 fail-closed 拒绝启动，其他 profile 告警并在下次启动重试。

-- 1. 负余额 / 负金额（CHECK 非负）
SELECT 'patient_profile.balance<0' AS item, COUNT(*) AS cnt FROM patient_profile WHERE balance < 0
UNION ALL SELECT 'bill.amount<0', COUNT(*) FROM bill WHERE amount < 0
UNION ALL SELECT 'payment_record.amount<0', COUNT(*) FROM payment_record WHERE amount < 0
UNION ALL SELECT 'balance_ledger.balance_after<0', COUNT(*) FROM balance_ledger WHERE balance_after < 0
UNION ALL SELECT 'exam_order.fee<0', COUNT(*) FROM exam_order WHERE fee < 0
UNION ALL SELECT 'prescription.total_amount<0', COUNT(*) FROM prescription WHERE total_amount < 0
UNION ALL SELECT 'doctor.registration_fee<0', COUNT(*) FROM doctor WHERE registration_fee < 0;

-- 2. 非法角色（CHECK 枚举）
SELECT 'user_account.role 非法' AS item, COUNT(*) AS cnt FROM user_account
WHERE role NOT IN ('admin','ops_admin','nurse','triage_nurse','receptionist','frontdesk',
                   'clinical','clinical_lead','doctor','patient');

-- 3. 重复活动挂号/候补（同一患者同一时段多张活动单，活动唯一键会建失败）
SELECT patient_id, doctor_id, work_date, period, COUNT(*) AS cnt
FROM registration
WHERE status IN ('AWAITING_PAYMENT','PAID','CHECKED_IN')
GROUP BY patient_id, doctor_id, work_date, period
HAVING COUNT(*) > 1;

SELECT patient_id, department_id, work_date, period, COUNT(*) AS cnt
FROM schedule_waitlist
WHERE status IN ('WAITING','PROMOTED')
GROUP BY patient_id, department_id, work_date, period
HAVING COUNT(*) > 1;

-- 4. 孤儿外键（节选关键表；其余外键同理，迁移日志会逐项点名）
SELECT 'doctor.department_id 孤儿' AS item, COUNT(*) AS cnt FROM doctor d
  LEFT JOIN department x ON x.id = d.department_id WHERE x.id IS NULL
UNION ALL SELECT 'registration.patient_id 孤儿', COUNT(*) FROM registration r
  LEFT JOIN patient_profile x ON x.id = r.patient_id WHERE x.id IS NULL
UNION ALL SELECT 'registration.schedule_id 孤儿', COUNT(*) FROM registration r
  LEFT JOIN doctor_schedule x ON x.id = r.schedule_id WHERE x.id IS NULL
UNION ALL SELECT 'bill.patient_id 孤儿', COUNT(*) FROM bill b
  LEFT JOIN patient_profile x ON x.id = b.patient_id WHERE x.id IS NULL
UNION ALL SELECT 'payment_record.bill_id 孤儿', COUNT(*) FROM payment_record p
  LEFT JOIN bill x ON x.id = p.bill_id WHERE x.id IS NULL
UNION ALL SELECT 'exam_order.registration_id 孤儿', COUNT(*) FROM exam_order e
  LEFT JOIN registration x ON x.id = e.registration_id WHERE x.id IS NULL
UNION ALL SELECT 'prescription_item.prescription_id 孤儿', COUNT(*) FROM prescription_item i
  LEFT JOIN prescription x ON x.id = i.prescription_id WHERE x.id IS NULL
UNION ALL SELECT 'medical_record.registration_id 孤儿', COUNT(*) FROM medical_record m
  LEFT JOIN registration x ON x.id = m.registration_id WHERE x.id IS NULL
UNION ALL SELECT 'agent_task.episode_id 孤儿', COUNT(*) FROM agent_task t
  LEFT JOIN care_episode x ON x.id = t.episode_id WHERE x.id IS NULL
UNION ALL SELECT 'refresh_token.user_id 孤儿', COUNT(*) FROM refresh_token t
  LEFT JOIN user_account x ON x.id = t.user_id WHERE x.id IS NULL;

-- 5. 明文 api_key 计数（部署后应为 0；启动迁移会自动加密，此项仅摸底）
SELECT 'ai_model_config.api_key 明文' AS item, COUNT(*) AS cnt FROM ai_model_config
WHERE api_key IS NOT NULL AND LENGTH(api_key) > 0 AND api_key NOT LIKE 'v1:%';
