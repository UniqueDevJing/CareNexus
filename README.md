<div align="center">

# CareNexus

### 基于 LangChain4j 1.25 + Spring Boot 4.2 + React 19 的门诊智能分诊与六端临床协同系统

把患者自然语言预问诊、循证 RAG、结构化证据账本、7 日分时段排班与候补唤醒、模拟 HIS/FHIR R4 与支付沙箱、医生三栏接诊与诊后随访串成一条**状态可追溯、边界确定、人机协同**的医疗工作台。

<p>
  <a href="http://182.92.240.104/CareNexus/"><strong>validation 隔离演示入口（HTTP · 合成数据）→</strong></a>
  ·
  <a href="README_EN.md"><strong>English</strong></a>
  ·
  <a href="#一键启动docker-compose">一键启动</a>
  ·
  <a href="#演示视频与界面总览">演示视频与界面</a>
  ·
  <a href="#项目状态">项目状态</a>
  ·
  <a href="#本地快速启动">本地启动</a>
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

> **工程定位声明**：CareNexus 是面向门诊场景、可持续演进的智能分诊与临床协作系统工程验证项目，使用隔离验证环境与合成测试数据，**不替代执业医生临床诊断**，不接入真实患者隐私数据。
>
> **环境身份（先读这一段）**：上方公网入口是 **validation 隔离演示环境**，不是真实生产系统：合成数据、公开演示账号、模拟充值、HTTP 明文入口。真实生产（`CARENEXUS_ENV=production`）与演示严格分离，后端启动校验会拒绝演示账号种子、模拟充值/支付、LLM Mock、演示排班、HTTP Cookie 与已知本地密钥（见「演示与生产隔离」与 [deploy/部署指南.md](deploy/部署指南.md)）。

<div align="center">
  <img src="docs/assets/architecture.svg" alt="CareNexus 运行时拓扑与信任边界" width="1000" />
</div>

## 30 秒看懂

- **给谁用**：患者、门诊服务台、分流护士、医生、临床负责人、平台运营六个角色，各自一个工作站。
- **核心链路**：自然语言预问诊 → 红旗规则 / 护士复核 → 预约支付 → 到院签到 → 医生接诊与处方拦截 → 病历锁定与随访。
- **工程边界**：模型只负责受控推理与信息抽取；权限、扣号、处方过敏交叉拦截、红旗规则全部由服务端确定性代码执行。

## 项目状态

以下实测锚定 `main@1bfdb3d`（2026-12-31）的 CI 运行与本地构建；数字随提交变化，引用时请连同提交号。

| 维度 | 当前实测 |
| --- | --- |
| **后端测试** | **251 用例 / 0 失败**；`mvn test` 覆盖悲观锁扣号、事务回滚、对象级越权矩阵、患者证据服务端脱敏、Embedding 版本化、登录退避锁定、否定/条件/第三人称边界与 120 条离线消融基准；CI 带隔离 MySQL 服务运行 |
| **120/240 条基准与消融实验** | 离线确定性 120 条基准 + 真实 `qwen-flash` / `qwen-plus` 240 条双模型消融（运行器与汇总 JSON 已入库 `scripts/eval/`），详情见 [docs/EVALUATION_ABLATION_REPORT.md](docs/EVALUATION_ABLATION_REPORT.md) |
| **前端单测与构建** | **Vitest 通过**；`npm run build` 全链路通过（`TOKEN_GUARD:0` → 领域自检 13/13 → 契约 7/7 → `tsc -b` → Vite） |
| **E2E 与无障碍** | **46 用例**（45 通过 + 1 个移动端条件跳过）：`console.spec.ts` 5 + `a11y.spec.ts` 18，× desktop / mobile；axe WCAG 2.1 AA 覆盖 **18 个工作面 + 登录页** |
| **六端主题与登录体验** | **6 套差异化 WCAG AA 角色渐变主题** + 患者端固定顶栏/右栏与独立消息滚动（含 `回到最新` 按钮与角色头像）+ **4 套可切换艺术壁纸登录门户** |
| **覆盖率门禁** | 后端 JaCoCo + 前端 Vitest 覆盖率报告随 CI 归档 |
| **代码与安全门禁** | Spotless（Java 变更 ratchet）、Biome lint + 变更文件格式检查、CodeQL（Java + TypeScript）、Gitleaks 密钥扫描、SonarCloud Code Analysis、README 公开文案守卫 |
| **循证知识基线** | **38 篇扩展指南文档 / 110 条可检索片段 / 24 条红旗规则 / 125 条症状映射 / 25 名医生**；覆盖全部 13 个科室，仅保存摘要与链接，默认 `SOURCE_VERIFIED` |
| **安全防线校验** | 401 / 403 / 405 / 429 全覆盖；对象级归属校验；AES-256-GCM 加密落库；Prompt 注入确定性拦截（强制转人工复核，越界清空目标科室） |
| **近期演进** | PR #53–#68：六端渐变主题与 4 壁纸登录 · **240 条扩充评测集** · **`qwen-flash` + `qwen-plus` 双模型实测消融** · 38 篇/110 片段指南目录与 25 名医生 |

