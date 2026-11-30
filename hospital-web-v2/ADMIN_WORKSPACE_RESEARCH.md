# 管理员运营工作台：研究依据与本轮设计决策

本轮先改造运营首页，不把后台做成普通 KPI 墙。目标是让管理员在一屏内完成：**发现异常 → 判断上下文 → 定位责任环节 → 进入执行追踪**。

## 研究依据

| 依据 | 可落地结论 | 本轮决策 |
| --- | --- | --- |
| GOV.UK 服务指标规范 | 指标需要有清晰含义、数据上下文，并且分析结果要及时、可行动；看板不是单纯展示平均数。 | 保留指标卡，但同步展示完成率、延迟、待处理数和等待补充数；人工复核队列位于指标之后的第一行动区。 |
| GOV.UK 服务状态监控规范 | 运营监控需要同时覆盖用户、技术和安全指标，并准备能帮助团队快速处理问题的运行文档。 | 首页同时保留就诊链路、人工复核、模型延迟、医生负载和执行追踪，不只看模型调用量。 |
| GOV.UK Dashboard / Charts 指南 | 看板应支持概览与探索，图表需要标题、上下文、刻度和可读文本；不要用过多视觉元素替代信息。 | 使用轻量流程图、排名列表和进度条，不引入无数据支撑的装饰性图表；空数据明确显示状态。 |
| NIST AI RMF | 部署后的 AI 需要持续监控、定义人工监督职责、记录风险和保持可审计性。 | 将人工复核、Agent 执行轨迹和工具日志作为一级信息，而不是隐藏在设置页。 |
| ONC SAFER Guides | AI 能力进入 EHR 后，需要组织、临床和技术共同负责安全使用，并对系统配置、通信和决策支持进行验证。 | Dashboard 的信息层级围绕“临床风险、系统状态、模型运行、人工介入”组织，避免把模型指标和临床安全混为一谈。 |

## 本轮结构

1. 顶部保留一句运营判断问题和系统健康状态，而不是堆叠多个标题。
2. 四张指标卡分别表达分诊规模、挂号转化、沟通负担和人工介入风险。
3. 人工复核队列优先于普通统计内容，支持直接输入处理依据。
4. 下方再查看决策链、科室转化和医生号源负载。
5. 选择执行记录后，再展开工具调用时间线和日志，形成从概览到证据的渐进式查看。
6. 所有空数据接口归一化为安全空状态，避免 `{}` 返回造成 `slice/filter` 渲染错误。

## 验收门槛

- 不改变管理员业务动作、权限和 API 语义。
- 空数据、部分数据和完整数据均不产生渲染错误。
- 指标必须同时有标签和解释文字，不能只显示孤立数字。
- 1440 / 1024 / 390px 无横向溢出；移动端不出现被压缩或遮挡的 KPI 卡片。
- 真实浏览器检查 Dashboard 初始加载、人工复核区、执行记录展开和移动导航。
- 后续继续独立改造 Usage、知识库、模型配置，并为 AI 运行监控补充真实告警阈值和运维手册。

## 来源

- [GOV.UK: How to set performance metrics](https://www.gov.uk/service-manual/measuring-success/how-to-set-performance-metrics-for-your-service)
- [GOV.UK: Monitoring the status of your service](https://www.gov.uk/service-manual/technology/monitoring-the-status-of-your-service)
- [GOV.UK Dashboard guidance](https://brand.design-system.service.gov.uk/data/dashboards/)
- [GOV.UK Charts guidance](https://brand.design-system.service.gov.uk/data/charts/)
- [NIST AI RMF 1.0](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf)
- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides)
