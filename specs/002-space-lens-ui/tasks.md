# 任务分解：空间透镜 UIUX 重构

> **DO**：按 Phase 推进。任务编号承接 spec 001（T01-T20 已用），从 T21 开始。

**输入**：[spec.md](spec.md) + [plan.md](plan.md) + spec 001 已落地产物

## 约定

- 编号 `T<num>`，从 T21 开始（spec 001 用 T01-T20）
- 每任务 1 文件改动，完成勾选 + commit hash
- UI 验证：`npm run dev` + 截图（亮 / 暗）归档到 `specs/002-space-lens-ui/screenshots/`
- **强制前置**：spec 001 的 T01-T16 必须先完成（共享 D3 工具）

## 进度图

```
A: 前置依赖 ─→ B: 骨架 ─→ C: 次组件 ─→ D: 主舞台 ─→ E: sheet 系统 ─→ F: 清理
   T21-22       T23-25     T26-32        T33-35       T36-42         T43-46
```

---

## 阶段 A：前置依赖确认（0.2 人天）

- [ ] **T21**：[验证] 确认 spec 001 已交付：
  - [ ] `--gh-graph-*` token 在 tokens.css 中存在
  - [ ] `utils/moduleGraphTheme.js` 存在且可正常 import
  - [ ] `components/ModuleGraphs/MgNodeSheet.vue` 存在（作为参考样板）

- [ ] **T22**：[设计] 评审 plan.md 的"顶部按钮分层"+ "sheet 系统统一"决策表，
  与用户确认后写入 `specs/002-space-lens-ui/decisions.md`（如有 override）

---

## 阶段 B：骨架重写（1 人天）

- [ ] **T23**：[实现] 把 [`SpaceLens.vue`](../../src/renderer/src/views3/SpaceLens.vue)
  转 `<script setup>`（如尚未转）
  - 保留所有 ref / methods，先不动 UI
  - **验证**：页面功能等价

- [ ] **T24**：[实现] 删除整页 `v-snackbar` / `v-dialog` / `v-navigation-drawer` / `v-overlay`
  - 业务函数（如 `openModal` / `openCodeView` / `generateAnalysisReport`）保留函数体，先用
    `console.warn('TODO: SlActionSheet')` 占位
  - 进度遮罩 `<v-overlay :value="isProcessing">` 删除，进度后续放到工具条

- [ ] **T25**：[实现] 重写 `<template>` 为新骨架：
  ```html
  <div class="sl-page">
    <SlToolbar ... />
    <SlFileTypeBar v-if="showFileTypeStats" ... />
    <SlBreadcrumb ... />
    <SlSunburst ... />
    <SlNodeSheet ... />
    <SlActionSheet ... />
    <SlEmptyState v-if="!lensPath" />
  </div>
  ```
  - 8 个子组件全部 placeholder
  - `.sl-page` 基础样式：`padding: var(--gh-space-4); height: 100vh; display: flex; flex-direction: column;`
  - **验证**：页面骨架显示，无报错

---

## 阶段 C：次组件落地（2 人天）

### C.1 工具条（0.7 人天）

- [ ] **T26**：[实现] 新建 [`components/SpaceLens/SlToolbar.vue`](../../src/renderer/src/components/SpaceLens/SlToolbar.vue)
  - 仓库下拉（自写，与 MgToolbar 一致风格）
  - 全量扫描 toggle（自写，禁用 v-switch）
  - 主按钮"深度扫描"（brand fill）
  - 次操作组 4 个 ghost 按钮：[索引] [视窗] [流程] [报告]
  - 进度条（出现在第二行，仅扫描中显示）
  - **行数预算**：< 450

- [ ] **T27**：[实现] 在 `SpaceLens.vue` 替换占位，连上 props/emits
  - 主按钮触发 `applyLensPath`
  - 次按钮 emit `'open-sheet'` 切换 sheet kind
  - **验证**：选仓库、切全量扫描、点扫描、点次操作都能触发对应行为

### C.2 文件类型分布（0.5 人天）

