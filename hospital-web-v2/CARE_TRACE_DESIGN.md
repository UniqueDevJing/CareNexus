# CareNexus Care Trace Design Baseline

> Living Care Ledger：让照护过程可理解、可协作、可追溯。

这是 CareNexus 前端长期运营和页面迁移的视觉基线。它服务于真实工作流，也用于求职展示；新增页面必须先说明自己属于哪一种工作台，再复用这套基础语言。

## Product signature

- **Care Trace**：展示患者从描述、理解、风险判断到人工接管的照护轨迹。
- **Evidence Node**：让 Agent 的关键判断可以回看依据、状态和下一步。
- **Action Window**：每个页面只突出一个主要动作，患者继续描述、医生确认病历、护士接管任务、运营处理异常。

产品不使用十字、听诊器、心电图作为主视觉。品牌识别来自轨迹、节点、证据和行动顺序。

## Color roles

| Token | Value | Use |
| --- | --- | --- |
| `--cn-ink` | `#181b1d` | 工作区标题、临床控制台、导航底色 |
| `--cn-bone` | `#f4efe7` | 页面背景、长文本阅读底色 |
| `--cn-surface` | `#fffdf9` | 内容面板和表单 |
| `--cn-copper` | `#d97859` | 品牌动作、当前轨迹、主按钮强调 |
| `--cn-copper-dark` | `#ae4f3c` | 主按钮、患者动作确认 |
| `--cn-mineral` | `#b9c77d` | 安全、完成、低风险状态 |
| `--cn-amber` | `#d2a04b` | 待确认、需要关注 |
| `--cn-danger` | `#b9473d` | 危急征象和真实风险 |

铜橙不能代替危险红；状态颜色必须和动作颜色区分。避免新增传统医院蓝白主题、紫色渐变、玻璃拟态和无意义发光。

## Layout rules

1. 患者端以照护顺序为主：描述问题、查看证据、执行下一步。
2. 医生端以队列和临床画布为主：队列、患者轨迹、证据与处置。
3. 护士端以人工接管任务流为主：复核、补问、转人工、发药。
4. 运营端以系统脉搏为主：健康状态、异常队列、决策链、审计追踪。
5. 每个页面只保留一个主要动作区域；统计卡不能抢过待处理任务。
6. 所有内容必须允许自然换行；标题、状态、按钮不能用负 margin 互相覆盖。
7. 页面不得依赖未经定义的 `position: fixed`、负 margin 或 `overflow: hidden` 来维持布局。
8. 关键布局必须通过 1440、1280、1024、768、390 和 320 宽度检查。

## Layer contract

```text
0  页面背景
20 sticky header
30 sidebar
40 mobile scrim
60 dialog / drawer
80 toast / global alert
```

任何新组件如果需要更高层级，先更新层级契约，不在页面内任意写 z-index。

## Component rules

- 基础 UI 组件放在 `src/components/ui/`，业务组件放在角色目录。
- 页面只组合组件，不复制按钮、状态、空状态和错误状态的 CSS。
- 长列表必须有 loading、空数据、错误和重试状态。
- Agent 结论必须显示当前状态和可执行下一步；不能只展示抽象分数。
- 动画只表达状态变化或路径推进；支持 `prefers-reduced-motion`。
- Element Plus 继续用于复杂表单、表格、Dialog 和上传，不为简单控件额外引入依赖。

## Migration order

1. `AppShell`、Token、层级和移动导航
2. 患者 `PreTriage` 主流程
3. 医生 `DoctorConsole`
4. 护士 `NurseConsole`
5. 运营 `Dashboard`、Agent 执行、知识库和工具审计
6. 页面级重复样式收敛为基础组件
7. 真实后端联调、E2E、截图、性能和生产验证

每个阶段都必须先通过 `npm run build`，再用真实浏览器检查桌面和手机布局，最后才允许进入生产部署。
