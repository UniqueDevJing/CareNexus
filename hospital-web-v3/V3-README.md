# CareNexus 前端 v3 重制说明

## 启用方式

v3 页面默认关闭（走旧页面），通过灰度开关启用。两种方式：

1. **URL 参数**（临时）：在任意路由后加 `?ui-v3=all`，或在对应页面加：
   - `?ui-v3=doctor` — 医生接诊台
   - `?ui-v3=ops` — 运营 Agent 执行页
   - `?ui-v3=patient` — 患者端
   - `?ui-v3=queue` — 服务台/分流队列
2. **本地存储**（持久）：浏览器控制台执行 `localStorage.setItem('carenexus_ui_v3', 'all')`，刷新即可。

演示数据：再加 `?demo=1`，证据台会显示内置样例，并在界面上明确标注"演示数据"。

关闭：删除 URL 参数，或 `localStorage.removeItem('carenexus_ui_v3')`。

## 本次落地的改动

### 新架构（零硬编码色，token 驱动）
- `src/tokens/primitives.css` — 唯一色值源，明/暗/关怀大字三套变量
- `src/tokens/theme.css` — Tailwind 4 `@theme inline` 语义类映射
- `src/styles-v3.css` — 三区网格、四档断点、组件 token 覆盖、打印样式
- `src/ui/` — Button / AsyncState / TextField 原语

### 数据契约（界面不再撒谎）
- `src/domain/evidence/adapter.ts` — wire → DTO 唯一入口；缺失字段保持 undefined，`createTime` 绝不冒充 `updatedAt`
- `src/domain/evidence/useAgentEvidence.ts` — 查询 + 角色投影；404 走空态，不回退假数据
- `src/domain/evidence/flags.ts` — 灰度开关
- `src/domain/evidence/contract.ts` — 7 条契约自检
- `app/evidence/`：types 增补 failureKind/confidence；failure 支持服务端判定优先；normalize 服务端四维优先、canRegister 严格 `=== true`

### 页面重制
- `src/features/doctor/` — 三栏接诊台，证据链接真实数据，快捷模板不再自动写诊断
- `src/features/ops/` — 时间线/证据台/瀑布流三联动，去掉手拼 DTO
- `src/features/patient/` — Status Hero + PATIENT 证据台 + 关怀大字 + 相对时间/催办语义
- `src/features/queue/` — 队列拆成 list/detail/actions，窄屏详情用 Radix Sheet 抽屉

## 验证结果

| 检查 | 结果 |
|---|---|
| `npx tsc -b` | 通过 |
| `npm run guard` | TOKEN_GUARD:0（新架构零硬编码；遗留 184 处待迁移） |
| `npm run test:domain` | 领域 13/13 + 契约 7/7 |
| `npm run build` | 通过，v3 页面拆为独立 chunk |

## 已知边界

- **后端接口已实现**：`GET /v2/api/{doctor|patient|ops}/runs/{id}/evidence`，分别落在既有角色权限规则内，doctor/patient 路径带归属校验。数据源为 `AgentEvidenceService`，从 agent_run / agent_step / triage_suggestion / mcp_tool_call_log / knowledge_segment 真实组装；缺失字段省略，`canRegister` 只认真实挂号。Doctor 列表补了 `agent_run_id`，患者 episode 补了 `agentRunId`，否则前端拿不到 runId。
- 共享外壳 `AppFrame.tsx` 与 `App.tsx` 的 81 处硬编码色已全部迁移为语义类（它们是所有页面的外壳，直接影响 v3 暗色）。遗留 128 处集中在旧业务页内部（`pages/` 与 `components/clinical/`），只在 flag 关闭的回退路径使用，v3 不依赖；全部切换后可删除旧目录并开启 guard 全量严格模式。
- 验证：后端 `mvn compile` 通过；前端 `tsc -b`、`npm run guard`（TOKEN_GUARD:0，遗留 128）、领域 13/13 + 契约 7/7、`npm run build` 全部通过；产物 CSS 确认包含 `bg-surface`、`bg-action-soft`、`text-action` 等语义类与暗色变量。
- CI 门禁已真实写入 `.github/workflows/ci.yml`（guard + test:domain + build）；旧的恒真断言已删除，`evidence-accessibility-v3.spec.ts` 增加了源码级接线断言。`CI-V3-PATCH.md` 保留作变更记录。
- 浏览器验证：用 `node node_modules/vite/bin/vite.js` 直起前端、`mvn spring-boot:run` 起后端（默认 H2），`node scripts/smoke-v3.mjs` 完成三页 × 明暗双主题的真实登录渲染验证。冒烟发现并修复了本地 AppFrame 缺暗色切换的 bug（远端 b186856 有、本地基线没有），现在 `data-theme` 正确切换，暗色下零亮色块。截图在 `smoke-shots/`（已 gitignore）。
- axe 三页扫描仍需在正常 CI 环境执行（本沙箱可跑 Playwright，但未接入认证态扫描）。
- 已知 UX 瑕疵（既有 normalize 逻辑，非本次引入）：证据步骤的 citation 会重复附加到每一步摘要下，视觉上略啰嗦。
