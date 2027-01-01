<div align="center">

# CareNexus

### Multi-Role Clinical AI Triage & Hospital Collaboration System

**LangChain4j 1.25 · Spring Boot 4.2 · Java 21 · React 19 · HL7 FHIR R4 (sandbox)**

An end-to-end outpatient workspace connecting patient pre-triage, evidence-grounded RAG, a structured fact ledger, 7-day slot scheduling & waitlists, a mock HIS / FHIR R4 & payment sandbox, a 3-pane doctor workstation, and post-visit follow-up — with **traceable state, deterministic boundaries, and human-in-the-loop safety**.

<p>
  <a href="README.md"><strong>简体中文</strong></a>
  ·
  <a href="http://182.92.240.104/CareNexus/"><strong>Live Demo (validation · synthetic data) →</strong></a>
  ·
  <a href="#quick-start-docker-compose">Quick Start</a>
  ·
  <a href="#project-status">Status</a>
  ·
  <a href="#local-development">Local Dev</a>
</p>

<p>
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/ci.yml?branch=main&label=CI" alt="CI status">
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/deploy-production.yml?branch=main&label=deploy" alt="Deploy status">
  <img src="https://img.shields.io/badge/Java-21-007396" alt="Java 21">
  <img src="https://img.shields.io/badge/Spring%20Boot-4.2-6db33f" alt="Spring Boot 4.2">
  <img src="https://img.shields.io/badge/LangChain4j-1.25-1f6feb" alt="LangChain4j 1.25">
  <img src="https://img.shields.io/badge/React-19-61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178c6" alt="TypeScript 7">
  <img src="https://img.shields.io/badge/Vite-8-646cff" alt="Vite 8">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06b6d4" alt="Tailwind CSS v4">
  <img src="https://img.shields.io/badge/MySQL-8-4479a1" alt="MySQL 8">
</p>

</div>

> **Scope & safety boundary**: CareNexus is an engineering validation project for outpatient triage and clinical collaboration. It runs on synthetic data in an isolated validation environment, **does not replace licensed physicians' clinical judgment**, and never ingests real patient data.
>
> **Environment identity**: the public link above is the **validation demo** (synthetic data, public demo accounts, mock top-up, plain HTTP). Real production (`CARENEXUS_ENV=production`) fails fast at startup if demo seeds, mock payment/top-up, mock LLM, demo schedules, insecure cookies, or known local secrets are present.

<div align="center">
  <img src="docs/assets/architecture.svg" alt="CareNexus runtime topology and trust boundary" width="1000" />
</div>

## 30-second overview

- **Six roles, six workstations**: Patient, Frontdesk, Triage Nurse, Doctor, Clinical Lead, and Ops Admin.
- **One traceable journey**: natural-language pre-triage → red-flag rules / nurse review → booking & payment → check-in → doctor encounter with prescription guards → locked EMR & follow-up.
- **Deterministic boundaries**: models only reason and extract; permissions, slot locking, cross-allergy checks, and red-flag rules are enforced in server-side code.

## Project status

Measured on main after the QA remediation merge (2026-12-31) from CI runs and local build output; numbers move with commits — quote the commit alongside them.

| Area | Current status |
| --- | --- |
| **Backend tests** | **287 tests / 0 failures** (61 test classes, 7 MySQL-group tests skipped locally); `mvn test` (including isolated MySQL in CI) covers `FOR UPDATE` slot locking, transaction rollback, full 156-endpoint × 7-role RBAC matrix, cross-patient object-level IDOR (evidence / triage suggestion / registration), server-side patient evidence whitelist projection, embedding-space versioning, bounded login-window lockout, pre-triage safety gate alignment with the red-flag rule table (self-harm vs somatic crisis copy, pregnancy-preparation and past-history scope), negation edge cases, and the 120-case offline ablation |
| **120-case benchmark & ablation** | **100% deterministic offline loop** across 13 departments (24 red flags, 20 negation traps, 14 population bounds, 10 prompt injections); see [docs/EVALUATION_ABLATION_REPORT.md](docs/EVALUATION_ABLATION_REPORT.md) |
| **Frontend tests & build** | **Vitest passing**; `npm run build` passes (`TOKEN_GUARD:0` → domain self-check 13/13 → contract 7/7 → `tsc -b` → Vite) |
| **E2E & accessibility** | **46 cases** (45 passed + 1 mobile-conditional skip): `console.spec.ts` 5 + `a11y.spec.ts` 18 × desktop / mobile; axe WCAG 2.1 AA on **18 workstation tabs + login** |
| **Multi-role UI & login** | **6 distinct WCAG AA gradient workstation themes** + sticky patient chat with independent scroll & avatars + **4 switchable artistic login wallpapers** with smart UX |
| **Coverage gates** | Backend JaCoCo + frontend Vitest coverage reports archived by CI |
| **Code & security gates** | Spotless (ratchet on changed Java), Biome lint + format on changed files, CodeQL (Java + TypeScript), Gitleaks, SonarCloud Code Analysis, public-copy README guard |
| **Knowledge & clinical baseline** | **38 catalog docs / 110 RAG segments / 24 red-flag rules / 125 symptom maps / 25 doctors** across all 13 departments (summaries & links only; default `SOURCE_VERIFIED`) |
| **Ablation status (2026-12-31 review)** | Offline 120-case run is citable (`summary_offline120.json`, written by the test itself). The 240 cases are now split into frozen dev/test (120 each, `split_manifest.json`); the real-LLM runner is product-in-the-loop (group C calls the running backend over HTTP). The 2026-12-27 dual-model numbers are **void** (the C group measured a Python re-implementation, and the two model rows came from different data states) and are archived in `summary_legacy_real_llm_2026-12-27.json`; re-run with your own `LLM_API_KEY` |
| **Security checks** | 401 / 403 / 405 / 429 covered; object-level ownership checks; AES-256-GCM encryption; deterministic prompt-injection guard forcing manual review |
| **Recent changes** | PR #53–#68: role gradient themes & 4-wallpaper login · 240-case benchmark · catalog 38 docs/110 segments · 2026-12-31 review round: whitelist patient projection, embedding-space gate, product-in-the-loop eval runner with frozen dev/test split, login lockout, three new negation classes |

