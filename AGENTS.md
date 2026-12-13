# CareNexus 前端维护契约

适用于 `hospital-web-v3` 的 React 19 + TypeScript + Vite 前端。此文件只约束前端实现，不改变后端接口、数据库结构、认证契约或角色权限语义。

## 设计基线

- 保持 CareNexus 的临床工作台方向：全站单轨暗色（冷灰蓝基底，见 `hospital-web-v3/src/console/tokens.css` 与 `theme.ts`，无明暗切换）；风险只使用语义危险色。
- 颜色字面值只允许出现在 `hospital-web-v3/src/console/tokens.css`；业务代码通过 Tailwind v4 工具类引用 `src/styles/app.css` 的 `@theme inline` 语义映射，禁止 raw hex、命名色板和 inline style（构建前由 token-guard 强制）。
- 字体使用本机系统无衬线字体栈，避免远程字体依赖；正文最小 11px。
- 间距遵循 Tailwind 4px 网格；控件高度与圆角优先使用现有原语层档位，不新造任意值尺寸。
- 图标只使用现有 Lucide 图标，保持 14/16/20px 和统一描边；禁止 emoji 充当图标。

## 组件和业务边界

- 优先复用 `src/components/ui/primitives.tsx` 与现有 `src/workstations/*` 组件，扩展 variant，不复制平行组件结构。
- 患者、服务台、护士、医生、治理和运营工作站共用 `WorkstationShell` 壳层与 `src/app/workspaces.ts` 导航定义，但保留各自真实职责和权限边界。
- 页面必须保留 loading、empty、error、forbidden、长文本和移动端抽屉导航状态；不能用演示数据填充空接口。
- 不把模型输出写成诊断结论；风险提示和预约动作必须保留人工安全边界。

## 修改和验证

- 先检查当前本地工作树与真实浏览器页面，再修改；不得回退到旧模板或只依据截图改造。
- CSS 修改以令牌与 `@theme` 映射为主，不在 `app.css` 末尾堆叠重复 selector 或新的 media block。
- 每轮修改后运行 `npm run build`、`git diff --check` 和 `CI=1 npm run test:e2e -- --reporter=line`；真实页面需登录后检查患者端及至少一个临床工作台。
- 未经明确授权，不推送、部署、修改后端或改变生产数据。