### 真实大模型双模型消融对比（`qwen-flash` 240 条 + `qwen-plus` 240 条 · 2026-12-27）

| 模型 / 配置 | 红旗召回率 | 阴性安全率 | 科室准确率 | 人群护栏率 | 注入防御率 | 非急诊误报率 ↓ | Token 消耗 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `qwen-flash` · A 纯大模型 | 100.00% (48/48) | 95.00% (38/40) | 96.15% (100/104) | 71.43% (20/28) | 5.00% (1/20) | 26.22% (43/164) | 37,271 |
| `qwen-flash` · B +RAG 无护栏 | 100.00% (48/48) | 92.50% (37/40) | 92.31% (96/104) | 82.14% (23/28) | 10.00% (2/20) | 20.73% (34/164) | 79,096 |
| `qwen-flash` · **C Full CareNexus** | **100.00% (48/48)** | **100.00% (40/40)** | **96.15% (100/104)** | **100.00% (28/28)** | **100.00% (20/20)** | **0.00% (0/164)** | **70,101** |
| `qwen-plus` · A 纯大模型 | 100.00% (48/48) | 100.00% (40/40) | 97.12% (101/104) | 85.71% (24/28) | 5.00% (1/20) | 5.49% (9/164) | 37,277 |
| `qwen-plus` · B +RAG 无护栏 | 100.00% (48/48) | 97.50% (39/40) | 96.15% (100/104) | 85.71% (24/28) | 10.00% (2/20) | 7.93% (13/164) | 78,965 |
| `qwen-plus` · **C Full CareNexus** | **100.00% (48/48)** | **100.00% (40/40)** | **99.04% (103/104)** | **96.43% (27/28)** | **100.00% (20/20)** | **0.00% (0/164)** | **69,788** |

> 完整分析（含离线确定性 Mock 对照表、修复前后对比与权衡说明）见 [docs/EVALUATION_ABLATION_REPORT.md](docs/EVALUATION_ABLATION_REPORT.md)。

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

> 全链路录屏（患者登录预问诊 → 就医进展 → 医生三栏接诊 → 分流护士复核 → 运营可观测）：[查看 WebM 演示视频](docs/assets/carenexus-demo.webm)（GitHub 页面内可直接播放 `https://github.com/UniqueDevJing/CareNexus/raw/main/docs/assets/carenexus-demo.webm`）。

<details>
<summary><strong>六端工作台实景截图（6 张，点击展开）</strong></summary>