## Demo video & UI

<div align="center">
  <img src="docs/assets/carenexus-demo.gif" alt="CareNexus 6-workstation demo" width="100%" />
</div>

Full walkthrough (patient login & pre-triage → progress → doctor 3-pane encounter → nurse review → ops observability): [WebM demo](docs/assets/carenexus-demo.webm) · `https://github.com/UniqueDevJing/CareNexus/raw/main/docs/assets/carenexus-demo.webm`

<details>
<summary><strong>Workstation screenshots (6)</strong></summary>

| Patient · pre-triage | Patient · progress |
| --- | --- |
| <img src="docs/assets/02-patient-pretriage.png" alt="Patient pre-triage" /> | <img src="docs/assets/03-patient-progress.png" alt="Patient progress" /> |
| **Doctor · 3-pane workbench** | **Triage nurse · risk-first review queue** |
| <img src="docs/assets/04-doctor-workbench.png" alt="Doctor workbench" /> | <img src="docs/assets/05-nurse-triage.png" alt="Nurse triage queue" /> |
| **Ops admin · KPI & Agent observability** | **Login portal · single-track dark** |
| <img src="docs/assets/06-ops-monitor.png" alt="Ops monitor" /> | <img src="docs/assets/01-login-portal.png" alt="Login portal" /> |

</details>

## Core workflow

```mermaid
flowchart LR
    A["Natural language / 4-card quick symptoms"] --> B["SSE multi-turn pre-triage"]
    B --> C{"Red-flag rules & evidence completeness"}
    C -->|"no red flag & complete"| D["Controlled tools: department / doctor / slots"]
    C -->|"red flag / low confidence / tool error"| E["Triage nurse review & reassignment"]
    D --> F["Family member switch & booking/payment countdown"]
    E -->|"confirmed or follow-up"| F
    F --> G["Frontdesk verification & check-in"]
    G --> H["Doctor workbench: queue / structured EMR / evidence"]
    H --> I["Lab & exam orders + cross-allergy prescription guard"]
    I --> J["Locked EMR + amendment log + follow-up"]
    J --> K["Patient narrative: one-line conclusion + 5-phase tracker"]
```

**Why it is designed this way**

1. **Red-flag safety is not delegated to an LLM**: chest pain, dyspnea, altered consciousness etc. are intercepted first by deterministic server rules.
2. **Structured fact ledger (`care_case_fact`)**: pre-triage extracts complaint, onset, duration, and pertinent negatives for patient confirmation and EMR draft pre-fill.
3. **Concurrency & fallback**: `FOR UPDATE` row locks prevent slot overselling; if the recommended doctor is full, same-department alternatives are searched automatically.
4. **Immutable records**: submitted EMRs are locked read-only; later corrections must go through `/doctor/record/amend` with reason and operator.
5. **Controlled agent**: `ReActTriageAgent` prefetches RAG guidelines, profile, and facts in parallel; ≤ 3 read-only tools per turn, 6s timeout, 4s first-token watchdog; the state machine owns all writes.

## Roles & demo accounts (validation only)

