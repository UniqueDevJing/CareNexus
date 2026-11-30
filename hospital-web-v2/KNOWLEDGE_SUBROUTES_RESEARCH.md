# Knowledge subroutes research

## 调研结论

知识文档、知识片段和检索验证不应继续使用同一个通用表格。成熟的 RAG 运维界面会把“资源登记”和“召回检查”分开，同时在检索结果上保留来源、范围、命中数量和元数据，方便从结果回溯到具体资料。

## 外部依据

- Langfuse 将 retriever 作为独立的观测步骤，并建议记录数据源、召回片段数量、查询索引等 retrieval context；这支持把检索页设计为“问题 → 证据”工作区，而不是只有一个分数列表。
- Langfuse 的 metadata 文档区分结构化元数据和标签，并强调元数据适合用于过滤和关联上下文；这支持在文档清单中保留机构、版本、审核状态等结构化字段。
- Langfuse 的 RAG trace 示例把检索 span 与返回上下文放在同一条 trace 中；这支持在结果卡中同时显示正文、来源和安全提示。
- Pinecone 的检索接口把 namespace、filter、top_k 和 metadata 作为检索控制面；这支持在界面中明确展示检索范围和 Top K，而不是隐含在请求里。

## 当前项目真实能力

- 文档接口：`GET /admin/knowledge/bases`、`GET /admin/knowledge/docs`。
- 检索接口：`GET /admin/knowledge/retrieve`，支持 `q`、可选 `baseId` 和 `topK`。
- 文档接口返回来源机构、URL、版本、DOI、来源类型、审核状态等字段。
- 当前没有独立的 `knowledge_segment` 查询接口，前端不能安全地把文档记录转换为片段明细或虚构向量化进度。

## 本阶段设计决策

1. 知识文档子路由改为证据登记清单，展示来源与审核状态，并保留详情入口。
2. 知识片段子路由明确展示 API 能力边界，展示已具备和待补齐能力，不制造虚假片段数。
3. 向量化与检索子路由改为查询到证据的结果工作区，支持选择知识库、显示 Top K、命中数和来源字段。
4. 检索空输入在前端拦截；检索失败保留错误态；无知识库时显示真实初始化状态。
5. 通过 `watch(props.mode, load)` 修复同一组件在子路由之间复用时可能不重新加载数据的问题。

## 后续后端能力

长期运营前应补充：分页、独立片段列表、向量状态、页码/章节/引用键、异步解析任务、检索评估集和人工评分接口。

## References

- Langfuse observability best practices: https://langfuse.com/docs/observability/best-practices
- Langfuse observation types: https://langfuse.com/docs/observability/features/observation-types
- Langfuse metadata: https://langfuse.com/docs/observability/features/metadata
- Langfuse RAG tracing: https://langfuse.com/docs/observability/get-started
- Pinecone search API: https://sdk.pinecone.io/python/reference/sync-index.html