- [ ] **T28**：[实现] 新建 [`components/SpaceLens/SlFileTypeBar.vue`](../../src/renderer/src/components/SpaceLens/SlFileTypeBar.vue)
  - 顶部紧凑条 + 展开块用 `data-state` + CSS grid-template-rows 过渡
  - 颜色来自 `--gh-graph-node-*`（与旭日图一致）
  - 内部包含 D3 饼图小型实现（< 80 行）
  - **行数预算**：< 350

- [ ] **T29**：[实现] 在 `SpaceLens.vue` 替换占位
  - **验证**：紧凑 ↔ 展开切换平滑无 DOM 重建（DevTools Elements 面板观察）

### C.3 面包屑（0.3 人天）

- [ ] **T30**：[实现] 新建 [`components/SpaceLens/SlBreadcrumb.vue`](../../src/renderer/src/components/SpaceLens/SlBreadcrumb.vue)
  - 自写，禁用 `v-breadcrumbs`
  - 5+ 项折叠中间为 `...`
  - 分隔符用 `›`，hover 高亮
  - **行数预算**：< 150

- [ ] **T31**：[实现] 在 `SpaceLens.vue` 替换占位
  - **验证**：单项 / 多项 / 折叠场景都正确

### C.4 空状态（0.2 人天）

- [ ] **T32**：[实现] 新建 [`components/SpaceLens/SlEmptyState.vue`](../../src/renderer/src/components/SpaceLens/SlEmptyState.vue)
  - 插画 SVG + 标题 + 副标题 + 引导按钮
  - 仅在 `!lensPath` 时显示
  - **行数预算**：< 200

---

## 阶段 D：主舞台（1.5 人天）

- [ ] **T33**：[实现] 新建 [`components/SpaceLens/SlSunburst.vue`](../../src/renderer/src/components/SpaceLens/SlSunburst.vue)
  - 容器接 `bg-0`，D3 旭日图嵌入 `<div id="sunburst-svg-container">`
  - 右上角浮动 icon 组：🎨（palette）/ ⚙（weight）/ 🧠（ai-ref toggle）
  - 嫁接现有 D3 渲染代码（从 SpaceLens.vue 剪过来），改为读 `moduleGraphTheme.js`
  - 节点点击 emit `'select-node'`
  - **行数预算**：< 600（含 D3 init 代码）

- [ ] **T34**：[实现] 新建 [`components/SpaceLens/SlHoverBubble.vue`](../../src/renderer/src/components/SpaceLens/SlHoverBubble.vue)
  - 位置 absolute，由 SlSunburst 传 x/y/data
  - 卡片样式：`bg-1` + 1px border + `shadow-md`
  - **行数预算**：< 100

- [ ] **T35**：[实现] 在 `SpaceLens.vue` 替换占位，把 D3 数据 prop 下发给 SlSunburst
  - **验证**：旭日图正常渲染，hover / click / zoom 与重构前一致
  - **验证**：切换 dark / light 主题旭日图色板正确反色

---

## 阶段 E：Sheet 系统（2 人天）

### E.1 节点详情 Sheet（0.5 人天）

- [ ] **T36**：[实现] 新建 [`components/SpaceLens/SlNodeSheet.vue`](../../src/renderer/src/components/SpaceLens/SlNodeSheet.vue)
  - 参考 `MgNodeSheet.vue` 复用样式
  - 路径 + AI 摘要 + 子项 + 跳转代码视窗按钮
  - **行数预算**：< 300

- [ ] **T37**：[实现] 在 `SpaceLens.vue` 替换占位，连节点选择事件
  - **验证**：点击扇区 → sheet 滑入 ≤ 250ms

### E.2 通用 Action Sheet（1 人天）

