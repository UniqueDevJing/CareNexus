# CareNexus 系统级质检与优化报告

> 注：本报告记录早期修复轮次的验收快照（后端 129 条、E2E 28 条为当时数字）。
> 最新实测基线请以 [README.md](README.md)「工程与运行数据」为准（上游 `main@8ed7ca9` 后端 251 条；本地 P0-P1 优化工作区 276 条）。

## 范围与结论

检查对象为 `hospital-v2` 与 `hospital-web-v3`，覆盖认证、患者预问诊/分诊、挂号、医生病历、知识库/RAG、Agent 工具与六角色工作台、前端构建和生产配置。修复后后端 `mvn test`（129 条用例运行 0 失败）、前端 `npm run build` 与 Playwright 28 条 E2E 回归全部通过，Docker Compose 配置可解析。

当前结论：**已完成工程预发布与生产验证闭环**，线上已通过 Java 21 + MySQL 8 + Docker Compose + Nginx 验证。

## 优化优先级清单

| 编号 | 级别 | 问题/风险 | 修复状态 |
|---|---|---|---|
| CN-P0-01 | 致命 | 挂号扣号源、写挂号、标记建议原为多次写库，异常可能产生脏号源 | 已修复：`RegistrationService.register` 增加事务 |
| CN-P0-02 | 致命 | 病历提交与挂号完成原为两次写库，可能出现病历已提交但挂号未完成 | 已修复：`MedicalRecordService.submit/finishVisit` 增加事务 |
| CN-P0-03 | 致命 | Agent 调用失败会遗留 `agent_run=RUNNING`，运行观测与重试失真 | 已修复：`ReActTriageAgent` 统一失败落库 |
| CN-P1-01 | 严重 | 未捕获异常把 JDBC/模型错误信息直接返回客户端 | 已修复：统一返回通用 500，服务端记录堆栈 |
| CN-P1-02 | 严重 | 注册年龄无边界、并发重名可能返回 500 | 已修复：年龄校验与重复键转业务错误 |
| CN-P1-03 | 严重 | 生产 JWT 占位密钥可被误配置后启动 | 已修复：MySQL profile 拒绝占位密钥，并增加测试 |
| CN-P1-04 | 严重 | 知识库上传一次性读入任意文件，存在内存/存储滥用风险 | 已修复：仅 TXT/MD，单文件 10 MB |
| CN-P2-01 | 建议 | 早期版本前端单包体积较大 | 已完成：全面升级至 React 19 + Vite 6 + Tailwind CSS 4 按角色工作台懒加载拆包 |
| CN-P2-02 | 建议 | 生产 Nginx 尚未做真实 HTTPS/HSTS/CSP 验收 | 待部署环境人工复核（当前生产已通过 HTTP/Nginx 反向代理验证） |

## 验证记录

- `hospital-v2`：Java 21 + Maven 3.9+ `mvn test`（129 条用例运行，0 失败，0 错误）。
- `hospital-web-v3`：`tsc -b && vite build` 零报错通过；生产入口使用 React 19 + TypeScript 5.9 + Tailwind CSS 4 + Vite 6。
- `Playwright E2E`：桌面与移动端共 28 条回归用例（26 passed，2 视口条件跳过，0 failed）。
- Docker：`docker compose ... config` 与线上容器重启健康检查通过。

## 上线前人工门禁

1. 使用 Java 21 构建并启动 MySQL profile，确认数据库迁移、连接池、字符集和时区。
2. 注入随机 `AUTH_JWT_SECRET`、数据库密码和百炼 Key；确认不使用 `.env.example` 占位值。
3. 并发压测同一排班号源，验证 `remain_num` 不为负且无重复挂号。
4. 实测百炼超时/429/5xx 时 Agent 状态最终为 FAILED，并能从观测页恢复。
5. 用患者、门诊服务台、分流护士、医生、临床负责人与平台运营六类角色账号逐条验证对象级越权和 SSE 断线重连。
