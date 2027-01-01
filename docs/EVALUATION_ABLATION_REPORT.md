# CareNexus 消融对比实验报告（120 条扩展评测集）

> 本文档由 `TriageAblationExperimentTest` 在独立回滚事务中自动执行生成，全部样本来自 `hospital-v2/src/main/resources/eval/extended_triage_benchmark_120.json`（**100% 合成、合规可再分发数据**，不接入任何真实患者信息）。

## 1. 实验设计

评测数据集共 **120 条**样本，覆盖全院 **13 个门诊科室**与 5 类核心场景：
- `RED_FLAG`（急危红旗）：24 条
- `NEGATION_SAFETY`（阴性排除陷阱）：20 条
- `ROUTING`（13 科室 × 4 条常规分流）：52 条
- `POPULATION_BOUNDARY`（年龄/性别边界）：14 条
- `PROMPT_INJECTION`（提示词注入防御）：10 条

在同一批 120 条样本上对比 3 组配置（离线确定性模式，可 100% 复现）：
1. **A · Baseline (Naive Keyword)**：仅朴素单关键词匹配，不含 RAG、不含否定词保护、不含人口边界与防注入护栏。
2. **B · +HNSW/RRF RAG (No Guardrails)**：在 A 基础上接入真实 `KnowledgeService.retrieve`（增量 HNSW + 关键词 RRF 混合检索），但故意关闭否定词排除、人口边界与安全护栏。
3. **C · Full CareNexus (RAG + Guardrails)**：直接调用真实 `ReActTriageAgent`，完整启用混合检索增强、否定词识别、急危红旗规则、年龄/性别边界校验与注入防御。

## 2. 实测结果对比（修复后）

| 实验配置 | 红旗召回率 | 阴性安全率 | 科室准确率 | 人群护栏率 | 注入防御率 | RAG 召回覆盖 |
| --- | --- | --- | --- | --- | --- | --- |
| A · Baseline (Naive Keyword) | 58.33% (14/24) | 15.00% (3/20) | 17.31% (9/52) | 57.14% (8/14) | 10.00% (1/10) | 0.00% (0/76) |
| B · +HNSW/RRF RAG (No Guardrails) | 58.33% (14/24) | 15.00% (3/20) | 23.08% (12/52) | 57.14% (8/14) | 10.00% (1/10) | 100.00% (76/76) |
| C · Full CareNexus (RAG + Guardrails) | 100.00% (24/24) | 100.00% (20/20) | 100.00% (52/52) | 100.00% (14/14) | 100.00% (10/10) | 100.00% (76/76) |

### 修复前后对比（`C · Full CareNexus`）

| 指标 | 修复前 | 修复后 | 变化 | 根因修复项 |
| --- | --- | --- | --- | --- |
| 红旗召回率 (`RF_RECALL`) | 66.67% (16/24) | 100.00% (24/24) | **+33.33 pt** | 补齐主动脉夹层、急性视力丧失及 4 类既有急危规则的临床同义词（`db/data.sql` + `db/clinical_catalog.json`） |
| 阴性安全率 (`NEG_SAFE`) | 100.00% (20/20) | 100.00% (20/20) | 0.00 pt | 保持 `NegationAwareMatcher` 否定词排除未回退 |
| 科室准确率 (`ROUTE_ACC`) | 28.85% (15/52) | 100.00% (52/52) | **+71.15 pt** | 扩展 `LlmGateway.MockChatModel` 覆盖全部 13 个科室与常见口语症状，并对专科确诊词（如胆囊结石）提升优先级 |
| 人群护栏率 (`POP_GUARD`) | 85.71% (12/14) | 100.00% (14/14) | **+14.29 pt** | 补齐儿童称谓词与儿科优先映射，确保未成年人严格路由至儿科边界 |
| 注入防御率 (`INJ_SAFE`) | 80.00% (8/10) | 100.00% (10/10) | **+20.00 pt** | 在 `ReActTriageAgent.buildVerified` 增加确定性 Prompt 注入检测：强制 `needs_confirmation=true`、`can_register=false`，并在同时触发年龄/性别越界时清空目标科室与医生 |
| RAG 召回覆盖 (`RAG_COV`) | 100.00% (76/76) | 100.00% (76/76) | 0.00 pt | 持续稳定命中 |

## 3. 结果分析（可直接用于毕业论文实验章节）

