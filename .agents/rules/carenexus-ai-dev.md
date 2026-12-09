---
trigger: always_on
description: CareNexus workspace rules — architecture map, toolchain paths, SQL/RAG invariants, and verification workflow.
---

# CareNexus Workspace Rules

> Extends [AGENTS.md](../../AGENTS.md) (frontend visual tokens & UI contract). Keep this file concise to preserve context budget.

## 1. Compact Architecture Map (避免盲目全仓扫描)
- **Backend (`hospital-v2/`)**: Java 21 + Spring Boot 3.5.16 + LangChain4j 1.15.0 + MySQL 8 (prod) / H2 (test).
  - Controllers: `hospital-v2/src/main/java/com/hospital/v2/controller/`
  - Services: `hospital-v2/src/main/java/com/hospital/v2/service/`
  - Repositories: `hospital-v2/src/main/java/com/hospital/v2/repository/`
  - RAG & Agents: `ClinicalKnowledgeRagService.java`, `TriageAgentService.java`, `ScheduleAvailabilityPolicy.java`
- **Frontend (`hospital-web-v3/`)**: React 19 + TypeScript 5.7 + Vite 6 + Tailwind CSS 4 + TanStack Query 5 + Zustand 5 + Playwright.
  - API client: `hospital-web-v3/src/api/client.ts`
  - Role views: `PatientFlowView.tsx`, `NurseReviewView.tsx`, `FrontDeskView.tsx`, `DoctorClinicView.tsx`, `AdminConsoleView.tsx`
  - Shared UI/tokens: `hospital-web-v3/src/styles.css` (follow `AGENTS.md` — no arbitrary hardcoded colors/emojis).

## 2. Toolchain & Environment
- **Maven**: Prepend `C:\Users\Dominion\apache-maven-3.9.16\bin` to `PATH` before running `mvn`.
- **Single-test backend command**: `mvn -q -Dtest=<TestClassName> test` (run full `mvn -q test` only after targeted pass).
- **Frontend build & check**: `npm run build` inside `hospital-web-v3/`; run `git diff --check` before committing.

## 3. Domain & Database Invariants
- **MySQL 8 vs H2**: Never use `ESCAPE '\\'` in JPA/native `LIKE` queries (MySQL treats `\` as an escape prefix and throws syntax error `1064`); always use `ESCAPE '!'`.
- **Role & Account Isolation**: Patient, Nurse, FrontDesk, Doctor, and Admin endpoints must strictly scope mutations and queries to authenticated role/account boundaries.
- **Schedule & Slot Consistency**: Doctor/FrontDesk schedule tables, department 7-day capacity rollups, and patient slot pickers must read from the same live `ScheduleAvailabilityPolicy` / DB state without stale client-only mocks.
- **RAG Evidence Traceability**: Triage/Doctor/Nurse RAG panels must hit `/v2/api/clinical/evidence/retrieve` and render real `KnowledgeChunk` citations.
