# 医生接诊工作台：研究依据与本轮设计决策

本轮目标不是把患者端的“陪伴式导诊”复制给医生，而是围绕医生最短路径重组页面：**队列 → 患者证据 → 记录与医嘱 → 提交/结诊**。

## 研究依据

| 依据 | 可落地结论 | 本轮决策 |
| --- | --- | --- |
| ONC 2025 SAFER Guides | EHR 安全使用需要围绕临床流程、患者识别、医嘱、结果跟进和临床沟通进行自评；改造后还应按角色和临床场景验证界面。 | 保留现有 API 与业务动作，单独建立医生工作台视觉层；把队列、患者身份、风险提示、病历和医嘱放在同一工作流内。 |
| ONC Implementing Health IT | 配置系统前要先明确要支持的照护流程，并让实践中的临床人员参与验证。 | 不引入装饰性大屏；页面主结构按“选择患者—读取证据—完成处置”组织。 |
| EHR usability systematic review | 搜索性、可定制性、数据录入、自动化提示和工作流支持会影响可用性与用药安全。 | 保留结构化七段病历、分组医嘱和显式状态；将风险/过敏信息放在病历表单之前，减少跨区查找。 |
| 临床决策支持提示研究 | 提示过多、含义不清或强制中断会增加负担并导致忽略或绕开流程。 | 智能体任务保留为低干扰任务带；紧急任务使用语义颜色与文字，不用全屏弹窗抢占接诊流程。 |
| WCAG 2.2 / NHS Design System | 可读对比度、清晰层级、键盘焦点、足够触控目标和响应式间距是可用性基础。 | 医生端输入与关键筛选目标按 40–44px 设计；长既往史/过敏史允许换行，不再用省略号截断临床信息。 |

## 本轮结构

1. 顶部只说明当前接诊状态和队列刷新动作。
2. 智能体接管任务作为“需要判断”的低干扰入口，不替代医生主流程。
3. 左侧队列在桌面端保持可见；选中患者后用信号橙边和薄荷底色明确当前上下文。
4. 中央画布依次呈现患者身份、既往/过敏风险、病历进度、结构化记录、医嘱、提交动作。
5. 1199px 以下改为单列，队列位于患者证据之前；移动端保持信息顺序，不强行压缩成三列。

## 验收门槛

- 不改变医生端 API、权限判断、病历锁定和医嘱创建逻辑。
- 1440 / 1024 / 390px 无横向溢出，队列与画布不互相遮挡。
- 既往史、过敏史长文本可完整换行；核心输入和按钮可操作区域不小于 44px。
- 真实浏览器检查队列加载、空状态、移动导航和 console/page error。
- 后续必须补充至少一轮医生/护士真实任务走查；公开研究不能替代临床用户验证。

## 来源

- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides/)
- [ONC Implementing Health IT](https://healthit.gov/clinical-quality-and-safety/safer-guides/implementing-health-it)
- [SAFER: Computerized Provider Order Entry with Decision Support](https://www.healthit.gov/wp-content/uploads/2025/06/SAFER-Guide-3.-CPOE-Final.pdf)
- [The influence of electronic health record design on usability and medication safety: systematic review](https://pubmed.ncbi.nlm.nih.gov/39762805/)
- [The appropriateness of clinical decision support systems alerts in supporting clinical workflows: systematic review](https://pubmed.ncbi.nlm.nih.gov/33853395/)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [NHS Design System: accessibility](https://service-manual.nhs.uk/accessibility/design)
