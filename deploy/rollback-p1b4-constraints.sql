-- CareNexus P1 数据层批约束回滚（MySQL 8；仅在约束导致线上故障时执行）
-- 注意：api_key 已加密的值无法用 SQL 还原明文，回滚应用版本时旧代码本就不读
-- api_key 列（网关走环境变量），故无需处理；schema_migration 记录保留，
-- 再次部署新版本时已记录的迁移不会重复执行，约束需手动重建或删记录后重启。
-- 执行前先备份：mysqldump --single-transaction <db> > backup-before-rollback.sql

-- 挂号活动唯一键与生成列
ALTER TABLE registration DROP INDEX uk_reg_active_slot;
ALTER TABLE registration DROP COLUMN active_key;

-- CHECK 约束
ALTER TABLE patient_profile DROP CHECK ck_patient_balance_nonneg;
ALTER TABLE bill DROP CHECK ck_bill_amount_nonneg;
ALTER TABLE payment_record DROP CHECK ck_payment_amount_nonneg;
ALTER TABLE balance_ledger DROP CHECK ck_ledger_balance_after_nonneg;
ALTER TABLE exam_order DROP CHECK ck_exam_fee_nonneg;
ALTER TABLE prescription DROP CHECK ck_prescription_total_nonneg;
ALTER TABLE prescription_item DROP CHECK ck_rx_item_price_nonneg;
ALTER TABLE doctor DROP CHECK ck_doctor_fee_nonneg;
ALTER TABLE user_account DROP CHECK ck_user_role_enum;

-- 外键（按需逐项执行；某项不存在时跳过该行）
ALTER TABLE doctor DROP FOREIGN KEY fk_doctor_department;
ALTER TABLE doctor_schedule DROP FOREIGN KEY fk_schedule_doctor;
ALTER TABLE doctor_schedule DROP FOREIGN KEY fk_schedule_department;
ALTER TABLE patient_profile DROP FOREIGN KEY fk_patient_user;
ALTER TABLE registration DROP FOREIGN KEY fk_registration_patient;
ALTER TABLE registration DROP FOREIGN KEY fk_registration_department;
ALTER TABLE registration DROP FOREIGN KEY fk_registration_schedule;
ALTER TABLE bill DROP FOREIGN KEY fk_bill_patient;
ALTER TABLE payment_record DROP FOREIGN KEY fk_payment_bill;
ALTER TABLE balance_ledger DROP FOREIGN KEY fk_ledger_patient;
ALTER TABLE exam_order DROP FOREIGN KEY fk_exam_registration;
ALTER TABLE prescription DROP FOREIGN KEY fk_prescription_registration;
ALTER TABLE prescription_item DROP FOREIGN KEY fk_rx_item_prescription;
ALTER TABLE pharmacy_dispense DROP FOREIGN KEY fk_dispense_prescription;
ALTER TABLE medical_record DROP FOREIGN KEY fk_record_registration;
ALTER TABLE knowledge_doc DROP FOREIGN KEY fk_knowledge_doc_base;
ALTER TABLE knowledge_segment DROP FOREIGN KEY fk_knowledge_segment_doc;
ALTER TABLE care_episode DROP FOREIGN KEY fk_episode_patient;
ALTER TABLE care_episode_event DROP FOREIGN KEY fk_episode_event_episode;
ALTER TABLE care_case_fact DROP FOREIGN KEY fk_case_fact_episode;
ALTER TABLE agent_task DROP FOREIGN KEY fk_agent_task_episode;
ALTER TABLE refresh_token DROP FOREIGN KEY fk_refresh_token_user;
