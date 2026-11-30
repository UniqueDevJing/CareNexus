# Tool registry research

## 调研结论

工具注册中心不能只做成“卡片 + 开关”。对 Agent 系统来说，至少要把运行时开关、输入契约、人工测试和调用审计分开表达；否则用户容易把登记字段误认为 Agent 已经真正遵循的 schema，也无法判断一次人工测试是否进入真实审计链路。

## 外部依据

- MCP ToolAnnotations 提供 `readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint` 等风险词汇，但规范明确它们只是提示，不是运行时强制保证。因此界面应展示风险/能力说明，但不能把提示当成安全控制。
- MCP 工具配置支持 input schema、output schema 和 annotations；这说明工具注册 UI 需要把“工具名称、输入契约、行为风险和运行状态”分开，而不是只放一个自由文本框。
- Langfuse 将 tool call 作为独立 observation，并把 trace、输入、输出、耗时和 metadata 作为可回放上下文；这支持把人工测试标识、结果、耗时和调用审计链接放在同一条工作流中。

## 当前项目真实能力

- `GET /admin/tools` 返回数据库工具注册表。
- `POST /admin/tools/toggle` 是数据库驱动的真实启停开关，`ToolCenter.buildSpecs()` 会在 Agent 构建工具清单时读取 enabled 状态。
- `POST /admin/tools/test` 会直接执行工具并写入 `mcp_tool_call_log`，来源为 `manual`。
- `POST /admin/tools/save` 与 `POST /admin/tools/delete` 管理登记记录。
- `ToolCenter` 中 Agent 的真实参数契约由服务端代码固定构建；当前数据库 `param_schema` 主要承担登记/展示作用，不能单独改变运行时 schema。

## 本阶段设计决策

1. 顶部明确“数据库开关已接入运行时”，避免把 UI 开关误认为装饰状态。
2. 工具卡片同时展示 Agent 可见状态、参数字段数、必填字段和服务端契约边界。
3. 人工测试单独提供 JSON 校验、错误状态、结果面板和客户端耗时，并明确测试会写入审计日志。
4. 注册表增加搜索、状态筛选、空状态和删除确认，减少误操作。
5. 调用审计从工具注册页直接可达；不会在前端伪造调用次数、失败率或风险评分。

## 后续生产能力

长期运营前应补充服务端 schema 版本、工具风险元数据、权限/审批策略、输出 schema 校验、分页与日志关联查询，并让前端读取这些真实字段后再展示风险评分或健康度。

## References

- MCP tool annotations: https://modelcontextprotocol.io/specification/2025-03-26/server/tools
- MCP ToolAnnotations risk vocabulary: https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/
- Langfuse observability overview: https://langfuse.com/docs/observability/overview
- Langfuse observation types: https://langfuse.com/docs/observability/features/observation-types
- Langfuse data model: https://langfuse.com/docs/observability/data-model
