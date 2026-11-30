# Agent 运行观测工作区研究与设计依据

## 本阶段目标

把 `/admin/agent-runs` 与 `/admin/tools/logs` 从“状态列表 + 原始 JSON 弹窗”升级为可定位问题的运行回放工作区：列表负责筛选，详情负责解释，Agent run、step 和 tool call 能通过 `run_id` 回到同一条执行链路。

## 市场与标准调研结论

1. Datadog Trace View 将单条 trace 拆成列表、时间线、瀑布或火焰图，并在详情中同时呈现 trace ID、总耗时、开始时间、span 状态和资源信息。CareNexus 当前数据模型没有 span 起止时间，因此采用“步骤列表 + 绝对耗时 + 关联工具日志”，不伪造瀑布比例。
2. Datadog 的 Trace Explorer 支持按文本、标签和耗时筛选，且列表默认以最近事件优先。当前后端只有最近 Agent run 与工具调用记录接口，因此页面增加本地关键词、状态和调用来源筛选；不伪造时间范围或聚合趋势。
3. OpenTelemetry 建议为有持续时间的操作记录 span，并将状态、错误类型和错误描述分开表达；同时只捕获对定位问题有明确价值的属性。本阶段保留 `status`、`source`、`cost_ms`、`run_id`、`step_id`、输入与输出载荷，避免用颜色代替状态语义。

## 代码与数据核对

- `agent_run`：一次分诊运行，状态为 `RUNNING|DONE|FAILED`，包含总耗时和结果科室/医生。
- `agent_step`：按 `run_id + step_index` 保存思考摘要、工具码、入参、出参和步骤耗时。
- `mcp_tool_call_log`：成功与失败均记录，`source` 区分 `agent|manual`，可通过 `run_id`、`step_id` 关联回运行。
- 原实现的工具日志页面只读取最新一个 Agent run，人工测试与其他运行实例会被遗漏；本阶段将 `/admin/dashboard/tool-logs` 改为无 `runId` 时返回最近 100 条，有 `runId` 时返回该运行的全部工具日志。
- 详情请求并行读取 `/admin/dashboard/timeline?runId=` 与 `/admin/dashboard/tool-logs?runId=`，页面不把前端列表数据当作完整回放数据。

## 落地决策

- 列表层：状态、来源、关键词三类轻量筛选；Agent run 显示科室/医生，工具日志显示来源与 Run ID。
- 详情层：顶部事实摘要、步骤回放、输入/输出载荷、关联工具调用；手工调用没有 `run_id` 时明确显示“未关联 Agent run”。
- 状态层：成功、运行中、失败/需关注分开；`RUNNING` 不再被误标成失败。
- 空数据层：真实接口返回 0 时保留解释性空状态，不生成演示记录。
- 安全边界：原始载荷只在管理端详情中展示，列表不直接展开；本阶段不改变数据库字段，不扩大权限范围。

## 参考资料

- [Datadog Trace View](https://docs.datadoghq.com/tracing/trace_explorer/trace_view/?tab=spanlist)
- [Datadog Search Spans](https://docs.datadoghq.com/tracing/trace_explorer/search/)
- [OpenTelemetry Traces Data Model](https://opentelemetry.io/docs/specs/otel/trace/data-model/)
- [OpenTelemetry Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/how-to-write-conventions/)
