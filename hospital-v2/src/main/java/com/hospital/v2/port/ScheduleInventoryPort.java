package com.hospital.v2.port;

import java.util.List;
import java.util.Map;

/**
 * 医院排班与号源防腐端口（Anti-Corruption Layer）。
 * 默认由 StandaloneScheduleInventoryAdapter 操作本地号源库；
 * 接入真实医院 HIS 时，只需提供 HL7 FHIR / WebService 适配器实现本接口。
 */
public interface ScheduleInventoryPort {

    List<Map<String, Object>> listAvailableSlots(long doctorId, long patientId, String today);

    Map<String, Object> findBookableSlot(Long scheduleId, long doctorId, long departmentId, long patientId, String today);

    boolean tryReserveSlot(long scheduleId, long doctorId, long departmentId, String today);

    void releaseSlot(long scheduleId);
}
