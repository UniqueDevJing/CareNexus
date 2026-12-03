# CareNexus 前端维护契约

适用于 `hospital-web-v3` 的 React 19 + TypeScript + Vite 前端。此文件只约束前端实现，不改变后端接口、数据库结构、认证契约或角色权限语义。

## 设计基线

- 保持 CareNexus 的临床工作台方向：暖灰画布、纸白内容面、墨绿色文字、青绿色行动色；风险只使用语义危险色。
- 颜色、圆角、阴影、间距、字体、动效和控件高度必须来自 `src/styles.css` 的 token；组件外禁止 raw hex 和 inline style。
- 字体使用 Noto Sans SC 作为正文、Archivo 作为展示标题、IBM Plex Mono 作为编号和元数据；正文最小 11px。
- 间距遵循 4px 网格；控件高度只使用 36/40/44/48px；圆角只使用 6/10/14px，9999px 仅限头像和状态点。
- 图标只使用现有 Lucide 图标，保持 14/16/20px 和统一描边；禁止 emoji 充当图标。

## 组件和业务边界

- 优先复用 `src/components/Primitives.tsx` 与现有工作台组件，扩展 variant，不复制平行组件结构。
- 患者、服务台、护士、医生、治理和运营工作台共用 `AppFrame` 壳层，但保留各自真实职责和权限边界。
- 页面必须保留 loading、empty、error、forbidden、长文本和移动端抽屉导航状态；不能用演示数据填充空接口。
- 不把模型输出写成诊断结论；风险提示和预约动作必须保留人工安全边界。

## 修改和验证

- 先检查当前本地工作树与真实浏览器页面，再修改；不得回退到旧模板或只依据截图改造。
- CSS 修改以重构为主，不在文件末尾继续堆叠重复 selector 或新的 media block。
- 每轮修改后运行 `npm run build`、`git diff --check` 和 `CI=1 npm run test:e2e -- --reporter=line`；真实页面需登录后检查患者端及至少一个临床工作台。
- 未经明确授权，不推送、部署、修改后端或改变生产数据。
