# Prompt 模板工作区研究与设计依据

## 本轮目标

把 `/admin/prompts` 从通用文本卡片升级为当前运行模板工作区，明确模板绑定的 CHAT 模型、变量、编辑状态和保存边界。

## 调研结论

1. OpenAI 提示词工程指南建议在修改生产 Prompt 前准备代表性 fixtures、测试和评估检查；因此本轮增加变量检查和发布前提示，但不把“保存成功”伪装成质量评估通过。
2. Langfuse 的 Prompt Version Control 使用不可变版本、环境标签和生产标签回滚；Humanloop 也将变量、Prompt 版本和日志/评估关联起来。成熟做法是让 Prompt 变化可追踪，而不是直接覆盖后失去上下文。
3. 当前 CareNexus 后端只有 `ai_model_config.prompt_template` 和覆盖保存接口，没有 Prompt 版本表、发布标签、评估集或回滚 API。因此前端明确标注“当前运行模板”，不虚构历史版本、评估分数或生产发布记录。

## 落地决策

- 用“编辑模板 → 检查变量 → 保存运行配置”表达当前真实流程。
- 从模板实时解析 `{{variable}}`，并在保存前检查空模板和不完整变量括号。
- 显示 Provider、模型名、启用状态、变量列表和未保存状态，减少误改运行配置的风险。
- 未登记 CHAT 模型时显示明确空态，并引导先进入模型配置页。
- 保存成功后只更新当前运行模板；历史版本、审批、评估和回滚作为后端能力缺口记录，后续需要独立设计数据库与 API。

## 参考资料

- [OpenAI: Prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering)
- [Langfuse: Prompt version control](https://langfuse.com/docs/prompt-management/features/prompt-version-control)
- [Humanloop: Prompts](https://humanloop.com/docs/v5/explanation/prompts)
- [Humanloop: Run an evaluation](https://humanloop.com/docs/guides/evals/run-evaluation-ui)
- [NIST: Generative AI Profile](https://nvlpubs.nist.gov/nistpubs/AI/NIST.AI.600-1.pdf)
