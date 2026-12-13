<div align="center">

# CareNexus

### Multi-Role Clinical AI Triage & Hospital Collaboration System

**[简体中文](README.md)** · **English** · **[Live Demo](http://182.92.240.104/CareNexus/)**

<p>
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/ci.yml?branch=main&label=CI" alt="CI status">
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/deploy-production.yml?branch=main&label=deploy" alt="Deploy status">
  <img src="https://img.shields.io/badge/Java-21-007396" alt="Java 21">
  <img src="https://img.shields.io/badge/Spring%20Boot-3.5-6db33f" alt="Spring Boot 3.5">
  <img src="https://img.shields.io/badge/LangChain4j-1.15-1f6feb" alt="LangChain4j 1.15">
  <img src="https://img.shields.io/badge/React-19-61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06b6d4" alt="Tailwind CSS v4">
  <img src="https://img.shields.io/badge/MySQL-8-4479a1" alt="MySQL 8">
</p>

</div>

> **Engineering Boundary**: CareNexus is an end-to-end clinical workflow engineering platform using synthetic demo data. Models handle language understanding and structured extraction; permissions, slot locking, cross-allergy checks, and red-flag safety rules are enforced deterministically on the server.

<div align="center">
  <img src="docs/assets/carenexus-demo.gif" alt="CareNexus 6-Workstation Demo" width="100%" />
</div>

---

## Core Architecture

- **Two-Stage Controlled ReAct Agent (`ReActTriageAgent`)**:
  - **Stage 1**: Parallel virtual-thread prefetch of Hybrid RAG guidelines, patient profile, and negation-aware symptom fact ledger (`CareCaseFactService`), plus deterministic red-flag short-circuiting.
  - **Stage 2**: Bounded parallel tool execution (up to 3 read-only tools/turn, 6s timeout) with post-verification of gender/pediatric rules and real slot availability.
- **Evidence-Grounded RAG (`KnowledgeService` + `AgentEvidenceService`)**:
  - Reciprocal Rank Fusion (Vector cosine + Bigram keyword) over reviewed clinical documents (`SOURCE_VERIFIED` / `CLINICIAN_APPROVED`).
  - Real `agent_step` citations, 4-dimension confidence breakdown (`redFlag`, `tool`, `knowledge`, `slot`), and separation between clinical red-flag urgency and system degradation.
- **SSE Step-by-Step Streaming (`POST /v2/api/patient/chat`)**:
  - Emits structured `event: step` updates (`memory`, `streaming`) alongside streamed tokens, backed by a 4-second first-token watchdog for deterministic fallback.
- **6 Role-Isolated Clinical Workstations (React 19 + Tailwind CSS v4 + shadcn/ui + Recharts)**:
  - **Patient**: 5-phase episode tracker, SSE pre-triage, fact confirmation ledger, slot booking/waitlist, self check-in, billing & records.
  - **Doctor**: 3-pane outpatient workstation with sticky patient banner, one-click AI pre-triage adoption, 7-section EMR, lab/Rx ordering with cross-allergy guard, and personal schedule control.
  - **Triage Nurse**: Priority review inbox (`CONFIRM` / `REQUEST_INFO` / `ESCALATE` / `REJECT`), pharmacy dispense verification, and lab result entry.
  - **Frontdesk**: Daily check-in, rescheduling, cancellation, and elastic quota scheduling.
  - **Clinical Lead**: Red-flag rules, symptom weight mapping, live RRF search, `.txt`/`.md` guideline upload & review.
  - **Ops Admin**: Agent waterfall trace, Recharts latency breakdown, Golden Eval regression runner, HIS / HL7 FHIR R4 gateway & audit logs.

---

## One-Command Quick Start (Docker Compose)

```bash
git clone https://github.com/UniqueDevJing/CareNexus.git
cd CareNexus
docker compose up --build
```

Open `http://localhost:8080/CareNexus/` once healthy (runs with seeded demo data and offline mock LLM by default; set `LLM_MODE=real` and `LLM_API_KEY=...` to connect a real OpenAI-compatible model).

### Demo Accounts (Password: `123456`)

| Role | Username | Workstation |
| :--- | :--- | :--- |
| Patient | `patient` | `/care` — Pre-triage, booking, billing, records |
| Doctor | `doctor` | `/doctor` — 3-pane EMR, labs, Rx, AI Copilot |
| Triage Nurse | `nurse` | `/triage` — Red-flag escalation, pharmacy, lab results |
| Frontdesk | `frontdesk` | `/frontdesk` — Check-in, rescheduling, schedules |
| Clinical Lead | `clinical` | `/clinical/rules` — Guidelines, RRF search, rules |
| Ops Admin | `ops` | `/ops` — Agent trace, Golden Eval, FHIR R4 |

---

## Quality Gates

- **Backend**: `cd hospital-v2 && mvn test`
- **Frontend**: `cd hospital-web-v3 && npm run build` (`TOKEN_GUARD:0`, domain self-check `13/13`, contract check `7/7`, `tsc -b`, `vite build`)
- **E2E & Accessibility**: Playwright desktop/mobile regression + `axe-core` WCAG 2.1 AA across light & dark themes in GitHub Actions CI.
