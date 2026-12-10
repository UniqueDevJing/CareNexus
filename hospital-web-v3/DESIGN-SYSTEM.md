# CareNexus 前端设计体系：Ink & Signal

> 本文档描述 `hospital-web-v3` 的重制版前端。它不是对上一版的增量改造，而是把旧的
> `pages/` / `features/` / `ui/` / `components/` 五套并行结构整体删除后，从零建立的
> 单一前端体系。旧的原子类层（Tailwind）已从构建链与依赖清单中移除。

---

## 1. 这套界面要回答的问题

医院前端经常失败的地方不是「不好看」，而是三件事：

1. **结论没有出处。** 屏幕上写着「建议就诊心血管内科」，但没人知道这句话是怎么来的、
   哪一步工具调用支撑了它、哪一维没有核验过。医生不敢用，出了事也说不清。
2. **同一套界面服务所有人。** 医生需要一次性读完整个病案，护士需要在一屏里扫过几十行
   待办，患者只想知道「下一步干什么」。把三者塞进同一套卡片布局，等于三者都做不好。
3. **状态被装饰掉了。** 用颜色表达层级，结果红旗和普通提示一样醒目；用动画表达加载，
   结果「工具失败」看起来像「正在思考」。

重制版针对性地做了三个决定，下面分别展开。

---

## 2. 设计体系：Ink & Signal

### 2.1 令牌三层结构

唯一允许写颜色字面值的文件是 `src/console/tokens.css`，且由 `scripts/token-guard.mjs`
在构建前强制校验（任何 `.ts` / `.tsx` / `.css` 中出现十六进制、`rgba()`、`hsl()` 或
Tailwind 任意值写法即构建失败）。

| 层 | 前缀 | 作用 | 业务代码可否直接引用 |
| --- | --- | --- | --- |
| raw | `--raw-*` | 原始色值，唯一出现 `#` 的地方 | **禁止** |
| semantic | `--canvas` `--surface` `--ink` `--signal` … | 表达「这个颜色是干什么的」 | **唯一允许** |
| scale | `--fs-*` `--h-*` `--w-*` `--sp-*` | 字号、控件高、栏宽、间距 | 允许 |

当前 `npm run guard` 输出：`TOKEN_GUARD:0  34 个文件零硬编码色值`。

### 2.2 色彩纪律：只表两件事

这是整套体系最硬的一条约束。

- **`signal`（紫）只表示两件事**：某样东西**可以交互**，或某样东西**来自 Agent**。
  它不表示「重要」，不表示「推荐」，不表示「高亮」。
- **临床状态各有专属色，且只用于状态**：`critical`（危急/红旗）、`caution`（需注意）、
  `verified`（已核验）、`info`（中性信息）。
- **其余一切层次靠字重、字号、间距、描边建立，不靠颜色。**

因此页面上的紫色只出现在两类位置：可点击的结构性入口，以及带 `data-provenance="agent"`
标记的 Agent 结论区块。当医生看到紫色描边，他知道「这段是模型说的」；当紫色消失，
他知道「这段是人写的」。

### 2.3 双主题：按角色分默认值

| 角色 | 默认主题 | 理由 |
| --- | --- | --- |
| 医生 / 服务台 / 分流护士 / 运营 / 治理 | `dark` | 整天盯屏，暗色降低整体亮度负荷 |
| 患者 | `light` | 在家、在手机上、在明亮环境看 |

两套主题共用同一组语义令牌，只是覆盖 raw 层。主题状态写在 `html[data-theme]`，
由 `useTheme(role)` 在登录落地时设定，命令条可随时手动切换（患者端也保留切换）。

### 2.4 密度契约

临床软件的信息密度必须被显式规定，否则每个组件各自决定，页面就散了。

| 尺度令牌 | 值 | 用途 |
| --- | --- | --- |
| `--h-ctl-sm / md / lg` | 26 / 30 / 34 px | 小按钮 / 标准控件 / 主操作 |
| `--h-row` | 30 px | 表格与队列行 |
| `--h-bar` | 50 px | 顶部命令条 |
| `--h-dock` | 46 px | 底部动作坞 |
| `--fs-body` | 13.5 px | 正文 |
| `--fs-micro` | 10.5 px | 微标签（仅用于非关键辅助信息，且必须满足 AA 对比度） |
| `--w-spine` | 252 px | 病案脊（左侧病例列表） |
| `--w-outline` | 176 px | 文档大纲（右侧） |

### 2.5 关怀大字

