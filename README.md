<div align="center">

# CareNexus

### 基于 LangChain4j 1.15 + Spring Boot 3.5 + React 19 的门诊智能分诊与六端临床协同系统

把患者自然语言预问诊、循证医学 RAG 检索、结构化证据账本、7 日分时段排班与候补唤醒、模拟 HIS/FHIR R4 与支付沙箱、医生三栏接诊与诊后随访串成一条**状态可追溯、边界确定、人机协同**的医疗工作台。

<p>
  <a href="http://182.92.240.104/CareNexus/"><strong>validation 隔离演示入口（HTTP · 合成数据）→</strong></a>
  ·
  <a href="README_EN.md"><strong>English</strong></a>
  ·
  <a href="#一键启动docker-compose">一键启动</a>
  ·
  <a href="#演示视频与界面总览">演示视频与界面总览</a>
  ·
  <a href="#工程与运行数据">工程与运行数据</a>
  ·
  <a href="#代码导读与学习路径">代码导读</a>
  ·
  <a href="QUALITY_GATE_REPORT.md">质检报告</a>
</p>

<p>
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/ci.yml?branch=main&label=CI" alt="CI status">
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/deploy-production.yml?branch=main&label=deploy" alt="Deploy status">
  <img src="https://img.shields.io/badge/React-19-61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178c6" alt="TypeScript 5.7">
  <img src="https://img.shields.io/badge/Vite-6-646cff" alt="Vite 6">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06b6d4" alt="Tailwind CSS v4">
  <img src="https://img.shields.io/badge/shadcn%2Fui-Radix-18181b" alt="shadcn/ui">
  <img src="https://img.shields.io/badge/Spring%20Boot-3.5-6db33f" alt="Spring Boot 3.5">
  <img src="https://img.shields.io/badge/LangChain4j-1.15-1f6feb" alt="LangChain4j 1.15">
  <img src="https://img.shields.io/badge/Java-21-007396" alt="Java 21">
  <img src="https://img.shields.io/badge/MySQL-8-4479a1" alt="MySQL 8">
</p>

</div>

> **工程定位声明**：CareNexus 是一个面向门诊场景、可持续演进的智能分诊与临床协作系统工程验证项目。项目采用隔离验证环境与合成测试数据，**不替代执业医生临床诊断**，不接入真实患者隐私数据。
>
> **环境身份（先读这一段）**：上方公网入口是 **validation 隔离演示环境**，不是真实生产系统：使用合成数据与公开演示账号、开启模拟充值、当前为 HTTP 明文入口。真实生产（`CARENEXUS_ENV=production`）与演示严格分离，后端启动校验会拒绝演示账号种子、模拟充值/支付、LLM Mock、演示排班、HTTP Cookie 与已知本地密钥（见下方「模拟功能清单」与 [deploy/部署指南.md](deploy/部署指南.md) 的环境矩阵）。

---

## 一键启动（Docker Compose）

```bash
git clone https://github.com/UniqueDevJing/CareNexus.git
cd CareNexus
docker compose up --build
```

启动完成后访问 `http://localhost:8080/CareNexus/`（默认启用演示数据与离线兜底模式；如需接入真实模型，可在环境变量中设置 `LLM_MODE=real` 与 `LLM_API_KEY`）。生产环境严格校验部署请使用 [deploy/docker-compose.yml](deploy/docker-compose.yml)。

---

## 演示视频与界面总览

<div align="center">
  <img src="docs/assets/carenexus-demo.gif" alt="CareNexus 六端工作台 12 秒操作动图" width="100%" />
</div>

### 全链路交互演示录屏

> 录屏展示患者登录预问诊 → 就医进展追踪 → 医生三栏接诊台 → 分流护士复核队列 → 平台运营可观测监控的跨角色协同流程（[下载/查看 WebM 演示视频](docs/assets/carenexus-demo.webm)）：

