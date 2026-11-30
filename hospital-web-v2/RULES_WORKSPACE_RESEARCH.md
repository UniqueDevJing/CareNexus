# 症状标签与危急规则工作区研究与设计依据

## 本轮目标

把 `/admin/symptoms` 从三张通用规则表升级为可解释的分诊规则工作区，明确区分症状语义、科室路由和危急拦截三个层次。

## 调研结论

1. ONC SAFER CPOE 指南指出，临床决策支持中的告警和提醒需要在正确临床场景下提供明确、适当的指导，并应监测、维护和持续优化。
2. SAFER High Priority Practices 建议告警按严重程度分级，说明下一步动作，并限制打断式告警只用于最关键的警示。本轮保留“紧急 / 高危 / 注意”三级，同时在危急规则卡片中突出关键词和处置建议。
3. AHRQ 资料指出，过多、低特异性或由低质量数据驱动的提示会产生 alert fatigue；因此页面不把所有症状都做成红色，而是仅把命中危急规则的标签标记为危急。
4. AHRQ 的 CDS 工作流研究强调，提示应在正确时间、面向正确人员、给出可行动建议，并尽量减少额外输入和切换。本轮将三层规则放在同一工作区，减少跨页面核对。

## 落地决策

- 用“症状标签 → 科室映射 → 危急拦截”规则流建立因果顺序。
- 三类规则分别使用语义锚点、路由逻辑和安全边界的视觉语义，危急规则使用风险色但不泛化到普通标签。
- 后端返回 `{}`、`null` 或非数组时使用明确空态，不让规则表静默消失。
- 保存前校验名称、关键词、目标科室、权重和处置建议；删除操作保留二次确认并允许取消。
- 页面文案明确规则维护不替代临床判断；真正的 CDS 质量还需要后端记录命中率、覆盖率、人工接管和误报/覆盖数据。

## 参考资料

- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides/)
- [SAFER CPOE with Decision Support](https://healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-3.-CPOE-Final.pdf)
- [SAFER High Priority Practices](https://www.healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-4.-High-Priorities-Final.pdf)
- [AHRQ: Safe Practices to Reduce CPOE Alert Fatigue](https://psnet.ahrq.gov/issue/safe-practices-reduce-cpoe-alert-fatigue-through-monitoring-analysis-and-optimization)
- [AHRQ: Clinical Decision Support Workflow](https://digital.ahrq.gov/key-topics/clinical-decision-support/clinical-practice-improvement-and-redesign-how-change-workflow-can-be-supported-clinical-decision)
