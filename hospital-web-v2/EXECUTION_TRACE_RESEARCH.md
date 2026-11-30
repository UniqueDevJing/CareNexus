# 执行记录页研究与设计依据

## 本轮目标

把 `/admin/agent-runs` 和 `/admin/tools/logs` 从通用表格升级为可回放、可筛选、可追溯的运行记录工作区。前端只使用现有接口字段，不新增虚构的 trace、模型版本或输入内容。

## 调研结论

1. OpenTelemetry 建议让日志携带 Trace ID、Span ID 或其他执行上下文，以便日志、指标和追踪信号关联。页面因此把每条运行记录作为一个可打开的事实单元，保留原始详情，而不是只显示一个状态标签。
2. NIST AI RMF 强调应维护历史、审计日志和人工监督记录，用于调查错误、偏差和漏洞；执行记录页需要明确“记录状态”和“临床结论”不是一回事。
3. ONC 2025 SAFER Organizational Responsibilities 指出，AI 系统应维护可定期复核的使用交易日志，包含 AI 版本、时间、患者、负责临床用户、输入数据和 AI 输出。当前项目接口尚未完整返回这些字段，因此本轮不在 UI 中伪造，只为原始详情和后续字段扩展留出入口。
4. 医疗运维记录需要先定位异常，再回看细节。页面采用“记录摘要 → 状态筛选 → 单条运行详情”的层次，减少表格横向滚动和移动端遮挡。

## 落地决策

- 记录摘要只计算当前接口返回的记录数、完成数、需关注数和平均耗时。
- `SUCCESS`、`DONE`、`COMPLETED` 及其中文状态归为完成；其他状态保留原值并进入“需关注”，避免把未知状态误标成成功。
- 记录支持全部、已完成、需关注三种前端筛选，不修改后端数据。
- 空对象、非数组接口响应统一降级为空列表，避免 `length`、`filter`、`v-for` 运行时错误。
- 移动端将一条记录拆成多行信息块，优先保证运行名、状态、耗时和详情入口可读。

## 参考资料

- [OpenTelemetry: Logging](https://opentelemetry.io/docs/specs/otel/logs/)
- [OpenTelemetry: Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/)
- [NIST AI RMF Playbook](https://airc.nist.gov/docs/AI_RMF_Playbook.pdf)
- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides/)
- [SAFER Organizational Responsibilities](https://healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-5.-Organizational-Responsibilities-Final.pdf)
