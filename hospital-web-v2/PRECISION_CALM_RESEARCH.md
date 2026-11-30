# Precision Calm 视觉试点研究依据

更新时间：2026-11-30

本阶段只把新视觉系统应用到患者预问诊页和共享工作区外壳。医生、护士和运营页面暂不跟随迁移，避免未经验证的全局改动。

## 研究样本

App Store 页面快照作为用户满意度的市场代理指标：

| 产品 | 页面显示的评分/样本量 | 可借鉴的任务模式 |
| --- | --- | --- |
| One Medical | 4.9 / 5，约 5.7 万条评分 | 预约、远程问诊、消息、处方和健康档案集中但分任务呈现 |
| MyChart | 4.6 / 5，约 71.6 万条评分 | 检查结果、预约、医疗记录和医患沟通形成连续入口 |
| Ada Health | 4.8 / 5，约 1.1 万条评分 | 一次只问一个问题，逐步完成症状评估 |
| Carbon Health | 4.8 / 5，约 1.7 万条评分 | 把预约、消息、记录和治疗任务拆成清晰模块 |

评分只能作为满意度代理，不能证明某一种颜色直接导致高评分。

## 证据到设计决策

| 证据 | 设计决策 |
| --- | --- |
| NHS Design System 使用响应式间距尺度，并在小屏收缩大间距 | 统一使用 4/8/16/24/32px 节奏，移动端不依赖压缩文字解决空间问题 |
| NHS 要求清晰标题、标签、错误信息和焦点状态 | 去除装饰性重复标题，所有核心操作保持明确标签和可见焦点 |
| WCAG 2.2 要求普通文本至少 4.5:1 对比度，目标尺寸至少 24px | 核心触控目标使用 44px，状态不只依赖颜色，正文和按钮做对比度检查 |
| mHealth 可用性综述反复出现导航、系统状态、简洁性和操作效率问题 | 患者首屏只突出“描述不适”这个主任务，状态和下一步固定可见 |
| My Kanta 门户调查中平均 SUS 为 74.3；正负体验与整体可用性评价显著相关 | 先消除遮挡、重复标题、首屏空白和信息堆叠，再考虑品牌装饰 |

## 本次试点规则

1. 冷白画布 + 石墨工作区，不使用纸张纹理和大面积装饰性背景。
2. 橙红只代表当前主要行动；薄荷绿代表安全或完成；风险使用独立红色。
3. 患者页使用无衬线标题，主标题控制在 30—44px，避免艺术化巨型标题。
4. 问诊助手标题栏改为浅色内容区，减少“聊天机器人黑色面板”的视觉压迫。
5. 医疗十字不再作为主要识别元素，空状态使用“信号节点”表达 CareNexus 的产品特征。
6. 首屏只突出一个主要行动，档案信息保持可见但默认收起。

## 验收门槛

- 390、768、1024、1440px 无横向溢出和文字遮挡。
- 页面正文可放大到 200% 时仍能阅读和操作。
- 核心按钮和快捷选项至少 44px 高。
- 状态必须同时有文字/图标，不只依靠颜色。
- 患者能够在首屏找到开始描述症状的入口。
- 新视觉只在真实浏览器截图通过后，才允许迁移到医生、护士和运营工作台。

## 来源

- [One Medical App Store](https://apps.apple.com/us/app/one-medical/id393507802)
- [MyChart App Store](https://apps.apple.com/us/app/mychart/id382952264)
- [Ada Health App Store](https://apps.apple.com/us/app/ada-your-health-portal/id1099986434)
- [Carbon Health App Store](https://apps.apple.com/us/app/carby-health/id1152807572)
- [NHS Digital Service Manual: Accessibility](https://service-manual.nhs.uk/accessibility/design)
- [NHS Digital Service Manual: Spacing](https://service-manual.nhs.uk/design-system/styles/spacing)
- [NHS Digital Service Manual: Typography](https://service-manual.nhs.uk/design-system/styles/typography)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [Patients’ Experiences of a National Patient Portal and Its Usability](https://www.jmir.org/2023/1/e45974)
- [Which criteria are important in usability evaluation of mHealth applications](https://link.springer.com/article/10.1186/s12911-024-02738-2)