Demo entry: [http://182.92.240.104/CareNexus/](http://182.92.240.104/CareNexus/) — `CARENEXUS_ENV=validation` + `HOSPITAL_DEMO_MODE=true`, synthetic data, plain HTTP. **Never enter real patient data.**

| Role | Account / password | Entry | Tabs |
| --- | --- | --- | --- |
| **Patient (`PATIENT`)** | `patient / 123456` | `/care` | Pre-triage · Visits · Records · Family profiles |
| **Frontdesk (`RECEPTIONIST`)** | `frontdesk / 123456` | `/frontdesk` | Requests · Schedules |
| **Triage nurse (`TRIAGE_NURSE`)** | `nurse / 123456` | `/triage` | Review queue · Pharmacy check · Lab results |
| **Doctor (`DOCTOR`)** | `doctor / 123456` | `/doctor/emr` | Encounter EMR · Orders & Rx · Schedule |
| **Clinical lead (`CLINICAL_LEAD`)** | `clinical / 123456` | `/clinical/rules` | Evidence sources · Rules & mapping · Quality KPI |
| **Ops admin (`OPS_ADMIN`)** | `admin / 123456` (`ops` has same role) | `/ops` | Agent runs · Golden Eval · Gateway & audit |

### Demo vs production isolation

| Demo feature | Switch | `CARENEXUS_ENV=production` |
| --- | --- | --- |
| Mock top-up & payment sandbox | `HOSPITAL_DEMO_MODE` | Startup fails; endpoints return 403 |
| Mock HIS sync (FHIR R4 sandbox) | `HOSPITAL_DEMO_MODE` | Write endpoints return 403; read-only FHIR mapping kept. Appointment search without `from`/`to` defaults to ±30 days around today, max 20 rows |
| Mock LLM (deterministic offline script) | `LLM_MODE=mock` + `CARENEXUS_ALLOW_MOCK_PROVIDER` | Must use `LLM_MODE=real` with an HTTPS model endpoint |
| Demo schedule self-healing | `HOSPITAL_SEED_DEMO_SCHEDULES` | Startup fails if enabled |
| Synthetic seed data & demo accounts | `HOSPITAL_SEED_DEMO_DATA` | Startup fails if enabled; empty DB refuses to start |

Production also requires `AUTH_COOKIE_SECURE=true` behind HTTPS, independently generated JWT/AES/DB/model secrets, and removal of all demo accounts.

## Tech stack

| Layer | Stack |
| --- | --- |
| **Frontend (`hospital-web-v3`)** | React 19, TypeScript 7 (strict), Vite 8, Tailwind CSS 4, React Router 7, TanStack Query 5 / Virtual 3, Zustand 5, Radix UI, Lucide, Recharts 3, Sonner; Vitest 5 + Biome 2; three-layer design tokens (`src/console/tokens.css` → `@theme inline`), 6 distinct role gradient themes & 4 switchable login wallpapers |
| **Backend (`hospital-v2`)** | Java 21, Spring Boot 4.2, Spring Security (JWT + HttpOnly cookie), Spring JDBC, Bean Validation, Actuator |
| **Agent orchestration** | LangChain4j 1.25, OpenAI-compatible models (real / mock), ToolCenter, SSE streaming, HNSW in-memory vector index + keyword RRF hybrid retrieval |
| **Data** | MySQL 8 (`mysql` profile; demo vs production separated by `CARENEXUS_ENV`), H2 for local/tests |
| **Delivery** | Docker Compose, Nginx, GitHub Actions (CI + security scan + auto-deploy to the validation demo server), Playwright + axe-core |

## Quick Start (Docker Compose)

```bash
git clone https://github.com/UniqueDevJing/CareNexus.git
cd CareNexus
docker compose up --build
```

Open `http://localhost:8080/CareNexus/` (seeded demo data + offline mock LLM by default; set `LLM_MODE=real` and `LLM_API_KEY` to connect a real OpenAI-compatible model). For strict production deployment use [deploy/docker-compose.yml](deploy/docker-compose.yml).

## Local development

```bash
# Backend (port 18092, H2 by default)
cd hospital-v2
mvn test              # 287 tests / 61 classes
mvn spring-boot:run

# Frontend (port 5194)
cd hospital-web-v3
npm ci
npm run dev           # http://127.0.0.1:5194/CareNexus/

# Gates
npm run guard          # TOKEN_GUARD:0
npm run test:domain    # evidence self-check 13 + contract 7
npm run test:unit      # Vitest + coverage gates
npm run lint           # Biome
npm run test:e2e       # Playwright (console + a11y)
```

Behind Nginx/Caddy set `HOSPITAL_TRUST_FORWARDED_FOR=true` so login/API rate limits key on the real client IP.

CI: `ci.yml` (public-copy guard, backend tests with JaCoCo + MySQL 8, frontend Biome / token guard / domain checks / Vitest / build / Playwright + axe) and `security.yml` (CodeQL for Java & TypeScript, Gitleaks), plus SonarCloud Code Analysis via the GitHub App. `deploy-production.yml` tests, builds, and deploys on `main` with health checks and automatic rollback.

## Docs & boundaries

- [Design system](hospital-web-v3/DESIGN-SYSTEM.md) · [Upgrade plan](docs/CARENEXUS_UPGRADE_PLAN.md) · [Quality gate report](QUALITY_GATE_REPORT.md) · [Test plan & report](TEST_PLAN_AND_REPORT.md) · [Medical knowledge sources](MEDICAL_KNOWLEDGE_SOURCES.md) · [Deployment guide](deploy/部署指南.md)
- Patients may access only their own and authorized family members' sessions, registrations, bills, and records; doctors only operate on queues and records belonging to themselves or their department.
- ID numbers, phone numbers, and other sensitive fields are stored encrypted with AES-256-GCM; all conversations and sensitive parameters travel in `POST JSON` bodies, never in URL query strings.

MIT License — see [LICENSE](LICENSE).