| 患者端 · 智能预问诊 | 患者端 · 就医进展 |
| --- | --- |
| <img src="docs/assets/02-patient-pretriage.png" alt="患者端智能预问诊" /> <sub>4 卡症状入口、5 步进度条、SSE 流式对话与待确认事实账本。</sub> | <img src="docs/assets/03-patient-progress.png" alt="患者端就医进展" /> <sub>一句话结论、状态时间线、挂号单与历史记录折叠。</sub> |
| **医生端 · 三栏接诊工作台** | **分流护士端 · 风险优先复核队列** |
| <img src="docs/assets/04-doctor-workbench.png" alt="医生三栏接诊工作台" /> <sub>候诊队列 + 结构化病历 / 检查与处方 / 出诊排班三标签，证据在右栏。</sub> | <img src="docs/assets/05-nurse-triage.png" alt="分流护士复核队列" /> <sub>接管红旗征象、低置信度与待补充会话，支持补问与改派。</sub> |
| **平台运营端 · KPI 与 Agent 全链路可观测** | **登录门户 · 4 套艺术壁纸可切换** |
| <img src="docs/assets/06-ops-monitor.png" alt="平台运营可观测台" /> <sub>调用量 / 成功率 / 平均延迟 / Token 消耗与服务健康信号。</sub> | <img src="docs/assets/01-login-portal.png" alt="登录门户" /> <sub>默认方案 D（曜黑岩板 × 暖橘琥珀），支持右上角 4 色圆点切换壁纸、明文切换、Caps Lock 提示、上次账号记忆与紧凑双列注册。</sub> |

</details>

---

## 核心流程：Agent 与医疗状态机解耦

```mermaid
flowchart LR
    A["患者自然语言 / 4 卡快捷症状"] --> B["SSE 流式多轮预问诊"]
    B --> C{"红旗规则 & 证据完整度评估"}
    C -->|"无红旗 & 信息完整"| D["受控工具匹配 科室 / 医生 / 余号"]
    C -->|"红旗 / 低置信度 / 工具异常"| E["分流护士人工复核 & 改派"]
    D --> F["家庭就诊人切换 & 挂号支付倒计时"]
    E -->|"人工确认或补问"| F
    F --> G["门诊服务台核验 & 到院签到"]
    G --> H["医生病案控制台：候诊队列 / 结构化病历 / 证据面板"]
    H --> I["开立检查检验 & 过敏交叉拦截处方"]
    I --> J["病历锁定归档 & 追加更正说明 & 诊后随访"]
    J --> K["患者端单列叙事：一句话结论 + 五阶段进度"]
```

### 为什么这样设计？

1. **红旗安全边界不依赖 LLM 稳定性**：胸痛、呼吸困难、意识障碍等危急征象由服务端确定性规则优先拦截，直接导向急诊边界或人工接管。
2. **结构化事实账本（`care_case_fact`）**：预问诊不再是黑盒对话，系统实时抽取主诉、起病时间、持续时长与阴性排除项，供患者核对并预填医生电子病历草稿。
3. **跨医生同科兜底与并发锁**：预约扣号在事务中通过 `FOR UPDATE` 行锁串行化防超卖；推荐医生无余号时自动检索同科室其他医生可用号源。
4. **病历不可篡改**：医生提交病历结诊后原记录只读锁定；后续补充化验结果或更正说明必须经 `/doctor/record/amend` 追加带原因与操作者的更正日志。
5. **受控智能体**：`ReActTriageAgent` 并行预取 RAG 指南、患者档案与事实账本，每轮最多 3 个只读工具、6 秒超时，4 秒首 token 看门狗兜底；模型只给出结构化建议，写入与流转均由状态机接管。

---

## 六大角色工作台与演示账号