`useCareSize()` 给 `html` 挂 `data-care="on"`，整体字号与行高按比例放大，
用于患者端与低视力场景。它不是浏览器缩放的替代品，而是「只放大文字、不放大间距」的
可控放大。

---

## 3. 信息形态按角色分化

同一套令牌与同一套原语，产出五种形态完全不同的界面。这是「重制」与「改造」的分水岭：
改造只能在同一个页面骨架上换皮，重制才能让每个角色拥有自己该有的信息形态。

### 3.1 医生端 `/doctor` — 病案控制台（文档流）

这是旗舰工作面。信息形态是**一份可滚动的病案文档**，而不是一堆卡片。

- **三栏**：病案脊（252px，病例队列）｜ 病案文档（主面，可滚动）｜ 大纲（176px，随滚动高亮）。
- **六节编号**：`01 主诉` → `02 现病史` → `03 患者事实` → `04 Agent 核验` →
  `05 既往与过敏` → `06 接诊记录`。编号不是装饰，是让医生知道自己读到第几节、
  还有几节没读。
- **度量条**：挂号状态 / 就诊日期 / 时段 / 紧迫度 / 红旗，五格固定在文档顶部，
  滚到任何位置都能看到最关键的五个事实。
- **底部动作坞**：常驻显示患者名 + 置信档 + 证据时间 + 操作按钮。不随滚动消失。
- **快捷键**：`J` / `K` 切换病案，`T` 打开追踪抽屉。

### 3.2 服务台 `/frontdesk` 与分流台 `/triage` — 密集表格 + 抽屉

护士与前台的工作方式是**扫视**，不是**阅读**。因此这里不是文档，是表格。

- 列模板按 `mode` 切换，服务台看核验与签到，分流台看红旗与置信档。
- 红旗行永远排最前：`weight = red_flag ? 0 : PENDING ? 1 : 2`。
- 点击行打开右侧抽屉看详情，不切换页面、不丢失表格滚动位置。
- **只有分流台请求证据**：`runId = mode === 'triage' ? row.agent_run_id : undefined`。
  服务台没有证据接口权限，因此**不发起请求、不渲染证据区**——而不是发出去等 403 再猜。

### 3.3 患者端 `/care` — 单列叙事

患者在手机上只关心三件事：我现在在哪一步、下一步该做什么、为什么这么建议。

- **一句话结论文案**（`HEADLINE` 字典）在一屏顶部。
- **五阶段进度条**：描述症状 → 初步分流 → 预约成功 → 到院就诊 → 完成就诊。
- **「有一件事等你处理」**用 `caution` 色卡片单独提出（`next_tasks`），不混在时间线里。
- **时间线**全部走中文文案字典（`EVENT_LABEL` / `actorLabel`），不出现后端枚举原文。
- **「为什么这么建议」**用 `scope="PATIENT"` 渲染，隐藏医生才需要的细节。

### 3.4 运营端 `/ops` — 运行流 + 瀑布流追踪

信息形态是**一次运行的生命周期**。四节：`01 运行概要` → `02 Agent 证据` →
`03 步骤 Trace`（时间占比瀑布 + 逐轮卡片，含 thought / 输入 / 输出）→ `04 工具调用日志`。

### 3.5 治理端 `/clinical` — 复核台

一个工作面、三种视图：`rules`（红旗规则与症状映射）、`evidence`（知识来源审核，
含实时检索验证）、`quality`（运行质量指标 + 人工复核队列）。

三个视图在页面内用顶部分段切换（`/clinical/rules` → `/clinical/evidence` →
`/clinical/quality`），导航项指向 `/clinical` 前缀，三个子路由都保持高亮。
切换只换路由与大纲，不换骨架。

---

## 4. 「证据即界面」

这是重制版最核心的产品判断：**结论不是一个侧栏，而是文档里的一段话，自带证据。**

旧版把 Agent 证据做成右侧独立面板，医生的视线要在病历和面板之间来回跳，
结论与出处被物理隔开。重制版的做法是：结论就地嵌在它所属的段落里，
需要时才展开。

### 4.1 两层渐进披露

| 层 | 显示内容 | 何时出现 |
| --- | --- | --- |
| **L1** | 一句话结论 + 置信档（四点式 `ConfidenceDots`） | 默认 |
| **L2** | 血缘链 + 步骤表 + 四维置信矩阵 + 知识来源引用 | 点开「查看依据」后 |

L1 保证医生不用展开任何东西就能做出判断；L2 保证一旦需要追问，出处是可审计的。

