<div align="center">

# CareNexus

### 基于 LangChain4j + Spring Boot + React 19 的门诊智能分诊与临床协作系统

把患者自然语言预问诊、结构化证据账本、风险分层、预约支付、医生三栏接诊与诊后随访串成一条可追溯的医疗协同工作台。

<p>
  <a href="http://114.215.186.113/CareNexus/"><strong>进入在线体验 →</strong></a>
  ·
  <a href="docs/CARENEXUS_UPGRADE_PLAN.md">升级架构方案</a>
  ·
  <a href="QUALITY_GATE_REPORT.md">查看质检报告</a>
  ·
  <a href="JOB_PORTFOLIO.md">查看项目包装</a>
</p>

<p>
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/ci.yml?branch=main&label=CI" alt="CI status">
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/deploy-production.yml?branch=main&label=deploy" alt="Deploy status">
  <img src="https://img.shields.io/badge/React-19-61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178c6" alt="TypeScript 5.7">
  <img src="https://img.shields.io/badge/Vite-6-646cff" alt="Vite 6">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-4-38bdf8" alt="Tailwind CSS 4">
  <img src="https://img.shields.io/badge/Spring%20Boot-3.5-6db33f" alt="Spring Boot 3.5">
  <img src="https://img.shields.io/badge/LangChain4j-1.15-1f6feb" alt="LangChain4j 1.15">
  <img src="https://img.shields.io/badge/Java-21-007396" alt="Java 21">
  <img src="https://img.shields.io/badge/MySQL-8-4479a1" alt="MySQL 8">
</p>

</div>

> CareNexus 是一个面向门诊场景、可持续演进的智能分诊就医系统原型与工程验证项目，不是已经完成真实医院、支付、临床或合规验收的医疗产品。项目使用测试数据和隔离验证环境，不替代医生诊断，也不使用真实患者资料。

## 设计理念：Precision Calm 2.0

CareNexus 不把医疗系统做成传统的蓝白色表单后台，也不把 Agent 做成一个孤立的聊天输入框，而是一张安静、克制、证据可溯源的门诊协作工作台：

- **视觉体系**：采用 **Precision Calm 2.0** 设计语言——浅暖纸张底色（`#f6f5f0`）、深医疗青行动色（`#145c63`）、柔和高光卡片层级、`12px–18px` 圆角、等宽数字对齐（`tabular-nums`）以及全中文化临床界面。
- **确定性边界**：患者先把不适说清楚；Agent 只在允许范围内追问、整理证据链和提出受控工具调用；遇到红旗征象、信息不足或工具异常时自动转入人工复核，最终由护士与医生完成临床决策。

## 一条完整的就诊与临床闭环

```mermaid
flowchart LR
    A[患者自然语言描述 / 症状快捷卡] --> B[SSE 流式多轮预问诊]
    B --> C{红旗风险与证据完整度}
    C -->|可自动继续| D[匹配科室 / 医生 / 号源]
    C -->|红旗征象 / 低置信度 / 异常| E[分流护士人工复核]
    D --> F[家庭就诊人切换 & 挂号支付倒计时]
    E -->|补问或转诊确认| F
    F --> G[医生三栏工作台：患者横幅 / 证据链 / 病历检查处方]
    G --> H[成分级过敏交叉拦截 & 诊后随访计划]
    H --> I[患者端 Status Hero 进度追踪与复诊提醒]
```

## 六大角色工作台

| 角色 | 工作台入口 | 核心职责与升级能力 |
| --- | --- | --- |
| 患者 (`PATIENT`) | 智能导诊 / 就医进展 / 家庭档案 | 6 卡症状快捷入口、关怀大字模式、档案袋折叠抽屉、家庭就诊人切换、挂号支付倒计时、诊后随访 |
| 门诊服务台 (`RECEPTIONIST`) | 预约服务台 | 集中处理预约申请、号源排班核验与到诊状态流转 |
| 分流护士 (`TRIAGE_NURSE`) | 风险分流台 | 接管低置信度、红旗征象和待补充任务，支持补问、转人工/急诊或确认分诊 |
| 医生 (`DOCTOR`) | 三栏接诊工作台 | 吸顶患者横幅 + 三栏独立滚动（待诊队列 / 全息证据链 / 结构化病历、检查检验、处方开立与过敏交叉拦截） |
| 临床负责人 (`CLINICAL_LEAD`) | 临床治理台 | 审核红旗规则、症状体系、科室映射、知识来源链路与质量信号复核 |
| 平台运营 (`OPS_ADMIN`) | 运行与安全监控台 | 顶部 4 卡 KPI 指标带（调用量/成功率/延迟/Token）、Agent 执行时间线、工具日志、审计轨迹与访问边界 |

所有角色围绕同一条 `care_episode` 链路协同工作；旧版 `nurse`、`admin` 账号在兼容层自动映射到对应角色，确保无缝切换。

## 核心产品能力

### 1. 患者沉浸式导诊与适老化体验
- **分屏登录与快速体验**：Split-Screen 登录/注册页内置演示账号一键填充，零门槛切换不同角色。
- **高效预问诊**：空状态提供 6 张常见症状快捷卡一键发起对话；支持 SSE 流式输出与刷新会话恢复。
- **关怀大字 & 抽屉布局**：支持一键切换 **关怀大字** 模式，右侧证据档案袋支持折叠/展开以释放阅读空间。
- **家庭就诊人 & 全程追踪**：支持管理本人与家庭成员健康档案（过敏史、慢病史）；就医进展页通过顶部 **Status Hero** 卡片聚合呈现分诊、待支付倒计时、检查单、处方及诊后随访计划。