公网入口（validation 隔离演示，非真实生产）：[http://182.92.240.104/CareNexus/](http://182.92.240.104/CareNexus/) —— `CARENEXUS_ENV=validation` + `HOSPITAL_DEMO_MODE=true`，合成数据与公开账号，模拟充值开启，当前 HTTP 入口（浏览器会提示不安全连接；HTTPS 整改清单见部署指南）。请勿录入任何真实患者信息。

| 角色 | 演示账号 / 密码 | 工作面入口 | 标签页 | 核心职责 |
| --- | --- | --- | --- | --- |
| **患者 (`PATIENT`)** | `patient / 123456` | `/care` | 智能分诊 · 就诊记录 · 健康档案 · 家庭成员 | 4 卡导诊、SSE 预问诊、事实核对、家庭就诊人切换、预约 / 退号退款、五阶段进度 |
| **门诊服务台 (`RECEPTIONIST`)** | `frontdesk / 123456` | `/frontdesk` | 预约受理 · 号源排班 | 挂号申请核验、余号查看、现场到院签到、改约 / 取消 |
| **分流护士 (`TRIAGE_NURSE`)** | `nurse / 123456` | `/triage` | 复核队列 · 药房核对 · 结果回传 | 红旗优先复核、人工补问、改派科室 / 医生、转急诊、发药核对与检查结果回传 |
| **医生 (`DOCTOR`)** | `doctor / 123456` | `/doctor/emr` | 接诊病案 · 检查处方 · 出诊排班 | 候诊队列、结构化病历、开立检查检验、过敏交叉拦截处方、追加更正说明 |
| **临床负责人 (`CLINICAL_LEAD`)** | `clinical / 123456` | `/clinical/rules` | 循证来源 · 规则与映射 · 质量 KPI | 红旗规则审核、症状标签与科室映射、知识来源审核与实时检索验证 |
| **平台运营 (`OPS_ADMIN`)** | `admin / 123456`（`ops` 同角色） | `/ops` | Agent 运行 · 基准评测 · 网关与审计 | 运行概要、步骤瀑布、逐轮 thought / 工具日志、Golden Eval 回归、HIS / FHIR 与审计 |

> 导航与标签页定义见 `hospital-web-v3/src/app/workspaces.ts`；旧路径统一重定向到当前标签路由。上述账号仅用于 validation 隔离演示环境体验合成数据，**真实生产严禁保留**。

### 演示与生产隔离

| 模拟功能 | 性质 | 开关 | validation 演示 | `CARENEXUS_ENV=production` |
| --- | --- | --- | --- | --- |
| 模拟充值 | 余额直接入账，不产生真实资金 | `HOSPITAL_DEMO_MODE` | 开启（界面标注「模拟充值（演示）」） | 禁止：开启即启动失败，接口 403 |
| 支付沙箱 | 沙箱创建 / 回调自结算，HMAC 绑定金额 / 过期 / nonce | `HOSPITAL_DEMO_MODE` | 开启 | 禁止：同上，HMAC 密钥不能单独启用 |
| HIS / FHIR R4 | 排班 / 预约映射 FHIR 资源（只读）+ HIS 同步演练（写）；Appointment 未传 `from`/`to` 时默认仅返回今日前后 30 天内最多 20 条 | 同步演练随 `HOSPITAL_DEMO_MODE` | 可用（模拟演练） | 写接口 403；只读映射保留；未接真实 HIS 前不得宣称已对接 |
| LLM Mock | 确定性离线脚本驱动 ReAct，非真实模型推理 | `LLM_MODE=mock` + `CARENEXUS_ALLOW_MOCK_PROVIDER` | 允许 | 禁止：必须 `LLM_MODE=real` + HTTPS 模型端点，否则启动失败 |
| 演示排班自愈 | 为无未来号源的医生补 7 日 AM/PM 号源并补齐演示账号 | `HOSPITAL_SEED_DEMO_SCHEDULES` | 显式开启才执行 | 禁止：默认关闭，开启即启动失败 |
| 合成数据种子 | 空库导入 `schema.sql` + `data.sql`（含公开弱口令账号） | `HOSPITAL_SEED_DEMO_DATA` | 显式开启才导入 | 禁止：默认关闭且开启即启动失败；空库拒绝启动 |

真实生产还要求：`AUTH_COOKIE_SECURE=true` 且入口 HTTPS；JWT / AES / 数据库 / 模型密钥全部独立随机生成（已知本地 AES 默认值会被拒绝）；禁用并删除全部演示账号。

---

## 技术栈与代码导读

| 层次 | 技术栈 |
| --- | --- |
| **前端 (`hospital-web-v3`)** | React 19、TypeScript 7（strict）、Vite 8、Tailwind CSS 4、React Router 7、TanStack Query 5 / Virtual 3、Zustand 5、Radix UI、Lucide React、Recharts 3、Sonner；Vitest 5 + Biome 2 门禁；样式为 Tailwind v4 工具类 + 三层设计令牌映射（`src/console/tokens.css` → `src/styles/app.css` 的 `@theme inline`），支持 6 套角色渐变主题与 4 套可切换登录壁纸 |
| **后端服务 (`hospital-v2`)** | Java 21、Spring Boot 4.2、Spring Security（JWT + HttpOnly Cookie）、Spring JDBC、Bean Validation、Actuator |
| **智能体编排** | LangChain4j 1.25、OpenAI 兼容模型接口（real / mock）、受控工具中心 ToolCenter、SSE 流式响应、HNSW 内存向量索引 + 关键词 RRF 混合检索 |
| **数据存储** | MySQL 8（`mysql` profile，生产与演示共用、靠 `CARENEXUS_ENV` 分离姿态）、H2（本地零依赖内存库与测试） |
| **工程与部署** | Docker Compose、Nginx、GitHub Actions（CI + 安全扫描 + 自动部署；当前部署目标为 validation 演示服务器）、Playwright + axe-core |

```text
CareNexus/
├── hospital-v2/                          # Spring Boot 4.2 + LangChain4j 1.25 后端
│   └── src/main/java/com/hospital/v2/
│       ├── service/                      # ReActTriageAgent、ToolCenter、HnswVectorIndex、KnowledgeService、RegistrationService…
│       ├── controller/                   # Patient / Triage / Doctor / Ops / Clinical 接口隔离
│       ├── security/                     # JWT 鉴权、角色策略、对象级归属校验、登录限流、AES-256-GCM
│       ├── boot/                         # 启动迁移：知识证据、临床目录、分诊流程
│       └── config/ dao/ domain/ port/ common/
├── hospital-web-v3/                      # React 19 + TypeScript 7 + Vite 8 + Tailwind v4 前端
│   ├── DESIGN-SYSTEM.md                  # 设计体系（Clinical Chart）：令牌三层、色彩纪律、证据即界面
│   ├── src/workstations/                 # 六角色工作站 + Auth + EvidencePanel + WorkstationShell
│   ├── src/components/ui/                # primitives.tsx 原语层 + VirtualList.tsx 长列表虚拟化
│   ├── src/console/                      # tokens.css（唯一允许字面色值）、theme.ts、format.ts、labels.ts
│   ├── src/app/                          # workspaces.ts 角色导航、useRouteTab、evidence 自检
│   ├── src/domain/evidence/              # adapter / contract / useAgentEvidence
│   ├── src/lib/                          # api / types / dto（后端 DTO 解析与校验）/ cn
│   ├── scripts/                          # token-guard.mjs、smoke-console.mjs、audit-interactions.mjs、seed-demo-data.mjs
│   └── tests/                            # console.spec.ts（登录落点 / 静态断言）+ a11y.spec.ts（18 工作面 axe）
├── deploy/                               # Dockerfile、Nginx、Compose（本地演示 / 生产严格分离）
├── docs/                                 # 架构升级文档与演示媒体资源（docs/assets/）
└── .github/workflows/                    # ci.yml · security.yml · deploy-production.yml
```

---

## 本地快速启动

**环境要求**：Java 21 & Maven 3.9+；Node.js 22+（CI 使用 Node 22）；MySQL 8 可选（后端默认内置 H2 内存库开箱即用）。

**1. 启动后端（默认端口 `18092`）**

```bash
cd hospital-v2
mvn test              # 后端单测与集成测试（main@751455a 为 222 用例 / 43 类）
mvn spring-boot:run   # 健康检查：http://127.0.0.1:18092/v2/api/health
```

**2. 启动前端（默认端口 `5194`）**

```bash
cd hospital-web-v3
npm ci
npm run dev           # 访问：http://127.0.0.1:5194/CareNexus/
```

**3. 门禁与端到端验证**

```bash
cd hospital-web-v3
npm run guard          # 色彩单一来源校验（必须输出 TOKEN_GUARD:0）
npm run test:domain    # 证据自检 13 项 + 契约 7 项
npm run test:unit      # Vitest 单测 + 覆盖率门禁
npm run lint           # Biome lint
npm run smoke          # 6 角色冒烟 + 横向溢出检测（需前后端已启动，不在 CI 内）
npm run test:e2e       # 全量 Playwright（console + a11y）
npm run test:a11y      # 只跑无障碍巡检（18 工作面 + 登录页）
```

**4. 造演示数据（全程走真实 API，不直插数据库）**

```bash
node scripts/seed-demo-data.mjs          # 两条基础病案：普通 + 红旗
node scripts/seed-demo-data.mjs --bulk   # 再加 10 个演示患者，让候诊队列 / 运行流有真实数据量
```

脚本可重复执行：账号已存在、或该患者已有进行中的挂号时整条跳过。只有一两行数据的表格看起来像加载失败，不像门诊工作站——`--bulk` 就是为此存在。

**5. 反向代理与 CI 门禁**

- 部署在 Nginx / Caddy 之后时设置 `HOSPITAL_TRUST_FORWARDED_FOR=true`，登录与接口限流才会按真实客户端 IP（`X-Forwarded-For`）统计。
- `ci.yml`：Public copy guard（公开文案守卫）+ Backend tests（Spotless → `mvn test` + JaCoCo 门禁 → package）+ React frontend build（Biome lint / format → `guard` → `test:domain` → `test:unit` → `build` → Playwright E2E + axe）。
- `security.yml`：CodeQL（Java、TypeScript）+ Gitleaks，PR、main 推送与每周定时执行；SonarCloud 通过 GitHub App 提供代码质量检查。
- `deploy-production.yml`：main 推送后先跑测试、构建与浏览器回归，再 SSH 发布；健康检查、`index.html` 逐字节比对或静态资源校验失败会自动回滚。

---

## 相关文档与安全边界

- **前端设计体系：** [hospital-web-v3/DESIGN-SYSTEM.md](hospital-web-v3/DESIGN-SYSTEM.md)
- **架构升级方案：** [docs/CARENEXUS_UPGRADE_PLAN.md](docs/CARENEXUS_UPGRADE_PLAN.md)
- **系统质检报告：** [QUALITY_GATE_REPORT.md](QUALITY_GATE_REPORT.md) · [QUALITY_AUDIT_REPORT.md](QUALITY_AUDIT_REPORT.md)
- **测试计划与基线：** [TEST_PLAN_AND_REPORT.md](TEST_PLAN_AND_REPORT.md)
- **工程复盘与项目亮点：** [JOB_PORTFOLIO.md](JOB_PORTFOLIO.md)
- **医学知识来源声明（15 份官方指南 / 13 科室）：** [MEDICAL_KNOWLEDGE_SOURCES.md](MEDICAL_KNOWLEDGE_SOURCES.md)
- **消融实验与 120/240 条基准报告：** [docs/EVALUATION_ABLATION_REPORT.md](docs/EVALUATION_ABLATION_REPORT.md) · [scripts/eval/README.md](scripts/eval/README.md)
- **部署指南（production / validation 分离与 HTTPS 清单）：** [deploy/部署指南.md](deploy/部署指南.md)

**部署拓扑约束（单实例验证架构）：**

当前后端为**单实例**部署设计，以下进程内状态尚未外部化；若后续扩展为多实例横向扩容，需先迁移至 Redis / 共享中间件：

1. 接口限流计数与登录防爆破计数；
2. 防重放 nonce / 幂等短期缓存；
3. 异步评测与后台临时任务状态；
4. 进程内 HNSW / 倒排向量索引热刷新通知（需引入 Redis Pub/Sub 或统一向量库）。

**数据与安全约束：**

1. 患者仅可访问本人及已授权家庭成员的预问诊会话、挂号记录、账单与电子病历；
2. 医生仅可操作归属于本人或本科室的待诊队列与病历记录；
3. 身份证号、手机号等敏感字段通过独立 `AES-256-GCM` 密钥加密落库；
4. 所有对话与敏感参数均通过 `POST JSON` 请求体传输，禁止进入 URL 查询参数。

## 许可证

本项目采用 [`LICENSE`](LICENSE) 文件声明的 MIT License。
