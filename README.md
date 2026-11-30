# CareNexus｜门诊导诊 Agent

CareNexus 是一个面向门诊场景的 Agent 工程项目。患者使用自然语言描述不适，系统通过受控的多轮预问诊补齐关键信息，识别需要优先处理的风险，匹配科室、医生和可用号源，并在不确定时把任务交给医护人员复核。

> 这是一个求职展示和工程验证项目，不是已完成临床验收的医疗产品。项目使用测试数据和隔离验证环境，不替代医生诊断，也不使用真实患者资料。

## 项目亮点

- **Agent 与业务逻辑解耦**：模型负责理解、追问和提出受控工具调用；风险规则、权限、状态机、号源、预约和病历写入由服务端负责。
- **安全优先的人工接管**：红旗症状、低置信度、信息不足、工具异常和超步数都会进入人工复核，不能由模型直接完成关键业务写入。
- **完整就医协同链路**：患者端、护士复核台、医生工作台和管理后台共享同一条 `care_episode` 状态链路。
- **可验证而非只展示 UI**：包含 MySQL 集成测试、对象级权限测试、限流测试、Docker 全栈验证和浏览器端临床流程验收。

## 核心流程

```text
患者描述
   ↓
预问诊会话与 care_episode
   ↓
Agent 有限步追问
   ├─ 红旗规则优先拦截
   ├─ 查询科室 / 医生 / 排班 / 号源
   └─ 信息不足或异常 → 人工复核
   ↓
服务端再次校验权限、归属、状态和号源余量
   ↓
预约 → 支付状态 → 医生接诊 → 结构化病历
```

## Agent 设计边界

CareNexus 当前是“单一门诊导诊 Agent + 确定性医疗业务工作流”，不是为了展示多 Agent 而拆分多个模型角色。

模型只负责：

1. 理解患者的自然语言表达；
2. 判断是否需要补充关键信息；
3. 在允许范围内调用业务工具；
4. 输出带状态、依据和下一步动作的建议。

服务端负责：

- 红旗症状和安全规则；
- Agent 最大步数和失败状态；
- 患者、医生、护士和管理员的权限边界；
- 患者对象归属校验；
- 医生排班、号源扣减和预约事务；
- 病历提交锁定和人工复核状态；
- Agent 执行记录、工具日志和审计信息。

即使模型输出错误，也不能绕过服务端状态机直接修改号源、预约、账单或病历。

## 功能模块

### 患者端

- 注册、登录、会话恢复和健康档案维护；
- SSE 流式预问诊和上下文记忆；
- 风险提示、科室/医生建议和可用号源查询；
- 预约确认、支付状态、就诊记录和病历查看。

### 医护工作台

- 护士查看待复核分诊任务；
- 医生查看候诊队列和授权范围内的患者资料；
- 医生保存病历草稿、提交接诊记录并完成就诊任务；
- 患者刷新页面后仍能恢复会话和就医进度。

### 管理与审计

- 科室、医生、排班和患者基础数据维护；
- 模型、提示模板、知识资料和工具注册管理；
- Agent 执行时间线、工具调用日志和模型调用统计；
- 人工复核、预约写入和病历提交的操作者与时间记录。

## 技术栈

| 层次 | 技术 |
| --- | --- |
| 后端 | Java 21、Spring Boot 3.5、Spring Security、Spring JDBC |
| Agent | LangChain4j、受控工具调用、SSE 流式响应 |
| 前端 | Vue 3、Vite、Vue Router、Element Plus、GSAP |
| 数据 | MySQL 8（生产配置）、H2（本地测试） |
| 部署 | Docker Compose、Nginx |
| 模型服务 | OpenAI 兼容接口；隔离验证环境使用确定性 Mock provider |

## 验证证据

以下结果来自本地隔离验证，不代表真实医院生产规模、医疗准确率或临床有效性：

| 验证项 | 结果 |
| --- | --- |
| Java 后端测试 | 75 通过，0 失败，MySQL 专项未跳过 |
| MySQL 并发专项 | 6 通过 |
| Docker 生产等价整栈 | MySQL 8、backend、Nginx 3/3 健康 |
| 浏览器临床主链路 | 患者 → 分诊 → 预约 → 医生病历 → 患者查看，1/1 通过 |
| 桌面/平板/移动端角色与 SSE | 15/15 通过 |
| 安全边界 | 未登录 401、越权 403、非法方法 405、限流 429 均已验证 |
| 前端生产构建 | Vite 构建通过 |

详细的验证计划、修复记录和边界说明见：

- [系统质检报告](QUALITY_GATE_REPORT.md)
- [测试计划与报告](TEST_PLAN_AND_REPORT.md)
- [求职项目包装材料](JOB_PORTFOLIO.md)

## 在线演示

- 地址：<http://114.215.186.113/CareNexus/>
- 患者端：`patient` / `123456`
- 医生端：`doctor` / `123456`
- 管理端：`admin` / `123456`

以上是公开演示账号，仅用于体验测试数据。正式部署时必须替换账号、数据库密码、JWT 密钥和模型密钥，并启用 HTTPS。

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

默认入口：<http://127.0.0.1:5192/CareNexus/>。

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

对已启动的 Nginx + backend 验证浏览器链路：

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

完整部署说明见 [`deploy/部署指南.md`](deploy/部署指南.md)。

## 安全边界

- 患者只能读取自己的会话、预约、账单和就诊记录；
- 医生只能处理分配给自己的患者；
- 管理资源和医护资源使用角色权限隔离；
- 患者敏感字段使用独立 AES-256-GCM 密钥加密；
- MySQL profile 拒绝占位 JWT、复用 JWT 的 AES key 和生产 Mock provider；
- 患者聊天内容通过 POST JSON body 传输，不通过 URL 查询参数传递；
- 生产 Nginx 配置包含 CSP、Permissions-Policy、X-Frame-Options 等浏览器安全响应头；
- 出现危急症状时应立即线下就医，系统建议不替代医生诊断。

## 求职展示建议

推荐演示顺序：

1. 患者输入症状并完成预问诊；
2. 展示 Agent 的追问、建议和人工接管边界；
3. 完成预约并切换医生工作台；
4. 保存和提交结构化病历；
5. 回到患者端查看病历；
6. 最后展示测试报告、权限边界和 Docker 验证，而不是只展示页面效果。

面试中的准确表述是：这是一个完成了生产等价验证的求职项目，不是已经通过真实医院、支付、临床和合规验收的生产系统。

## 相关项目

- [MinutesTrace](https://github.com/UniqueDevJing/minutestrace/)：会议资料、音视频转写、证据链纪要、行动项和人工审批协同工作台。

## 许可证

本项目采用仓库中的 [`LICENSE`](LICENSE) 文件所声明的许可证。