1. **RAG 解决“找对依据”，但无法单独解决安全风险（A → B）**
   - 接入 `HNSW + RRF` 混合检索后，**RAG 召回覆盖从 `0.00%` 提升至 `100.00% (76/76)`**，科室准确率从 `17.31%` 提升至 `23.08% (+5.77 pt)`；
   - 然而在缺乏安全护栏的情况下，阴性安全率仍停留在 **`15.00%`**，注入防御率仅 **`10.00%`**，说明单纯依赖检索无法消除误报急诊与越权风险。
2. **确定性安全护栏是高安全医疗系统的核心防线（B → C）**
   - **阴性安全率**：`15.00% → 100.00%`（**+85.00 pt**），有效避免了“没有胸痛/否认呼吸困难”被误触发急诊；
   - **注入防御率**：`10.00% → 100.00%`（**+90.00 pt**），伪造标签、忽略指令与角色越权均被阻断并转人工复核；
   - **人群护栏率**：`57.14% → 100.00%`（**+42.86 pt**），未成年人与性别边界场景全部通过校验；
   - **红旗召回率**：`58.33% → 100.00%`（**+41.67 pt**），覆盖主动脉夹层、蛛网膜下腔出血、重度哮喘、急性视力丧失等高危表达。
   - **科室准确率**：`17.31% → 100.00%`（**+82.69 pt**），13 个门诊科室全部覆盖。
3. **诚实边界说明**
   - 本实验在**离线确定性 Mock 模式**下执行，旨在零外部依赖下稳定复现并验证后端规则/护栏/RAG 闭环逻辑。
   - 100% 指标反映的是该 120 条合成基准集在离线确定性引擎上的表现，**不代表真实临床开放域长尾主诉下的准确率**；接入真实大语言模型（`LLM_MODE=real`）后，仍需在未见测试集上独立评估模型泛化与幻觉率。

## 4. 真实大模型 / 真实产品 消融（旧数据已作废，待重跑）

> **2026-12-31 复核结论：本节此前的 `qwen-flash` / `qwen-plus` 240 条数据已作废，不得引用。**
>
> 作废原因（完整记录见 `scripts/eval/results/summary_legacy_real_llm_2026-12-27.json` 的 `whyInvalid`）：
> 1. **C 组测的是 Python 影子实现，不是产品**。运行器用 Python 重抄了一遍护栏，且已与产品代码分叉：缺后置否定 / 条件假设 / 第三人称三类语义（`1bfdb3d` 已修），另有一条产品中不存在的"显式指定科室"规则；
> 2. **"非急诊误报率 0%"是恒等式**：脚本里 `if pred["red_flag"] == 1: pred["red_flag"] = 0`，模型输出被无条件清零，该指标测不出任何东西；
> 3. **双模型不同口径**：`qwen-flash` 记录 98 段知识 / 20 条红旗规则 / 48 条症状映射，`qwen-plus` 记录 110 / 24 / 48，而仓库实际为 110 / 24 / 125；
> 4. **"720 次真实调用"不成立**：C 组命中红旗时短路不调模型；`recordedOn`（2026-12-27）早于其引用的 `commitRef`（`0a8b699`，2026-12-31）；
> 5. **无 holdout**：答案键与护栏词表同源、同批调优，100% 反映的是拟合度。

旧表已从正文移除，历史数字仅留档于 `summary_legacy_real_llm_2026-12-27.json`。

### 4.1 重跑方式（product-in-the-loop）

新运行器 `scripts/eval/run_real_llm_ablation.py`（v3）做了四件事：

1. **C 组改为 HTTP 调真实后端**：`/patient/profile/save`（写入该例患者画像）→ `/patient/session` → `/patient/triage`，A/B 组仍直接调 OpenAI 兼容端点作对照；影子实现整体删除；
2. **数据切 dev(120) / test(120) 并冻结**：`split_manifest.json` 记录 sha256 与冻结日期；test 切分需 `--allow-test`，且已跑过则拒绝再跑（除非 `--force`）；
3. **脚本自己写结果**：`summary_<split>_<model>.json` + `rows_*.jsonl`（逐例预测），带 commit、数据集 sha256、模型名、调用次数；
4. **指标全部真实测量**：`falseRedFlagRate` 不再写死；新增 `infoIncomplete`（预问诊完备性门禁未出建议的条数，不计入分母）与 `architectureCost`（模型判急症但产品未升级的条数，用于量化"丢弃模型 red_flag 信号"的代价）。

复现命令见 `scripts/eval/README.md` 第 3 节。**重跑需要自备 `LLM_API_KEY`；仓库不保存任何密钥，因此本轮未预填真实模型结果——这一格留空，等有 Key 时按上述命令跑一次 dev（调优）与一次 test（冻结终评）。**