### 4.2 数据血缘三段式 `.cx-lineage`

任何结论都可以被读成一条链：

```
输入  ──▶  解读  ──▶  支撑
（患者说了什么） （Agent 做了什么） （什么核验了它）
```

每一段都是可点的。这不是装饰性时间线，而是把 `agent_run` → `agent_step` →
`citation` 的真实链条投影到界面上。

### 4.3 四维置信矩阵

`ConfidenceMatrix` 逐条显示四个维度各自「已核验 / 未核验」：红旗、工具、知识、号源。
**四维缺一，整体置信度即为空**——这条规则在 `selfcheck.ts` 里有断言，
在界面上表现为缺失维度显示「未核验」，而不是补一个默认值。

### 4.4 声明级渲染

`RunClaims` 把一次 run 的每个步骤渲染成一条独立声明，而不是把整次运行包成一个黑盒
结论。空步骤不渲染空壳，而是显示 `NO_EVIDENCE` 横幅——「这次运行没有产生可展示的证据」
本身是重要信息。

---

## 5. 数据真实性纪律（红线）

这一节是代码评审的硬性标准，违反任何一条都视为 bug，不是「样式问题」。

1. **缺失值不伪装。** `canRegister` 为 `undefined` 时，界面显示「未提供」，
   绝不默认 `false`。`text(0)` 得到字符串 `"0"` 在 JS 里是真值，因此所有 0/1 语义
   字段必须走 `isOn()`（`bool(v) === true`）判断，不得用 `text()` 判真假。
2. **陈旧只认服务端。** `failure.ts` 曾用「`updatedAt` 距今超过 30 秒」推断 STALE，
   结果是医生打开任何历史病案都会看到「证据已过期」——把「时间长」误当成「信息变了」，
   属于伪造失败态。现在 `kind: 'STALE'` 只在服务端明确返回时出现。
3. **不在 JSX 里构造领域对象。** 所有视图对象只能由 `domain/evidence/adapter.ts`
   与 `app/evidence/normalize.ts` 产出。
4. **不出现后端枚举原文。** 所有枚举走 `labels.ts` 字典；未登记枚举兜底为
   「其他信息 / 进度更新 / 医院系统」，绝不把 internal code 摆上屏。
5. **不按角色猜权限。** 无证据入口的角色（服务台）不发起请求，而不是发出去靠 403 反推。

静态断言落在 `tests/console.spec.ts`：源码中不得出现 `canRegister: false`、
`slot: true`、`usedatedAt: createTime` 这类伪造写法。

### 5.1 实机验证抓到的真实案例

静态断言抓不到全部问题。以下每一条都是**在真浏览器里登录真后端看到的**，
不是「设计上可能出错」的猜测：

| 现象 | 根因 | 修复 |
| --- | --- | --- |
| 患者「未命中红旗」的病案，列表与页头都显示「红旗命中」；护士台的「红旗 N」把全部行都算作红旗 | `text(0)` 返回字符串 `"0"`，在 JS 里是真值 | 引入 `isOn()` 作为布尔语义唯一入口，替换 `doctor` / `queue` / `ops` / `governance` 中所有 `text(...)` 判真假 |
| 打开任何历史病案都显示「证据已过期 · 上次运行于 …」 | 用「`updatedAt` 距今超过 30 秒」推断 STALE，把「时间长」误当成「信息变了」 | 删除该启发式，陈旧只认服务端 `failureKind` |
| 运营台首次进入，概要说「运行状态未知 / 步骤数 — / 总耗时 —」，下面的证据与追踪却正常显示 | 概要读 `selected`（首次为 `null`），界面实际展示的是 `rows[0]` | 改为读 `active = selected ?? rows[0]`，与界面展示的必然是同一行 |
| 分流队列的「紧迫度」列永远显示 `—` | 该接口根本没有 `urgency_level` 字段 | 换成接口真实存在的 `due_time`（复核时限），并在详情里补 `red_flag_advice` / 既往史 / 过敏史 |
| 分流台详情显示「就诊时段 未排期」「到院 未签到」 | 详情行对两种模式共用一套字段，而分流建议还没走到挂号 | 按模式分别构造行，值为空即整行不渲染 |
| 治理台的知识来源、质量回看两个视图只能靠手输 URL 到达 | 导航只登记了 `/clinical/rules`，另两条路由没有入口 | 页面内加视图切换（`role` 为导航、`aria-current` 标记当前项），导航项指向 `/clinical` 前缀 |
| 运行记录写着「1 步」，Trace 却显示「没有步骤记录」，结论条又写「0 步」 | `agent_run.steps` 与 `agent_step` 明细是两张表，可能不一致 | Trace 空态直接引用运行记录的步数并说明「明细缺失，不可作为核验依据」；结论条改称「N 条声明」 |
| 亮色主题下微字号 4.33:1（`--ink-faint` 落在 `#eeede8` 上） | 只按最浅底色验算，且此前只在暗色下跑 axe | 按实际底色降到 `#626a69`（4.73:1），并把亮色主题纳入 axe 巡检 |
| 窄屏度量条横向滚动，键盘无法到达（`scrollable-region-focusable`） | ≤640px 用 `overflow-x: auto` 处理放不下的度量条 | 改成两列网格，彻底消除滚动区 |

