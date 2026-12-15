package com.hospital.v2.security;

import java.util.List;
import java.util.Locale;

/** Central role vocabulary shared by authentication, authorization and workspace discovery. */
public final class RolePolicy {
    private RolePolicy() {}

    public static String canonical(String raw) {
        return switch (normalize(raw)) {
            case "nurse", "triage_nurse" -> "triage_nurse";
            case "admin", "ops_admin" -> "ops_admin";
            case "frontdesk", "receptionist" -> "receptionist";
            case "clinical", "clinical_lead" -> "clinical_lead";
            case "doctor" -> "doctor";
            case "patient" -> "patient";
            // 未知角色 fail-closed：不得回退患者，capabilities 为空且无工作台。
            default -> "unknown";
        };
    }

    public static List<String> capabilities(String raw) {
        String normalized = normalize(raw);
        if ("admin".equals(normalized)) {
            return List.of(
                    "ops.overview.read",
                    "ops.runs.read",
                    "ops.audit.read",
                    "ops.access.read",
                    "ops.eval.run");
        }
        if ("ops_admin".equals(normalized)) {
            return List.of(
                    "ops.overview.read", "ops.runs.read", "ops.audit.read", "ops.access.read");
        }
        return switch (canonical(raw)) {
            case "patient" ->
                    List.of(
                            "patient.care.read",
                            "patient.care.write",
                            "patient.facts.confirm",
                            "patient.booking.request");
            case "receptionist" ->
                    List.of(
                            "frontdesk.requests.read",
                            "frontdesk.schedule.read",
                            "frontdesk.registration.update");
            case "triage_nurse" ->
                    List.of("triage.queue.read", "triage.case.read", "triage.case.resolve");
            case "doctor" ->
                    List.of(
                            "doctor.queue.read",
                            "doctor.case.read",
                            "doctor.record.write",
                            "doctor.case.close");
            case "clinical_lead" ->
                    List.of(
                            "clinical.rules.read",
                            "clinical.evidence.review",
                            "clinical.quality.read");
            default -> List.of();
        };
    }

    public static boolean isKnown(String raw) {
        return !"unknown".equals(canonical(raw));
    }

    public static String normalize(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
    }
}
