<div align="center">

# CareNexus

### Care before code.

一个把患者描述、智能预问诊、人工接管和医生记录串成一条证据链的门诊 Agent 工作台。

<p>
  <a href="http://114.215.186.113/CareNexus/"><strong>进入在线体验 →</strong></a>
  ·
  <a href="QUALITY_GATE_REPORT.md">查看质检报告</a>
  ·
  <a href="JOB_PORTFOLIO.md">查看项目包装</a>
</p>

<p>
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/ci.yml?branch=main&label=CI" alt="CI status">
  <img src="https://img.shields.io/github/actions/workflow/status/UniqueDevJing/CareNexus/deploy-production.yml?branch=main&label=deploy" alt="Deploy status">
  <img src="https://img.shields.io/badge/Vue-3-42b883" alt="Vue 3">
  <img src="https://img.shields.io/badge/Spring%20Boot-3.5-6db33f" alt="Spring Boot 3.5">
  <img src="https://img.shields.io/badge/Java-21-007396" alt="Java 21">
</p>

</div>

> CareNexus 是一个面向门诊场景的求职展示与工程验证项目，不是已经完成真实医院、支付、临床或合规验收的医疗产品。项目使用测试数据和隔离验证环境，不替代医生诊断，也不使用真实患者资料。

## 先看产品，而不是先看代码

CareNexus 不把医疗服务做成一块传统的蓝白色后台，也不把 Agent 做成一个只会聊天的输入框。

它更像一张安静的门诊工作台：

- 患者先把不舒服说清楚；
- Agent 只在允许范围内追问、整理和调用工具；
- 信息不足、风险升高或工具异常时，任务进入人工接管；
- 医生最终完成判断、处置和结构化病历；
- 每一个关键动作都能回到状态、依据和操作者。

视觉上采用 **Evidence Ledger / Precision Calm** 方向：纸张般的暖灰底、深墨绿色工作区、克制的青绿色行动色和清晰的证据层级。它有医疗场景的秩序感，但不复制传统医院管理系统的视觉模板。

## 一条完整的就诊路径

```mermaid
flowchart LR
    A[患者自然语言描述] --> B[多轮预问诊]
    B --> C{风险与信息完整度}
    C -->|可自动继续| D[匹配科室 / 医生 / 号源]
    C -->|红旗征象 / 低置信度 / 异常| E[护士人工复核]
    D --> F[患者确认预约]
    E -->|补充信息或转人工| F
    F --> G[医生接诊]
    G --> H[结构化病历与医嘱]
    H --> I[患者回看就诊记录]
```

关键设计不是“让模型做更多”，而是让模型在确定性业务边界内做合适的事。

## 四个角色，一条共享链路

| 角色 | 工作台 | 解决的问题 |
| --- | --- | --- |
| 患者 | 智能导诊、就诊记录、费用与预约、检查结果、处方 | 不知道该说什么、去哪看、下一步做什么 |
| 护士 | 临床接管台 | 处理低证据、风险优先和需要补问的任务 |
| 医生 | 门诊接诊台 | 查看结构化信息，完成临床判断和病历记录 |
| 管理员 | 运营与安全工作台 | 维护基础数据、模型、知识、工具和执行审计 |

所有角色围绕同一条 `care_episode` 链路协作，而不是各自维护一套互相断开的演示页面。

## 产品能力

### 患者体验

- 自然语言描述不适，支持 SSE 流式预问诊；
- 保留上下文和就诊进度，刷新后可恢复会话；
- 识别红旗征象并优先提示急诊边界；
- 根据结构化信息匹配科室、医生和可用号源；
- 完成预约后查看账单、检查、处方和就诊记录。

### 临床协同

- 护士接管低置信度、信息不足和异常任务；
- 护士可以补问、转人工/急诊或确认分诊；
- 医生按授权范围查看候诊患者和健康背景；
- 医生保存病历草稿、检查医嘱和处方，并提交结构化记录；
- 关键状态变化写入可追溯的业务记录。

### Agent 运营与审计

- 模型配置、Prompt 模板和知识文档管理；
- 医学知识切片、来源审核和检索验证；
- 工具注册表与人工测试入口；
- Agent 执行时间线、步骤输入输出和工具调用日志；
- 调用量、失败率、延迟和人工复核队列观测。

## Agent 的边界

CareNexus 当前采用“单一门诊导诊 Agent + 确定性医疗业务工作流”，不为了展示多 Agent 而拆分模型角色。

模型可以：

1. 理解患者的自然语言表达；
2. 判断是否需要补充关键信息；
3. 在允许范围内提出受控工具调用；
4. 输出带状态、依据和下一步动作的建议。

服务端始终负责：

- 红旗症状和安全规则；
- Agent 最大步数、失败状态和超时处理；
- 患者、医生、护士和管理员的角色边界；
- 患者对象归属校验；
- 排班、号源扣减和预约事务；
- 病历提交锁定和人工复核状态；
- Agent 执行记录、工具日志和审计信息。

即使模型输出错误，也不能绕过服务端状态机直接修改号源、预约、账单或病历。

## 技术结构

```text
hospital-web-v2/     Vue 3 + Vite 前端工作台
hospital-v2/          Spring Boot 业务 API 与 Agent 编排
deploy/               Docker Compose、Nginx 和部署配置
docs/                 质检、验证和产品说明材料
```