https://github.com/UniqueDevJing/CareNexus/raw/main/docs/assets/carenexus-demo.webm

### 核心角色工作台实景截图

<table>
  <tr>
    <td width="50%">
      <strong>1. 患者端 · 智能预问诊与结构化事实账本</strong><br>
      <sub>4 卡症状快捷入口、5 步就诊进度条、SSE 流式对话与右侧待确认事实账本。</sub><br><br>
      <img src="docs/assets/02-patient-pretriage.png" alt="患者端智能预问诊" />
    </td>
    <td width="50%">
      <strong>2. 患者端 · 就医进展 Status Hero 与预约追踪</strong><br>
      <sub>聚合呈现当前就诊阶段、状态时间线、挂号单与历史记录隔离折叠。</sub><br><br>
      <img src="docs/assets/03-patient-progress.png" alt="患者端就医进展" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>3. 医生端 · 三栏接诊工作台</strong><br>
      <sub>候诊队列 + 结构化病历 / 检查与处方 / 我的出诊排班三标签，证据在右栏面板。</sub><br><br>
      <img src="docs/assets/04-doctor-workbench.png" alt="医生三栏接诊工作台" />
    </td>
    <td width="50%">
      <strong>4. 分流护士端 · 风险优先复核队列</strong><br>
      <sub>接管红旗征象、低置信度与待补充会话，支持人工补问与跨科室/医生改派。</sub><br><br>
      <img src="docs/assets/05-nurse-triage.png" alt="分流护士复核队列" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>5. 平台运营端 · KPI 与 Agent 全链路可观测</strong><br>
      <sub>顶部 4 卡核心指标带（调用量 / 成功率 / 平均延迟 / Token 消耗）、服务健康与异常信号。</sub><br><br>
      <img src="docs/assets/06-ops-monitor.png" alt="平台运营可观测台" />
    </td>
    <td width="50%">
      <strong>6. 极简居中登录门户 · 院内统一鉴权</strong><br>
      <sub>支持患者自助建档注册、HttpOnly 会话鉴权与明暗双主题切换。</sub><br><br>
      <img src="docs/assets/01-login-portal.png" alt="分屏登录门户" />
    </td>
  </tr>
</table>

---

## 工程与运行数据

以下数据以 `main@10a2240`（2026-12-11）的 CI 结果与 2026-12-12 本地实测为准；
用例数与产物大小会随提交变化，引用时请连同提交号一起引用，不要当作长期不变的指标：

| 指标维度 | 实测数据 | 说明 |
| --- | --- | --- |
| **后端单元测试与集成测试** | **155 用例 / 0 失败**（28 个测试类） | `mvn test` 覆盖悲观锁扣号、事务回滚、对象级越权拦截与安全边界；该提交 CI（含隔离 MySQL）通过 |
| **前端生产构建产物** | **构建通过**（耗时随环境变化） | `npm run build`（token-guard + 领域自检 13/13 + 契约 7/7 + `tsc -b` + Vite）；本地实测主包 473.23 kB / gzip 147.91 kB，Recharts 图表 chunk 422.06 kB / gzip 122.26 kB，角色工作站 chunk 11.26–31.80 kB |
| **Playwright E2E + 无障碍回归** | **46 用例（1 个移动端条件跳过）** | `playwright test --list` 实测清单：console 5 + a11y 18，× desktop/mobile 两项目；全站单轨暗色，axe 扫描 18 个工作面 × 2 视口 + 登录页 × 2 视口，共 38 次 |
| **前端冒烟巡检** | **6 角色单轨暗色 + 390px 窄屏** | `scripts/smoke-console.mjs` 断言关键文案在场、`overflowX=0`、零 `pageerror`，并落盘截图；该脚本不在 CI 内，需本地起前后端后手动运行 |
| **Agent 调用与 Token 观测** | 运营台实时统计 | 平台运营台按运行实例追踪调用量、成功率、延迟与 Token 消耗；具体数值以部署环境数据库为准，仓库内不固化历史快照数字 |
| **循证医学知识基线** | **7 指南来源 / 30 证据摘要** | 仅 `SOURCE_VERIFIED` 与 `CLINICIAN_APPROVED` 状态条目可进入检索 |
| **安全防线校验** | **401 / 403 / 405 / 429 全覆盖** | 未登录拦截、跨角色越权拦截、非法 HTTP 方法拦截、登录限流保护 |