### 2. 医生三栏接诊工作台
- **吸顶患者横幅**：切换患者后顶部常驻姓名、性别、年龄、科室、挂号单号及高危过敏史红色警示胶囊。
- **三栏独立视口滚动**：桌面端左、中、右三栏各自独立滚动，一边对照 AI 整理的主诉/现病史草稿与红旗证据，一边开立检查单、药品处方并触发成分级过敏交叉拦截。
- **临床接管与结诊**：支持接收护士转交的临床接管任务，完成病历锁定并生成诊后随访建议。

### 3. 安全边界与 Agent 可观测性
- **服务端强约束**：红旗安全规则、患者归属校验、排班号源扣减事务、病历锁定、AES-256-GCM 敏感字段加密均由服务端强制执行，模型无法越权改写状态机。
- **全链路可观测**：平台运营台完整记录每次 Agent 运行的步骤、耗时、Token 用量、工具调用入参出参与操作审计日志。

## 技术架构

```text
hospital-web-v3/     React 19 + TypeScript + Tailwind CSS 4 + Vite 6 唯一生产前端
hospital-v2/          Java 21 + Spring Boot 3.5 + LangChain4j 业务 API 与 Agent 编排
deploy/               Docker Compose、Nginx 反向代理与生产部署脚本
docs/                 架构设计与升级演进方案
```

| 层次 | 技术栈 |
| --- | --- |
| 生产前端 | React 19、TypeScript 5.7、Tailwind CSS 4、Vite 6、React Router 7、TanStack Query、Zustand、Zod、Lucide React |
| 后端服务 | Java 21、Spring Boot 3.5、Spring Security、Spring JDBC |
| 智能体编排 | LangChain4j 1.15、OpenAI 兼容模型接口、RAG 知识库、受控工具调用、SSE 流式响应 |
| 数据存储 | MySQL 8（生产配置）、H2（本地测试） |
| 工程与部署 | Docker Compose、Nginx、GitHub Actions（CI + 生产自动发布）、Playwright E2E |

## 在线体验

**公网入口：** [http://114.215.186.113/CareNexus/](http://114.215.186.113/CareNexus/)

| 演示账号 / 密码 | 角色 | 体验重点 |
| --- | --- | --- |
| `patient / 123456` | 患者 | 6 卡症状快捷导诊、关怀大字、家庭就诊人、支付倒计时与诊后随访 |
| `frontdesk / 123456` | 门诊服务台 | 预约申请核验、号源与到诊状态管理 |
| `nurse / 123456` | 分流护士 | 风险优先复核队列、人工补问与转诊 |
| `doctor / 123456` | 医生 | 吸顶患者横幅、三栏接诊台、开立检查与处方过敏拦截 |
| `clinical / 123456` | 临床负责人 | 红旗规则、症状映射、知识来源审核与质量回看 |
| `ops / 123456` | 平台运营 | KPI 指标带、Agent 运行时间线、工具日志、审计与访问边界 |
| `admin / 123456` | 系统管理员 | 兼容运营能力及医生账号绑定 |

> 以上为隔离验证环境的公开演示账号，仅用于体验测试数据。正式商业运营前须更换账号、数据库密码、JWT 密钥与模型密钥，并启用 HTTPS。

## 验证证据

最近一次主干发布已通过完整的本地与云端流水线验证：

| 验证项 | 结果 |
| --- | --- |
| Java 后端 | `mvn test` 与生产 JAR 打包全部通过 |
| React v3 前端 | `tsc -b && vite build` 零报错通过 |
| Playwright E2E 回归 | 桌面端与移动端共 28 条用例回归通过（26 passed，2 视口条件跳过，0 failed） |
| 生产自动部署 | GitHub Actions 分块上传、Docker 容器重启、健康检查与 Nginx 验证通过 |
| 安全边界 | 未登录 401、越权 403、非法方法 405、限流 429 均有自动化测试覆盖 |

相关文档：
- [前后端协同升级方案](docs/CARENEXUS_UPGRADE_PLAN.md)
- [系统质检报告](QUALITY_GATE_REPORT.md)
- [测试计划与报告](TEST_PLAN_AND_REPORT.md)
- [求职项目包装材料](JOB_PORTFOLIO.md)
- [部署指南](deploy/部署指南.md)

## 本地运行

### 环境要求
- Java 21 & Maven 3.9+
- Node.js 20+
- MySQL 8（本地快速验证可直接使用内置 H2 内存库）

### 启动后端

```bash
cd hospital-v2
mvn test
mvn spring-boot:run
```

后端默认监听 `18092`，健康检查地址：`http://127.0.0.1:18092/v2/api/health`

### 启动前端

```bash
cd hospital-web-v3
npm ci
npm run dev
```

默认访问地址：[http://127.0.0.1:5194/CareNexus/](http://127.0.0.1:5194/CareNexus/)

## 安全边界与诚实声明

- 患者仅可访问本人及已授权家庭成员的会话、预约、账单与就诊记录；
- 医生仅可处理分配给本人或本科室的待诊患者；
- 患者敏感字段采用独立 AES-256-GCM 密钥加密存储；
- 聊天内容通过 POST JSON body 传输，不通过 URL 查询参数传递；
- 出现胸痛、呼吸困难等危急症状时系统将触发红旗拦截并提示立即线下急诊，不替代医生诊断。

## 相关项目

- [MinutesTrace](https://github.com/UniqueDevJing/minutestrace/)：会议资料、音视频转写、证据链纪要、行动项和人工审批协同工作台。

## 许可证

本项目采用仓库中的 [`LICENSE`](LICENSE) 文件所声明的许可证。
