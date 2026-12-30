# CareNexus 评测与消融复现说明

本目录固化了 CareNexus 的评测脚本与汇总指标快照（**不含任何 API Key 或受限原始医学数据**）。

## 1. 离线确定性 120 条消融实验（零外部依赖）

```bash
cd hospital-v2
./mvnw -Dtest=TriageAblationExperimentTest test
```

数据来源：`hospital-v2/src/main/resources/eval/extended_triage_benchmark_120.json`（100% 合成样本）。

## 2. 真实大模型 240 条三组消融实验

脚本：`scripts/eval/run_real_llm_ablation.py`（自动读取仓库内 `extended_triage_benchmark_240.json`、`clinical_catalog.json` 与 `data.sql`）。

```bash
# 通过环境变量注入任意 OpenAI 兼容端点与密钥（切勿写入仓库）
export LLM_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
export LLM_API_KEY="<your-api-key>"
export LLM_CHAT_MODEL="qwen-plus"

python scripts/eval/run_real_llm_ablation.py --limit 240 --delay 0.3
```

Windows PowerShell：

```powershell
$env:LLM_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
$env:LLM_API_KEY="<your-api-key>"
$env:LLM_CHAT_MODEL="qwen-plus"
py scripts/eval/run_real_llm_ablation.py --limit 240 --delay 0.3
```

## 3. 已固化的汇总结果

- `scripts/eval/results/summary_240_ablation.json`：离线 120 条（`0a8b699` 实测）与真实双模型 `qwen-flash` / `qwen-plus` 240 条汇总指标。

## 4. 方法学与局限声明

1. 120 / 240 条基准均为**合成合规样本**，不代表开放域真实临床队列表现。
2. 系统的四维 `confidence` 是规则/工具核验清单（非 ECE/Brier 校准后的后验概率）。
3. 后续调整规则、Prompt 或同义词词表时，应严格区分 `dev` 与冻结 `test` 集，避免测试集信息泄漏。
