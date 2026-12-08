# CareNexus 赛事作品｜公网发布与工程质检报告（历史归档）

> 注：本报告记录 2026-11-22 早期公网展示阶段的验收快照；当前主干已全面重构升级为 **React 19 + TypeScript 5.7 + Tailwind CSS 4 + Vite 6（`hospital-web-v3`）** 六大角色协同工作台，请以 [README.md](README.md) 与 [QUALITY_GATE_REPORT.md](QUALITY_GATE_REPORT.md) 为最新工程基线。

日期：2026-11-22
仓库分支：contest/carenexus-independent-2026
质检范围：公开作品页、普通前端构建、后端测试、来源登记展示、GitHub Actions 配置和 Qoder Sites 发布流程。

## 1. 结论

本轮目标是把公开入口做成一个能讲清业务、工程边界和证据来源的医疗产品页面。页面不接收患者输入，不读取生产数据，不生成临床结果；它展示的是当前仓库已经实现的四端协作、Agent 止损机制、来源审核契约和真实开发发布过程。

在最终推送前，本地验收必须同时满足：

- 赛事根路径构建通过；
- 普通工作台构建通过；
- hospital-v2 Maven 测试通过；
- Git 差异检查通过；
- 桌面和移动视口无横向溢出；
- 页面标题、导航、来源外链和工作台链接可定位；
- Qoder Sites 发布状态成功；
- GitHub 分支和 Actions 记录可追踪。

## 2. 业务与内容质检

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| 患者端职责 | 通过 | patient/pre 路由、预问诊和个人就诊数据边界 |
| 护士端职责 | 通过 | nurse/triage 路由与 ManualReviewService 状态 |
| 医生端职责 | 通过 | doctor/console 路由、患者归属和病历提交校验 |
| 管理端职责 | 通过 | admin/knowledge、工具、Agent 执行和运营路由 |
| Agent 不是直接写入者 | 通过 | ReActTriageAgent、ToolCenter 和服务端写入校验 |
| 信息不足的去向 | 通过 | PENDING、NEED_MORE_INFO、护士人工接管 |
| 风险边界 | 通过 | 红旗征象在 Agent 循环前由规则拦截 |
| 公开页面边界 | 通过 | contest 路由标记 public，页面不调用业务 API |

## 3. 知识来源质检

当前仓库的来源登记来自 hospital-v2/src/main/resources/db/data.sql：

- 来源登记：7 条；
- 来源摘要：30 条；
- 可参与检索的审核状态：SOURCE_VERIFIED、CLINICIAN_APPROVED；
- 待审核或未核验资料：不能进入决策支持；
- 页面提供官方机构链接或 DOI，不展示受版权保护的全文。

已展示的来源包括 GINA 2026、GOLD 2026、中国高血压防治指南 2024 修订版、2021 AHA/ACC Chest Pain Guideline、ADA Standards of Care 2026、NICE NG143 和国家卫生健康委员会等发布的儿童肺炎支原体肺炎诊疗指南（2025 年版）。

这组来源说明系统具备来源登记和审核边界，不代表已经完成临床指南覆盖率、临床有效性或医疗器械合规认证。

## 4. 工程验收清单

| 项目 | 验收命令或入口 | 最终结果 |
| --- | --- | --- |
| 赛事前端 | npm run build:contest | 通过，1699 modules，5.23 s |
| 普通前端 | npm run build | 通过，1699 modules，5.32 s |
| 后端 | mvn -q test | 通过，进程退出码 0 |
| 差异格式 | git diff --check | 本地检查已通过；提交前再次执行 |
| 本地浏览器 | Playwright，1440/1024/768/390 | 4 个视口横向溢出均为 0，标题正确，控制台错误 0 |
| Qoder 公开站 | qoder sites get_publish_status | 已发布，publication_completed，访问策略 public |
| 公网 HTTP | Qoder 地址 HEAD/GET | HTTP 200，Content-Type 为 text/html |
| GitHub | contest 分支与 Actions | 分支已推送；Actions 结果在本次提交后继续观察 |

本地结果来自本轮真实命令与浏览器输出；Qoder Sites 已完成发布并复查公网入口，GitHub 分支已完成推送。

## 5. 页面质检

### 桌面端

- 视觉层级以“业务问题 → 四端链路 → Agent 边界 → 知识来源 → Qoder 过程 → 验证入口”为主线；
- 统一纸张、墨绿、陶土红和衬线标题体系，避免通用聊天产品样式；
- 数字只表达仓库事实，不表达用户规模、准确率或临床收益；
- 每个核心模块提供对应路由、文件或官方来源入口。

### 移动端

- 导航允许横向滚动，不挤压标题；
- 四端、来源和验证卡片在窄屏降为单列；
- 关键按钮在 390px 视口纵向排列；
- 页面使用 prefers-reduced-motion，降低动态效果对用户的影响。

### 可访问性

- 页面提供跳过导航入口；
- 主区块使用标题层级；
- 外链标记新窗口行为；
- 交互焦点有可见边框；
- 主要内容不依赖图片才能理解。

## 6. Qoder 开发过程审计

本轮采用的实际流程是：

1. 使用 Git 获取最新生产分支状态；
2. 读取前端路由、后端 Agent、人工导诊服务和知识库数据；
3. 用真实职责重组公开页面；
4. 增加赛事构建模式，保留普通工作台的子路径构建；
5. 执行前端构建、后端测试和差异检查；
6. 用 Playwright 检查页面结构、响应式布局、链接和资源；
7. 推送 GitHub 分支并观察 Actions；
8. 普通前端构建完成后最后执行赛事构建，使用根路径 dist 发布到 Qoder Sites，并对公网结果重新验收。

Qoder CLI 只负责准备和发布静态产物；它不能替代后端测试、临床审查或生产环境验收。

## 7. 风险和未覆盖范围

- 公开页面不包含患者姓名、联系方式、病历和任何真实患者输入；
- 真实工作台仍需要独立账号、数据库、JWT 密钥、模型密钥和 HTTPS；
- 尚不能宣称真实支付机构签名回调、生产 MySQL 迁移、TLS 证书、模型服务持续可用或临床效果已经验证；
- 真实医院上线前需要临床人员、医院信息科、安全人员和运维人员联合验收；
- 来源页面可能随发布机构更新，系统需要持续维护来源版本、审查记录和失效链接。

## 8. 最终判定

Qoder Sites 已返回 publication_completed，公开地址可用，且公网浏览器标题、核心业务文案、四端入口、7 条来源和来源登记链接均已出现；GitHub 分支已推送。GitHub Actions 的最终状态以该分支对应运行记录为准，若后续失败，应按 CI 结果修复后再宣称持续集成通过。

## 9. 天池文章状态

- 参赛文章正文已整理在 TIANCHI_SUBMISSION.md，并随 contest/carenexus-independent-2026 分支提交到 GitHub。
- 现有天池原帖为历史版本，当前浏览器会话未登录，页面没有可用的编辑或发布入口；因此本次没有把原帖更新状态写成已完成。
- 登录天池账号后，可将 TIANCHI_SUBMISSION.md 的正文发布到指定赛事页面，再以天池页面实际返回结果为准。
