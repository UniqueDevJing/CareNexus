# Knowledge Workspace Research

## 本阶段结论

知识库工作区不应该只展示“文档列表 + 一个搜索框”。对医疗 RAG 来说，用户需要判断一段内容是否能安全进入 Agent 上下文，因此界面必须同时呈现来源、审核状态、检索范围和命中证据。

## 调研依据

- Langfuse 将离线数据集、实验、线上 trace 和评分连接起来，用于在生产前发现回归；其 RAG 观测建议保留数据源、召回片段数量、查询的索引等检索上下文。
- Pinecone 的检索接口将 `namespace`、metadata filter、`top_k` 和返回 metadata 作为检索控制面；这说明检索结果需要能回到范围和元数据，而不是只显示一段文本。
- 医疗 RAG 设计资料强调来源所有者、内容版本、生效日期、权限范围、撤回状态以及可引用来源；缺少证据时应明确标记，不能把结果包装成已验证结论。

## 当前项目能力盘点

后端已经提供：

- `/admin/knowledge/bases`：知识库列表；
- `/admin/knowledge/docs`：按知识库列出文档；
- `/admin/knowledge/add` 与 multipart upload：新增资料并生成片段向量；
- `/admin/knowledge/review`：登记来源、来源核验、医生审核、撤回；
- `/admin/knowledge/retrieve`：按知识库和 Top K 检索，并返回来源与安全提示；
- 文档来源机构、URL、版本、DOI、审核状态；片段章节、页码、引用键和安全提示字段。

后端当前没有：

- 独立的文档版本历史或回滚 API；
- 可观测的异步解析/向量化任务队列；
- 单独的知识片段编辑接口；
- 检索评估集、人工评分和召回质量统计接口。

## 本阶段设计决策

1. 用“证据账本”作为页面骨架，把来源登记、审核、生成向量、验证召回串成明确流程。
2. 概览指标只使用当前接口真实返回的数据，不把文档数伪装成向量任务进度。
3. 空知识库是明确的初始化状态，上传和检索入口不会在无知识库时伪装可用。
4. 文档详情把来源字段和审核状态放在同一工作区，强化“来源不完整不能升级为可检索证据”的后端规则。
5. 检索结果保留来源、版本、DOI、章节和安全提示，方便从 Agent 上下文回到原始证据。
6. 仅在前端加入空查询保护、保存状态和检索状态；不新增虚构的版本、任务或质量评分。

## 后续生产能力

如果要进入长期运营，下一次后端迭代应优先补齐文档版本表、解析/向量化任务状态、检索评估集与引用链路，然后再把这些能力接入工作区。

## References

- Langfuse Evaluation: https://langfuse.com/docs/evaluation/overview
- Langfuse offline datasets: https://langfuse.com/docs/evaluation/get-started/offline
- Langfuse observability best practices: https://langfuse.com/docs/observability/best-practices
- Pinecone Python SDK search/filter fields: https://sdk.pinecone.io/python/reference/sync-index.html
- RAG knowledge systems design and evaluation: https://www.aaaec.org/docs/en/rag-knowledge-base