---

## 6. 布局断点

| 断点 | 布局 | 变化 |
| --- | --- | --- |
| `≥1281px` | 三栏 | 病案脊 252 + 主面 + 大纲 176 |
| `≤1280px` | 双栏 | 收掉大纲 |
| `≤960px` | 单栏 | 病案脊变抽屉，主面独占 |
| `≤640px` | 单栏 | 动作坞压缩，度量条可横滑 |

冒烟脚本在每个工作面都断言 `overflowX === 0`，因此横向溢出属于构建期可发现的问题，
不是上线后才被用户发现的问题。

---

## 7. 无障碍（WCAG 2.1 AA）

8 个工作面 + 登录页 axe 扫描**零违规**。关键手段：

- 小字号文本对比度全部按**实际底色**复算（不是按最浅的底色）：亮色 `--ink-faint` 落在
  `--surface-inset #eeede8` 上，原来的 `#68706f` 实测 4.33:1 不达标，已下调为 `#626a69`
  （4.73:1）；暗色 `--raw-ink-600` = `#96a09e`（surface 6.95:1），`--raw-ink-500` = `#7d8785`
  （4.75:1）；亮色 `--ink-tertiary` = `#5c6466`（6.05:1）。
  **教训**：亮色主题必须单独扫。只在暗色下跑 axe，会漏掉整类亮色对比度问题。
- 正文链接必须有下划线（`text-decoration: underline` + 调淡的 `text-decoration-color`），
  结构性链接（大纲项、命令面板项、顶部 tab、病案卡）显式 `text-decoration: none`，
  避免被误判为「正文内链接只靠颜色区分」。
- `<main>` 可聚焦（`tabIndex={0}`）并带 `:focus-visible` 内嵌描边，满足可滚动区域可达。
- 窄屏度量条改成两列网格而不是横向滚动：横向滚动区在键盘上不可达
  （axe `scrollable-region-focusable`），而且手机上一个没有任何视觉提示的横滑表格本来也不好用。
- `Field` 用 `useId + cloneElement` 真正关联 `label` 与控件，并注入 `aria-describedby`。
- 病案脊 `role="complementary"` 带可读名称。

---

## 8. 目录结构与模块职责

```
src/
├── console/                     # 重制版唯一界面层（与旧 components/ 无继承关系）
│   ├── tokens.css               #   唯一允许字面色值的文件（三层令牌 + 双主题 + 打印）
│   ├── console.css              #   14 个分区：Reset / 排版 / 骨架 / 原语 / 脊 / 文档 /
│   │                            #   队列 / 患者 / 浮层 / 登录 / Agent 状态 / 响应式 / a11y / 打印
│   ├── primitives.tsx           #   Pill Key Button IconButton Micro Meta Field TextInput
│   │                            #   TextArea Select Empty Loading ErrorState Section Metric
│   │                            #   ConfidenceDots Ribbon AgentLine AgentBadge Disclosure Spinner
│   ├── evidence.tsx             #   ClaimBlock LineageChain ConfidenceMatrix StepRows
│   │                            #   CitationCard RunClaims ConclusionClaim FailureNotice
│   ├── shell.tsx                #   AppShell Spine SpineToggle Outline Dock Sheet Workspace
│   ├── theme.ts                 #   useTheme useCareSize useHotkeys useOutlineSpy useNow
│   ├── format.ts                #   text num bool isOn toDate clockTime calendarDate relTime …
│   ├── labels.ts                #   FACT_LABEL URGENCY_LABEL EVENT_LABEL RUN_STATUS_LABEL actorLabel
│   ├── doctor.tsx               #   病案控制台（六节文档 + 度量条 + 动作坞 + 追踪抽屉）
│   ├── queue.tsx                #   服务台 / 分流台（密集表格 + 抽屉）
│   ├── patient.tsx              #   我的就医（单列叙事 + 阶段条 + 时间线）
│   ├── ops.tsx                  #   Agent 运行流（概要 → 证据 → Trace → 工具日志）
│   ├── governance.tsx           #   治理复核台（规则 / 知识来源 / 质量）
│   └── auth.tsx                 #   登录注册（左侧为产品内真实片段的静态复刻）
├── app/evidence/                # 证据契约：types / normalize / failure / selfcheck /
│                                #   roleScope / store / mockEvidence / authenticity
├── domain/evidence/             # adapter / contract / useAgentEvidence
├── lib/                         # api / types / cn
├── App.tsx                      # 只做三件事：会话引导、角色路由、旧路径重定向
├── app/workspaces.ts            # 每角色唯一工作面（取代旧的每角色 1–4 个 nav 项）
└── main.tsx                     # 只引入 tokens.css + console.css
```

