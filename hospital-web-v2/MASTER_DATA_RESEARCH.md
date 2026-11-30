# 基础数据工作区研究与设计依据

## 本轮目标

把 `/admin/basedata` 从一组通用 CRUD 表格升级为可安全维护医院主数据的工作区，覆盖科室、医生、排班、患者档案、症状标签和危急规则。

## 调研结论

1. ONC SAFER Guides 将患者识别、系统管理、配置验证和维护视为 EHR 安全的重要环节；患者识别错误可能导致重复档案、患者混淆或记录串档。因此患者档案页强调身份与病史，并在新增/编辑时阻止关键字段为空。
2. ONC Health IT Playbook 强调 EHR 数据治理需要临床、技术、行政和高频使用者共同参与；主数据页需要把“当前数据域”和它影响的业务链路讲清楚，帮助管理员理解改动后果。
3. ONS Design System 将错误摘要和字段附近的错误信息作为表单组件的一部分。当前项目使用 Element Plus，本轮保留组件体系，但增加保存前的错误摘要，避免只通过 Toast 告知用户保存失败。
4. 医疗主数据不是普通内容管理：排班删除、危急规则和科室编码会影响预约、分诊与安全边界。因此删除排班增加二次确认，危急规则要求关键词和处置建议，排班要求医生、日期和号源数。

## 落地决策

- 顶部分类卡片同时展示数量、业务含义和当前选中域，降低管理员在六个表格之间切换时的认知成本。
- 表格保留现有接口和 Element Plus 组件，但统一工具栏、表头、空态、按钮和移动端横向滚动。
- 所有列表接口用数组归一化，后端返回 `{}` 或 `null` 时展示安全空态，不触发列表渲染错误。
- 表单校验只阻止明显危险或无法建立关联的数据，不在前端复制完整后端业务规则。
- 真实医疗数据、患者信息和规则内容仍由后端权限、审计与服务端校验负责；本轮只改善前端维护入口。

## 参考资料

- [ONC SAFER Guides](https://healthit.gov/clinical-quality-and-safety/safer-guides/)
- [ONC Patient Identification SAFER Guide](https://healthit.gov/wp-content/uploads/2025/06/Safer-Guide-6.-Patient-Identification-Final.pdf)
- [ONC Health IT Playbook](https://playbook.healthit.gov/playbook/full/)
- [ONS Design System Components](https://service-manual.ons.gov.uk/design-system/components)
