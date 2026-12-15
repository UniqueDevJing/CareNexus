package com.hospital.v2.controller;

import com.hospital.v2.common.Result;
import com.hospital.v2.security.AuthPrincipal;
import com.hospital.v2.service.FhirR4Service;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** HL7 FHIR R4 模拟对接端点：将系统排班与预约实时映射为标准 FHIR R4 资源， 并提供 HIS 模拟同步演练入口。 */
@RestController
@RequestMapping("/api/fhir/r4")
public class FhirR4Controller {
    private final FhirR4Service fhir;

    public FhirR4Controller(FhirR4Service fhir) {
        this.fhir = fhir;
    }

    @GetMapping("/metadata")
    public Result<?> metadata() {
        return Result.ok(fhir.capabilityStatement());
    }

    @GetMapping("/Slot")
    public Result<?> slots(@RequestParam(required = false) Long departmentId) {
        return Result.ok(fhir.slotBundle(departmentId));
    }

    @GetMapping("/Appointment")
    public Result<?> appointments(
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false) Integer limit) {
        return Result.ok(fhir.appointmentBundle(patientId, status, from, to, limit));
    }

    @PostMapping("/his-sync")
    public Result<?> sync(@AuthenticationPrincipal AuthPrincipal principal) {
        return Result.ok(fhir.simulateHisSync(principal));
    }
}