---

## 核心设计理念：Agent 与医疗状态机解耦

CareNexus 的核心工程原则是 **“模型只负责受控推理与信息提取，服务端掌控所有医疗状态机与数据写入”**：

```mermaid
flowchart LR
    A[患者自然语言描述 / 4 卡快捷症状] --> B[SSE 流式多轮预问诊]
    B --> C{红旗规则 & 证据完整度评估}
    C -->|无红旗 & 信息完整| D[受控工具匹配科室 / 医生 / 余号]
    C -->|命中红旗 / 低置信度 / 工具异常| E[分流护士人工复核 & 改派]
    D --> F[家庭就诊人切换 & 挂号支付倒计时]
    E -->|人工确认或补问| F
    F --> G[门诊服务台核验 & 到院签到]
    G --> H[医生病案控制台：候诊队列 / 结构化病历 / 证据面板]
    H --> I[开立检查检验 & 成分级过敏交叉拦截处方]
    I --> J[病历锁定归档 & 追加更正说明 & 诊后随访]
    J --> K[患者端单列叙事：一句话结论 + 五阶段进度]
```

### 为什么这样设计？（面向学习者）

1. **红旗安全边界不依赖 LLM 稳定性**：胸痛、呼吸困难、意识障碍等危急征象在服务端由确定性规则优先拦截，直接导向急诊边界或人工接管。
2. **结构化事实账本（`care_case_fact`）**：预问诊不再是黑盒对话，系统实时抽取主诉、起病时间、持续时长与阴性排除项，供患者核对，并直接预填医生电子病历草稿。
3. **跨医生同科兜底与并发锁**：预约扣号在事务中通过 `FOR UPDATE` 行锁串行化保护，防止超卖；当推荐医生无可用余号时，自动检索同科室其他医生可用号源。
4. **病历不可篡改原则**：医生提交病历结诊后原记录只读锁定；若后续需补充化验结果或更正说明，必须通过 `/doctor/record/amend` 追加带原因与操作者的更正日志。

---

## 六大角色工作台与 validation 演示入口