| 层次 | 技术 |
| --- | --- |
| 前端 | Vue 3、Vite、Vue Router、Element Plus、GSAP |
| 后端 | Java 21、Spring Boot 3.5、Spring Security、Spring JDBC |
| Agent | LangChain4j、受控工具调用、SSE 流式响应 |
| 数据 | MySQL 8（生产配置）、H2（本地测试） |
| 部署 | Docker Compose、Nginx、GitHub Actions |
| 模型服务 | OpenAI 兼容接口；隔离验证环境使用确定性 Mock provider |

## 推荐体验顺序

如果你只想用几分钟理解这个项目：

1. 进入患者端，用 `patient / 123456` 查看已有就诊上下文；
2. 观察患者端如何把自然语言整理成下一步行动；
3. 使用 `nurse / 123456` 查看人工接管队列；
4. 使用 `doctor / 123456` 查看候诊队列和结构化病历工作区；
5. 使用 `admin / 123456` 查看运营指标、Agent 执行记录和工具日志；
6. 最后阅读质检报告，了解权限边界、异常路径和验证证据。

## 验证证据

以下结果来自本地隔离验证，不代表真实医院生产规模、医疗准确率或临床有效性。

| 验证项 | 结果 |
| --- | --- |
| Java 后端测试 | 75 通过，0 失败，MySQL 专项未跳过 |
| MySQL 并发专项 | 6 通过 |
| Docker 生产等价整栈 | MySQL 8、backend、Nginx 3/3 健康 |
| 浏览器临床主链路 | 患者 → 分诊 → 预约 → 医生病历 → 患者查看，1/1 通过 |
| 桌面 / 平板 / 移动端角色与 SSE | 15/15 通过 |
| 安全边界 | 未登录 401、越权 403、非法方法 405、限流 429 均已验证 |
| 前端生产构建 | Vite 构建通过 |

详细证据：

- [系统质检报告](QUALITY_GATE_REPORT.md)
- [测试计划与报告](TEST_PLAN_AND_REPORT.md)
- [前端重构记录](hospital-web-v2/FRONTEND_REDESIGN_REPORT.md)
- [求职项目包装材料](JOB_PORTFOLIO.md)
- [部署指南](deploy/部署指南.md)

## 在线体验

**入口：** [http://114.215.186.113/CareNexus/](http://114.215.186.113/CareNexus/)

| 账号 | 用途 |
| --- | --- |
| `patient / 123456` | 患者工作台 |
| `doctor / 123456` | 医生接诊台 |
| `nurse / 123456` | 护士临床接管台 |
| `admin / 123456` | 运营与安全工作台 |

> 以上是公开演示账号，仅用于体验测试数据。当前在线演示使用 HTTP，正式运营前必须替换账号、数据库密码、JWT 密钥和模型密钥，并完成 HTTPS、Nginx 安全响应头和真实环境验收。

## 本地运行

### 环境要求

- Java 21
- Maven 3.9+
- Node.js 20+
- MySQL 8（默认 H2 可用于本地测试）

不要把 `.env`、模型密钥或数据库密码提交到 Git。

### 后端

```bash
cd hospital-v2
mvn test
mvn spring-boot:run
```

后端默认监听 `18092`，接口前缀为 `/v2/api`：

```bash
curl http://127.0.0.1:18092/v2/api/health
```

### 前端

```bash
cd hospital-web-v2
npm ci
npm run dev
```

默认入口：[http://127.0.0.1:5192/CareNexus/](http://127.0.0.1:5192/CareNexus/)

如果后端地址不同：

```powershell
$env:V2_BACKEND = "http://127.0.0.1:18092"
npm run dev -- --host 127.0.0.1 --port 5192
```

## Docker 生产等价验证

该环境使用隔离 MySQL 8、测试数据和 Mock provider，不连接真实生产服务：

```powershell
docker compose -p carenexus-validation `
  -f deploy/docker-compose.validation.yml down --volumes --remove-orphans

docker compose -p carenexus-validation `
  -f deploy/docker-compose.validation.yml up -d --build

Invoke-WebRequest http://127.0.0.1:18093/v2/api/health
Invoke-WebRequest http://127.0.0.1:8083/CareNexus/
```

浏览器验收：

```powershell
cd hospital-web-v2
npx playwright test -c production-validation.config.js audit-e2e/clinical-flow.spec.js
npx playwright test -c production-validation.config.js audit-e2e/roles.spec.js --project=desktop
npx playwright test -c production-validation.config.js audit-e2e/roles.spec.js --project=tablet
npx playwright test -c production-validation.config.js audit-e2e/roles.spec.js --project=mobile
```

验证结束后清理隔离容器和临时卷：

```powershell
docker compose -p carenexus-validation `
  -f deploy/docker-compose.validation.yml down --volumes --remove-orphans
```

## 安全边界与诚实声明

- 患者只能读取自己的会话、预约、账单和就诊记录；
- 医生只能处理分配给自己的患者；
- 管理资源和医护资源使用角色权限隔离；
- 患者敏感字段使用独立 AES-256-GCM 密钥加密；
- MySQL profile 拒绝占位 JWT、复用 JWT 的 AES key 和生产 Mock provider；
- 患者聊天内容通过 POST JSON body 传输，不通过 URL 查询参数传递；
- 出现危急症状时应立即线下就医，系统建议不替代医生诊断。

准确的项目定位是：这是一个完成了生产等价验证、具备真实业务链路和工程证据的求职与长期运营原型，不是已经通过真实医院、支付、临床和合规验收的生产系统。

## 相关项目

- [MinutesTrace](https://github.com/UniqueDevJing/minutestrace/)：会议资料、音视频转写、证据链纪要、行动项和人工审批协同工作台。

## 许可证

本项目采用仓库中的 [`LICENSE`](LICENSE) 文件所声明的许可证。
