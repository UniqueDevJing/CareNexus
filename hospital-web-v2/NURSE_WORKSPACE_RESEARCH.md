# 护士工作台：研究依据与本轮设计决策

本轮目标是把护士端从“两个标签页”升级为可快速扫读、确认和交接的临床任务台：**任务分层 → 患者身份 → 证据复核 → 结构化处理 → 结果回写**。

## 研究与产品证据

| 依据 | 关键发现 | 本轮设计决策 |
| --- | --- | --- |
| ONC 2025 SAFER Patient Identification | 患者身份需要在打开记录、录入生命体征、开立医嘱等关键节点被可靠核验；仅依赖单一姓名容易产生错误。 | 复核详情顶部固定展示姓名、性别、年龄、科室、医生和任务编号；队列行同时保留患者名与任务状态。 |
| ONC 2025 SAFER Clinician Communication | 时间敏感消息需要与普通消息清楚区分，并支持明确的紧急程度和后续处理。 | “风险优先”“等待补充”“人工确认”同时使用文字和颜色；风险任务使用橙红色语义，不仅依靠颜色。 |
| 护士 EHR 可用性系统综述 | 护士端可用性应同时评估满意度、工作表现和安全，并与实际护理工作流对齐。 | 保留分诊与药房两个高频任务入口，减少装饰性模块；把任务队列、患者证据和动作置于同一屏幕。 |
| 护士分诊决策支持可用性研究 | 电子分诊工具必须嵌入原有工作流，不能把系统变成额外的孤立步骤。 | 复核动作直接跟随患者描述、智能体依据和既往/过敏信息，不要求先跳转多个页面。 |
| 结构化护士交接系统综述 | 结构化交接可减少信息遗漏、不准确传递和文档错误，但交接仍受场景和团队沟通影响。 | 证据区采用“患者最新描述 / 智能体建议依据 / 既往史与过敏史”固定顺序，后续可扩展 SBAR/I-PASS 字段。 |
| EHR 文档负担综述 | 文档和行政任务可能挤占直接照护时间；减少无关输入和页面跳转是重要目标。 | 处理说明保留一个明确输入区，按钮动作集中在底部，避免重复表单。 |

## 本轮结构

1. 顶部标签页成为两条任务流：分诊复核、药房待发药，并显示数量。
2. 分诊复核左侧是可扫读队列，右侧是患者身份和证据面板。
3. 患者最新描述占据完整一行，建议依据与既往/过敏信息分组展示。
4. 处理说明与动作位于证据之后；确认、补问、转人工/急诊保持明确语义。
5. 药房待发药采用同一工作台语言，但保留更短的“处方—患者—金额—确认发药”路径。
6. 1199px 以下切换为单列，移动端动作按钮全宽，避免队列和详情被压缩遮挡。

## 验收门槛

- 不改变护士端分诊确认、补问、转人工/急诊和发药 API 逻辑。
- 空队列返回 `{}` 时不产生渲染错误，真实数组数据仍正常展示。
- 1440 / 1024 / 390px 无横向溢出；患者身份、风险状态和长文本不被截断或覆盖。
- 风险任务不能只依赖颜色，必须有可读文字状态。
- 后续至少进行一轮护士真实任务走查，重点测量：识别患者耗时、找到风险信息耗时、完成处理耗时、错误点击率和交接信息遗漏率。

## 来源

- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides)
- [SAFER Patient Identification](https://www.healthit.gov/wp-content/uploads/2025/06/Safer-Guide-6.-Patient-Identification-Final.pdf)
- [SAFER Clinician Communication](https://healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-1.-Clinical-Communication-Final.pdf)
- [A Systematic Review of Nurses' Perceptions of EHR Usability](https://pubmed.ncbi.nlm.nih.gov/38191474/)
- [Impact of an Electronic Decision-Support System on Nursing Triage Process](https://pubmed.ncbi.nlm.nih.gov/31964166/)
- [Structured handover interventions between nurses](https://pubmed.ncbi.nlm.nih.gov/31859377/)
- [EHR documentation burden scoping review](https://pmc.ncbi.nlm.nih.gov/articles/8068426/)