**公网入口（validation 隔离演示，非真实生产）：** [http://182.92.240.104/CareNexus/](http://182.92.240.104/CareNexus/)

该入口的运行姿态：`CARENEXUS_ENV=validation` + `HOSPITAL_DEMO_MODE=true`，数据为合成演示数据，账号为下方公开演示账号，模拟充值开启，入口当前为 HTTP（浏览器会提示不安全连接；HTTPS 整改清单见部署指南，待服务器侧执行）。请勿在该入口录入任何真实患者信息。

| 角色 | 演示账号 / 密码 | 工作面入口 | 信息形态 | 核心业务职责 |
| --- | --- | --- | --- | --- |
| **患者 (`PATIENT`)** | `patient / 123456` | `/care` 我的就医 | 单列叙事 | 4 卡症状快捷导诊、一句话进展结论、五阶段进度条、待办提醒、家庭就诊人切换、号源预约与退号退款 |
| **门诊服务台 (`RECEPTIONIST`)** | `frontdesk / 123456` | `/frontdesk` 服务台 | 密集表格 + 抽屉 | 集中核验挂号申请、余号查看、现场到院签到流转 |
| **分流护士 (`TRIAGE_NURSE`)** | `nurse / 123456` | `/triage` 分流台 | 密集表格 + 抽屉 | 红旗优先复核队列、人工补问、改派科室/医生、转急诊或临床接管 |
| **医生 (`DOCTOR`)** | `doctor / 123456` | `/doctor/emr` 临床判断台 | 候诊队列 + 三标签 + 证据面板 | 左列候诊队列、中列`结构化病历 / 检查与处方 / 我的出诊排班`三标签、右栏证据面板、处方过敏交叉拦截、追加更正说明 |
| **临床负责人 (`CLINICAL_LEAD`)** | `clinical / 123456` | `/clinical/rules` 治理复核台 | 三视图 + 规则表 | 红旗规则审核（规则/等级/关键词/处置建议表）、症状标签与科室映射表、知识来源审核与实时检索验证、质量信号复核 |
| **平台运营 (`OPS_ADMIN`)** | `admin / 123456` | `/ops` Agent 运行流 | 运行流 + 瀑布追踪 | 运行概要指标、Agent 证据、步骤时间占比瀑布、逐轮 thought/输入/输出、工具调用日志 |

> 每个角色有一个工作站，站内含 2–4 个导航标签（见 `src/app/workspaces.ts`）；旧路径统一重定向到当前标签路由。

> 上述账号仅用于 validation 隔离演示环境体验合成数据，密码公开可查，**真实生产严禁使用或保留这些账号**。

### 模拟功能清单（演示 vs 真实生产）

| 模拟功能 | 性质 | 开关 | validation 演示 | 真实生产（`CARENEXUS_ENV=production`） |
| --- | --- | --- | --- | --- |
| 模拟充值 | 余额直接入账，不产生真实资金 | `HOSPITAL_DEMO_MODE` | 开启（界面标注「模拟充值（演示）」） | 禁止：开启即启动失败，接口返回 403 |
| 支付沙箱 | 沙箱创建/回调自结算，HMAC 签名绑定金额/过期/nonce | `HOSPITAL_DEMO_MODE` | 开启 | 禁止：同上，HMAC 密钥不能单独启用 |
| HIS / FHIR R4 对接 | 排班/预约映射为 FHIR 资源（只读）+ HIS 同步演练（写端点），非真实医院 HIS | 同步演练随 `HOSPITAL_DEMO_MODE` | 可用（模拟演练） | 同步演练接口返回 403；只读映射保留。未接真实 HIS 前不得宣称已对接 |
| LLM Mock | 确定性离线模型脚本驱动 ReAct，非真实模型推理 | `LLM_MODE=mock` + `CARENEXUS_ALLOW_MOCK_PROVIDER` | 允许 | 禁止：必须 `LLM_MODE=real` + HTTPS 模型端点，否则启动失败 |
| 演示排班自愈 | 为无未来号源的医生自动补 7 日 AM/PM 号源，并补齐演示角色账号 | `HOSPITAL_SEED_DEMO_SCHEDULES` | 显式开启才执行 | 禁止：默认关闭，开启即启动失败；真实排班来自医院排班系统 |
| 合成数据 / 演示账号种子 | 空库导入 `schema.sql` + `data.sql`（含公开弱口令账号） | `HOSPITAL_SEED_DEMO_DATA` | 显式开启才导入 | 禁止：默认关闭且开启即启动失败；空库拒绝启动，须导入审批后的医院基础数据 |

真实生产还要求：`AUTH_COOKIE_SECURE=true` 且入口为 HTTPS、JWT/AES/数据库/模型密钥全部独立随机生成（已知本地 AES 默认值会被拒绝）、禁用并删除全部演示账号。

---

## 技术栈与代码导读

### 技术架构选型

| 层次 | 技术栈 |
| --- | --- |
| **前端 (`hospital-web-v3`)** | React 19、TypeScript 5.9（strict）、Vite 6、Tailwind CSS 4、React Router 7、TanStack Query 5、Zustand 5、Radix（Dialog/Tabs/ScrollArea/Tooltip）、Lucide React、Recharts、Sonner；样式为 Tailwind v4 工具类 + 自研三层设计令牌映射（`src/console/tokens.css` → `src/styles/app.css` 的 `@theme inline`），全站单轨暗色 |
| **后端服务 (`hospital-v2`)** | Java 21、Spring Boot 3.5、Spring Security（JWT + HttpOnly Cookie）、Spring JDBC |
| **智能体编排** | LangChain4j 1.15、OpenAI 兼容模型接口、RAG 知识库检索、受控工具中心（ToolCenter）、SSE 流式响应 |
| **数据存储** | MySQL 8（`mysql` profile，真实生产与 validation 演示共用、靠 `CARENEXUS_ENV` 分离姿态）、H2（本地零依赖内存库与单元测试） |
| **工程与部署 (`deploy`)** | Docker Compose、Nginx 反向代理、GitHub Actions（CI + 自动部署；当前部署目标为 validation 演示服务器）、Playwright E2E |

### 代码导读与学习路径

```text
CareNexus/
├── hospital-v2/                          # Spring Boot 3.5 + LangChain4j 1.15 后端
│   └── src/main/java/com/hospital/v2/
│       ├── service/                      # ReActTriageAgent、ToolCenter、PreTriageService,
│       │                                # RegistrationService、MedicalRecordService 等
│       ├── controller/                   # Patient / Triage / Doctor / Ops / Clinical 接口隔离
│       ├── security/                     # JWT 鉴权、对象级归属校验、登录限流、AES-256-GCM 加密
│       ├── boot/                         # 启动迁移与初始化（知识证据、临床目录、分诊流程）
│       └── config/ dao/ domain/ port/ common/
├── hospital-web-v3/                      # React 19 + TypeScript + Tailwind v4 前端
│   ├── DESIGN-SYSTEM.md                  # 设计体系（Clinical Chart）：令牌三层、色彩纪律、证据即界面
│   ├── src/workstations/                 # 六角色工作站 + Auth + EvidencePanel + WorkstationShell
│   ├── src/components/ui/primitives.tsx  # shadcn 风格原语层（Button / Panel / Drawer / Tabs …）
│   ├── src/console/
│   │   ├── tokens.css                    # 唯一允许字面色值的文件（三层令牌，单轨暗色）
│   │   ├── theme.ts                      # 单轨暗色主题 + 患者关怀大字
│   │   └── format.ts / labels.ts         # 格式化与枚举中文映射
│   ├── src/styles/app.css                # Tailwind v4 入口 + @theme inline 令牌映射
│   ├── src/app/                          # workspaces.ts 角色导航、useRouteTab、evidence/ 证据契约
│   ├── src/domain/evidence/              # adapter / contract / useAgentEvidence
│   ├── src/lib/                          # api / types / cn
│   ├── scripts/token-guard.mjs           # 色彩单一来源门禁（构建前强制）
│   ├── scripts/smoke-console.mjs         # 6 角色单轨暗色冒烟 + 横向溢出检测 + 截图
│   ├── scripts/seed-demo-data.mjs        # 全程走真实 API 的演示数据造数
│   ├── tests/console.spec.ts             # 登录落点、伪造数据静态断言、窄屏无横向滚动
│   └── tests/a11y.spec.ts                # 18 工作面 × 2 视口 axe WCAG 2.1 AA（单轨暗色）
├── deploy/                               # Docker Compose、Nginx 与部署脚本
├── docs/                                 # 架构演进文档与演示媒体资源（docs/assets/）
└── .github/workflows/                    # CI 自动化测试与持续部署流水线（当前目标：validation 演示服务器）
```

---

## 本地快速启动

### 环境要求

- **Java 21** & **Maven 3.9+**
- **Node.js 20+**（CI 使用 Node 20；本地建议 22+）
- **MySQL 8**（本地学习或测试可直接跳过，后端默认内置 **H2** 内存库开箱即用）

### 1. 启动后端（默认端口 `18092`）

```bash
cd hospital-v2
mvn test              # 运行后端单测与集成测试（main@10a2240 为 155 条）
mvn spring-boot:run   # 启动服务，健康检查：http://127.0.0.1:18092/v2/api/health
```

### 2. 启动前端（默认端口 `5194`）

```bash
cd hospital-web-v3
npm ci
npm run dev           # 访问：http://127.0.0.1:5194/CareNexus/
```

### 3. 运行前端门禁与端到端验证

```bash
cd hospital-web-v3
npm run guard          # 色彩单一来源校验（必须输出 TOKEN_GUARD:0）
npm run test:domain    # 证据自检 13 项 + 契约 7 项
npm run smoke          # 6 角色单轨暗色冒烟 + 横向溢出检测（需前后端已启动）
npm run test:e2e       # 全量 Playwright（含无障碍巡检）
npm run test:a11y      # 只跑无障碍巡检
```

造演示数据（全程走真实 API，不直插数据库）：

```bash
node scripts/seed-demo-data.mjs          # 两条基础病案：普通 + 红旗
node scripts/seed-demo-data.mjs --bulk   # 再加 10 个演示患者，让候诊队列/运行流有真实数据量
```

脚本可重复执行：账号已存在、或该患者已有进行中的挂号时整条跳过。
只有一两行数据的表格看起来像加载失败，不像门诊工作站——`--bulk` 就是为这个存在的。

### 4. 反向代理与生产限流说明

当应用部署在 Nginx / Caddy 等反向代理之后时，建议在服务环境变量中显式开启：

```bash
HOSPITAL_TRUST_FORWARDED_FOR=true
```

确保登录与接口限流按真实客户端 IP（`X-Forwarded-For`）统计，避免所有流量被识别为同一反代网关 IP 而误触发限流。

### 5. CI 质量门禁与安全扫描

每次 PR 与 `main` 分支提交均自动执行以下门禁检查：

- **覆盖率门禁**：后端 JaCoCo + 前端 Vitest 单测覆盖率校验与报告归档；
- **代码规范**：前端 Biome lint/format + 后端 Spotless 格式门禁；
- **静态安全与密钥扫描**：CodeQL、Gitleaks 密钥防泄漏检查与 SonarCloud Quality Gate。

---

## 相关文档与安全边界

- **前端设计体系：** [hospital-web-v3/DESIGN-SYSTEM.md](hospital-web-v3/DESIGN-SYSTEM.md)
- **架构升级方案：** [docs/CARENEXUS_UPGRADE_PLAN.md](docs/CARENEXUS_UPGRADE_PLAN.md)
- **系统质检报告：** [QUALITY_GATE_REPORT.md](QUALITY_GATE_REPORT.md)
- **测试计划与基线：** [TEST_PLAN_AND_REPORT.md](TEST_PLAN_AND_REPORT.md)
- **工程复盘与项目亮点：** [JOB_PORTFOLIO.md](JOB_PORTFOLIO.md)
- **医学知识来源声明：** [MEDICAL_KNOWLEDGE_SOURCES.md](MEDICAL_KNOWLEDGE_SOURCES.md)
- **部署指南（production / validation 环境分离与 HTTPS 清单）：** [deploy/部署指南.md](deploy/部署指南.md)

**数据与安全约束：**
1. 患者仅可访问本人及已授权家庭成员的预问诊会话、挂号记录、账单与电子病历；
2. 医生仅可操作归属于本人或本科室的待诊队列与病历记录；
3. 身份证号、手机号等敏感字段通过独立 `AES-256-GCM` 密钥加密落库；
4. 所有对话与敏感参数均通过 `POST JSON` 请求体传输，禁止进入 URL 查询参数。

## 许可证

本项目采用 [`LICENSE`](LICENSE) 文件所声明的开源许可证。