旧的 `pages/`（9 文件）、`features/`（16 文件）、`ui/`、`tokens/`、`components/evidence/`、
`components/clinical/`、`components/ui/`、`Primitives.tsx`、`AppFrame.tsx`、
`styles.css`、`styles-v3.css`、`domain/evidence/flags.ts` 已全部删除。

界面层之外：

```
scripts/
├── token-guard.mjs        # 色彩单一来源门禁（构建前强制，抓到任何一个 #hex 即失败）
├── smoke-console.mjs      # 6 角色 × 明暗双主题巡检 + 横向溢出 + 关键文案在场断言 + 截图
└── seed-demo-data.mjs     # 全程走真实 API 造演示数据（不直插数据库）

tests/
├── console.spec.ts        # 登录落点、伪造数据静态断言、窄屏无横向滚动
└── a11y.spec.ts           # 8 工作面 × 明暗双主题 axe 扫描（16 用例 × 2 视口）
```

---

## 9. 本地运行与造数

```bash
# 后端（演示关闭限流，否则多角色连续登录会触发 429）
cd hospital-v2
mvn spring-boot:run -Dspring-boot.run.arguments="--server.port=18093 --hospital.security.rate-limit.enabled=false"

# 前端
cd hospital-web-v3
npm ci
npm run dev -- --host 127.0.0.1 --port 5194
```

造演示数据（全程走真实 API，不直插数据库）：

```bash
node scripts/seed-demo-data.mjs
```

产出两条病案：普通病例（张小明，呼吸内科）+ 红旗病例（huimin，急诊科，`red_flag = 1`，
`EMERGENCY`）。注意：演示数据不签到，挂号停在「待接诊」——这正是医生端需要看到的形状；
且支付只能用 `BALANCE`，需先 `POST /patient/payment/recharge {amount:500}`。

---

## 10. 验证结果

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| 令牌唯一来源 | `npm run guard` | `TOKEN_GUARD:0`，34 文件零硬编码色值 |
| 证据自检 + 契约 | `npm run test:domain` | 自检 13/13、契约 7/7 |
| 类型与生产构建 | `npm run build` | `tsc -b` 0 错误，1729 模块，2.4s |
| 多角色双主题冒烟 | `npm run smoke` | `SMOKE_OK`，6 角色 + 390px，`overflowX=0` 全通过，零 `pageerror` |
| E2E + 无障碍 | `npm run test:e2e` | 39 passed / 1 skipped（移动端专用用例覆盖） |
| axe WCAG 2.1 AA | 登录页 + 8 工作面 × 明暗双主题 | `TOTAL_VIOLATIONS=0`（共 17 次扫描） |

主题实测值：临床与运营 `rgb(8, 10, 11)`，患者 `rgb(244, 243, 239)`，可互相切换。

---

## 11. 已知边界

- **未推送远端**：重制提交在本地 `main`（`feat(web): 从零重制前端为 Ink & Signal 设计体系`），
  尚未 `push`。
- **打印样式**：`tokens.css` 末尾有 `@media print` 白底黑字色板，保证「唯一色值来源」
  在打印场景也成立；但打印分页规则只覆盖医生病案文档，其他工作面未细化。
- **未做虚拟滚动**：队列与病案脊按当前数据量（数十条）直接渲染。若单科室待办超过约
  500 行，需要引入虚拟列表。
- **国际化**：文案全部中文，`labels.ts` 是唯一的枚举翻译层；接入多语言应从这里扩展。
- **Agent 流式状态**：命令条的 Agent 状态灯为轮询驱动，未接入 SSE 增量事件。