- [ ] **T38**：[实现] 新建 [`components/SpaceLens/SlActionSheet.vue`](../../src/renderer/src/components/SpaceLens/SlActionSheet.vue)
  - 容器：复用 SlNodeSheet 的底层样式
  - 通过 `<component :is="...">` 或 v-if 链分发到 6 个内部 section：
    - `<SlSheetPalette>` —— 配色方案（替原 `showPaletteDialog`）
    - `<SlSheetWeight>` —— 权重配置（替原 `weightConfigDialog`）
    - `<SlSheetReport>` —— 生成报告参数（替原 `analysisDrawer`）
    - `<SlSheetArchitecture>` —— 架构图参数（替原 `architectureDrawer`）
    - `<SlSheetFinder>` —— 代码视窗参数（替原 `codeViewDrawer`）
    - `<SlSheetIndex>` —— 构建索引参数（替原 `buildIndexDialog`）
  - **本文件行数预算**：< 400（外层壳 + 路由）

- [ ] **T39**：[实现] 把 6 个 section 抽到独立子文件
  `components/SpaceLens/sheets/*.vue`（6 文件，单文件 < 250 行）
  - **行数控制**：每个 section 独立，方便后续维护

- [ ] **T40**：[实现] 在 `SpaceLens.vue` 全部替换原 dialog/drawer 调用为 sheet
  - 把原 `showPaletteDialog = true` 改为 `openSheet('palette')`
  - 全部 dialog state 整合为单个 `sheetState = ref({ open: false, kind: null, data: null })`
  - **验证**：6 个 kind 都能正确触发对应表单

- [ ] **T41**：[实现] sheet 内"应用"按钮逻辑接通父组件 state
  - palette → 更新色板 → SlSunburst 重画
  - weight → 写 localStorage
  - report / architecture → 触发 IPC
  - finder → 跳转路由
  - index → 触发 IPC 构建索引

- [ ] **T42**：[验证] 6 个 sheet 全功能测试
  - 切色卡 → 旭日图实时换色
  - 调权重 → 持久化
  - 生成报告 → 完成后 toast
  - 等等

---

## 阶段 F：清理与回归（0.5 人天）

- [ ] **T43**：[清理] 全文搜索 `SpaceLens.vue` 删除：
  - 任何 `v-card` / `v-row` / `v-col` / `v-dialog` / `v-navigation-drawer` /
    `v-overlay` / `v-toolbar` / `v-breadcrumbs` / `v-autocomplete` / `v-switch`
  - 任何 `color="purple|orange|teal|indigo|deep-purple"` 硬编码
  - **验证**：`grep -E "color=\"(purple|orange|teal|indigo)" SpaceLens.vue` 应无结果
  - **验证**：`grep -cE "<v-(card|row|col|dialog|navigation|overlay|toolbar|breadcrumb)" SpaceLens.vue` = 0

- [ ] **T44**：[清理] 子组件全文清理 Vuetify 残留

- [ ] **T45**：[验证] 跑 spec.md 全部验收清单
  - [ ] 主文件行数 < 1800
  - [ ] Vuetify 组件 = 0
  - [ ] Material 色名 = 0
  - [ ] gh-token 引用累计 ≥ 200
  - [ ] sheet 滑入 ≤ 250ms
  - [ ] ESC 关闭所有浮层
  - [ ] 暗黑主题全元素反色
  - [ ] 文件类型紧凑 ↔ 展开无 DOM 重建
  - [ ] 旭日图 GPU 占用 < 35%
  - [ ] 路由 `/space/:localPath?` 行为不变

- [ ] **T46**：[文档] 在 `docs/uiux_modernization_experience.md` 追加"空间透镜重构记录"段落
  - 顶部按钮分层决策
  - 6 个 dialog/drawer → 1 个 SlActionSheet 的合并
  - 截图链接
  - 性能数据

---

## 风险检查点

每个阶段结束**必须**：

- [ ] `npm run lint` 通过
- [ ] `npm run dev` 启动无 console error
- [ ] 与重构前对比截图：旭日图 / 文件类型 / 节点详情三处归档

## 执行指令模板

```
@specs/002-space-lens-ui/spec.md
@specs/002-space-lens-ui/plan.md
@specs/002-space-lens-ui/tasks.md

确认 spec 001 已落地后，执行 T21-T25（阶段 A + B）。
每个任务完成后跑 npm run dev 并截图。
不要跳过验证步骤。
完成后报告：哪些任务完成、有无超出 plan.md 的改动、截图路径。
```