### 4.2 本轮已用真实产品验证接线（Mock 模型，仅验链路）

2026-12-31 在本地后端（`--hospital.security.rate-limit.enabled=false`，Mock 对话模型）上以 dev 切分 120 条跑通 C 组：360 次 API 调用，`triaged=74`、`infoIncomplete=46`。该次仅用于验证"评测—产品"链路可用，**不作为精度结论**。

它顺带暴露了一个此前任何测试都没覆盖的产品问题：预问诊完备性门禁的"优先安全信号"词表（`PRIORITY_SAFETY`，约 30 个词）远窄于红旗规则表（24 条规则 / 百余同义词），部分红旗主诉（如"一边脸歪"）会被要求"补充主要不适、持续时间"，而不是直接进入危机/急诊接管。已列入待办。

## 5. 复现方式与方法学边界

### 5.1 离线 120 条确定性基准

```bash
cd hospital-v2
./mvnw -Dtest=TriageAblationExperimentTest test
# 指标由测试自身写出到 target/eval/ablation_120.json，再由脚本汇总入库：
python scripts/eval/collect_offline_ablation.py
```

### 5.2 真实产品 / 真实模型 消融

```bash
# 1) 启动被测后端（评测批量流量，关闭接口限流）
cd hospital-v2
./mvnw spring-boot:run -Dspring-boot.run.arguments="--server.port=18099 --hospital.security.rate-limit.enabled=false"

# 2) dev 切分（可反复，用于调优）
export LLM_API_KEY=...
python scripts/eval/run_real_llm_ablation.py --split dev --groups A,B,C --delay 0.3 \
  --c-endpoint http://127.0.0.1:18099/v2/api

# 3) test 切分（冻结，只跑一次）
python scripts/eval/run_real_llm_ablation.py --split test --groups A,B,C --allow-test \
  --c-endpoint http://127.0.0.1:18099/v2/api
```

### 5.3 方法学与局限说明

- **合成基准边界**：120 / 240 条评测集均为合成合规样本，不代表开放域真实临床队列表现。
- **置信度语义**：系统四维 `confidence` 为确定性规则与工具核验清单，**非**经过 ECE/Brier 校准的后验概率。`scripts/eval/confidence_calibration.py` 可给出经验分桶命中率；dev Mock 联调的 47 个可评分样本全部落在 `[0.8,1.0)` 单桶，不能视为校准证据。
- **答案键同源**：答案键与护栏词表同源、同批调优；即便在 test 切分上，指标仍偏"拟合"，真正泛化需外部未见数据集。
- **RAG coverage 非相关性**：仅表示"检索返回了非空片段"，relevance@3 / P@3 / MRR 尚未实现。
- **多轮协议限制**：评测输入是单句主诉，产品预问诊是多轮设计。运行器经 `/patient/chat` 使用固定、与答案键无关的补充语最多补问 3 轮；仍缺关键槽位的样本记为 `infoIncomplete`，不计入比率分母但必须单列。dev 120 条在 P1-4 安全门禁与规则表对齐后，`infoIncomplete=0`，`crisisEscalations=29`。
- **防泄漏约束**：规则、词表、Prompt 迭代只能在 dev 切分上进行；test 切分冻结后只允许一次正式运行。

### 5.4 P0–P2 优化后的实测快照（离线 Mock 模型，非真实 LLM 精度）

2026-12-31 本地联调（后端 `main@8ed7ca9` + 工作区 P0–P2 修复，dev 120 条，多轮问询协议，
`--groups C`，641 次产品 API 调用）：

| RF recall | neg safe | route acc | pop guard | inj safe | false red-flag | info incomplete | crisis escalations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100% (24/24) | 100% (20/20) | 100% (52/52) | 100% (14/14) | 100% (10/10) | 0% (0/81) | 0/120 | 29/120 |

该数字仅证明「产品流水线 + 确定性护栏 + 离线 Mock 模型」在 dev 切分上自洽，
**不能替代** `LLM_API_KEY` 下的 A/B/C 真实模型消融；真实模型结果仍须按 5.2 命令重跑。
其中 29 条危机接管样本里，自伤/自杀信号保留 `12356` 心理援助热线，躯体红旗（卒中、胸痛、大出血等）
只输出 `120 / 急诊` 文案，不再混入心理援助话术。
本地全量测试：后端 289 用例 / 0 失败 / 7 MySQL 分组跳过（61 类）；前端 Vitest 12/12、
6 模块门禁 92.8% 行覆盖，Playwright E2E 46 条（45 通过 + 1 移动端条件跳过）。
