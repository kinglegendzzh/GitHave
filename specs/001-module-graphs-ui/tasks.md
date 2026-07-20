# 任务分解：脉络感知 UIUX 重构

> **DO**：按 Phase 推进。UI 重构不强制 TDD，但每阶段必须有"可见可验"的产物。

**输入**：[spec.md](spec.md) + [plan.md](plan.md)

## 约定

- 每任务编号 `T<num>`，原则上 1 任务 = 1 文件改动
- 完成后勾选 `[x]` 并附 commit hash
- UI 任务的"验证"= 起 `npm run dev`、肉眼 + 截图比对 spec.md 验收清单
- 暗黑模式截图与亮色截图同时归档到 `specs/001-module-graphs-ui/screenshots/`

## 进度图

```
A: tokens ─→ B: skeleton ─→ C: components ─→ D: D3 theme ─→ E: cleanup
   T01-02      T03-05         T06-13           T14-16        T17-20
```

---

## 阶段 A：设计令牌补全（0.5 人天）

- [x] **T01** [`9bbf8ac`]：[设计] 在 [`styles/tokens.css`](../../src/renderer/src/styles/tokens.css) 末尾新增 D3 专用色板
- [x] **T03** [`44e542a`]：Options API → `<script setup>`
- [x] **T04** [`4808116`]：删除 dialog/snackbar/el-dialog 模板块
- [x] **T05** [`18484ec`]：建子组件目录 + 5 个 stub
- [x] **T06** [`efa9c4a`]：实现 MgToolbar
- [x] **T07** [`d542531`]：接通 MgToolbar
- [x] **T08-T09** [`c2f6ffd`]：实现 MgViewTabs（含 el-tree 保留）
- [x] **T10** [`3160f05`]：接通 MgViewTabs
- [x] **T11** [`fce9f3a`]：实现 MgNodeSheet
- [x] **T12** [`50f2484`]：接通 MgNodeSheet
- [x] **T13** [`26588d5`]：实现 + 接通 MgQuickNav
- [x] **T14** [`629a03b`]：新建 moduleGraphTheme.js
- [x] **T15** [`803c6b0`]：D3 渲染代码主题化（hierarchical + network）
- [x] **T16** [`82589c6`]：D3 主题订阅自动重渲染
- [x] **T17** [`722c6fd`]：清理重构引入的死代码
- [x] **T18** [`9d6be27`]：清理 style 段死 CSS（-624 行）
- [x] **T19** [`17811a7`]：自动化验收 + 新建 RESULTS.md
- [x] **T20** [next]：追加重构记录到 docs/uiux_modernization_experience.md
  ```css
  /* === GRAPH (ModuleGraphs / SpaceLens 共用) === */
  --gh-graph-bg: var(--gh-bg-1);
  --gh-graph-edge: oklch(75% 0.012 250 / 0.4);
  --gh-graph-edge-strong: oklch(60% 0.02 250 / 0.7);
  --gh-graph-label: var(--gh-text-2);
  --gh-graph-label-secondary: var(--gh-text-4);
  --gh-graph-node-1: oklch(75% 0.10 250);   /* 浅 */
  --gh-graph-node-2: oklch(65% 0.13 250);
  --gh-graph-node-3: oklch(55% 0.16 250);
  --gh-graph-node-4: oklch(45% 0.18 250);
  --gh-graph-node-5: oklch(35% 0.16 250);
  --gh-graph-node-6: oklch(25% 0.12 250);   /* 深 */
  --gh-graph-selected: var(--gh-brand);
  --gh-graph-hover-ring: oklch(55% 0.18 250 / 0.35);
  ```
  暗色主题节点用反向梯度（在 `[data-theme="dark"]` 块里复写）

- [ ] **T02** [⏸ 待人工]：[验证] 在 DevTools Elements 面板把根元素 `data-theme` 切换为 `dark`，
  确认 `--gh-graph-*` 全部解析出合理对比度的颜色
  > 注：自动化无法访问 GUI，需用户 `npm run dev` 后手动验证；
  > 色板按 OKLCH 反向亮度梯度配置（light 75%→25%，dark 82%→34%），逻辑层应满足 WCAG。

---

## 阶段 B：骨架重写（1 人天）

- [ ] **T03**：[实现] 把 [`ModuleGraphs.vue`](../../src/renderer/src/views3/ModuleGraphs.vue)
  从 Options API 转 `<script setup>`，**先不改 UI**。
  - 移除 `export default { name, components, props, setup() }` 包裹
  - 顶部 `import { defineProps } from 'vue'`，props 用 `const props = defineProps({ repoPath: { type: String, default: '' } })`
  - 所有 `return { ... }` 删除（setup 暴露已不需要）
  - **验证**：`/module-graphs` 仍正常工作，功能无回归

- [ ] **T04**：[实现] 在 `ModuleGraphs.vue` 删除所有 `v-snackbar` / `v-dialog` / `el-dialog` 块，
  替换为 placeholder 占位符 `<!-- TODO: MgNodeSheet -->` 等
  - **此 step 会让页面暂时"破"**，但骨架更清晰
  - 业务逻辑（showMessage / showConfirmDialog）保留函数体，先用 `console.warn` 占位

- [ ] **T05**：[实现] 重写 `ModuleGraphs.vue` 顶层 `<template>` 为新骨架：
  ```html
  <div class="mg-page">
    <MgToolbar ... />
    <MgViewTabs ... />
    <MgNodeSheet ... />
    <MgQuickNav ... />
    <MgEmptyState v-if="!projectDir" />
  </div>
  ```
  - 5 个子组件先用 `<!-- placeholder -->` 占位
  - 父文件保留所有 ref、所有业务函数
  - 添加 `.mg-page { padding: var(--gh-space-4); }` 等基础样式
  - **验证**：页面空白但路由可访问，无报错

---

## 阶段 C：子组件落地（3-4 人天）

### C.1 工具条（0.5 人天）

- [ ] **T06**：[实现] 新建 [`components/ModuleGraphs/MgToolbar.vue`](../../src/renderer/src/components/ModuleGraphs/MgToolbar.vue)
  - 自写仓库 dropdown（不用 v-autocomplete）
  - 状态徽标 + 进度条
  - 操作按钮（刷新 / 生成分析 / 清除）+ 快速导航触发
  - 全部用 `var(--gh-*)`，参考 FileBrowser 的 `.fb-dash-header` 命名 `.mg-toolbar*`
  - **行数预算**：< 400

- [ ] **T07**：[实现] 在 `ModuleGraphs.vue` import 并替换 `<!-- placeholder -->`，
  连上 props/emits
  - **验证**：选择仓库、刷新、生成分析功能与重构前等价

### C.2 视图 tab（1 人天）

- [ ] **T08**：[实现] 新建 [`components/ModuleGraphs/MgViewTabs.vue`](../../src/renderer/src/components/ModuleGraphs/MgViewTabs.vue)
  - segmented tab 头（自写，4 个 button）
  - 4 个内容容器，使用 `v-show` + class 切换（不要 v-if，避免 D3 重建）
  - 4 个 D3 容器保留原 id `#network-graph` / `#hierarchical-graph` / `#sunburst-graph` /
    `#flat-tree-container`（树容器除外，目录树仍用 el-tree 占位）
  - 节点阈值滑块抽到右下角浮动控制条
  - **行数预算**：< 500

- [ ] **T09**：[实现] **保留** `el-tree` 在 MgViewTabs.vue 中（决策项 B），加 TODO 注释
  - 仅把外层 `<el-tab-pane label="目录树">` 替换为 `<div v-show="active==='flat'" class="mg-tab-pane">`
  - el-tree 本身保留，标注 `<!-- TODO(spec-001): replace el-tree with virtual list -->`

- [ ] **T10**：[实现] 在 `ModuleGraphs.vue` 替换占位，把 D3 渲染调用迁移到 watch
  `active` 变化时调用对应 renderer
  - **验证**：四个 tab 都能正常显示

### C.3 节点详情（0.8 人天）

- [ ] **T11**：[实现] 新建 [`components/ModuleGraphs/MgNodeSheet.vue`](../../src/renderer/src/components/ModuleGraphs/MgNodeSheet.vue)
  - 右侧 sheet 容器 + backdrop
  - 顶部固定（路径 + close）+ 中部 Markdown（用 MarkdownIt）+ 底部 sticky 按钮
  - 用 `Teleport to="body"` 挂在 body 下，避免被父级 overflow 截断
  - 转场动画用 CSS `transform`，**禁用 backdrop-filter**
  - ESC 键关闭（mounted 时 addEventListener，unmounted 时移除）
  - **行数预算**：< 350

- [ ] **T12**：[实现] 在 `ModuleGraphs.vue` 替换 `<el-dialog>` 节点详情，连上 sheet
  - 把 `showDirectoryDetails(data)` 函数改为：开 sheet + 传 node 数据
  - **验证**：点击图节点 / 树节点都能开 sheet，Markdown 渲染正确

### C.4 快速导航（0.5 人天）

- [ ] **T13**：[实现] 新建 [`components/ModuleGraphs/MgQuickNav.vue`](../../src/renderer/src/components/ModuleGraphs/MgQuickNav.vue)
  - 把现有 `.nav-dialog-backdrop` + `.nav-dialog-sidebar` 整段移过来
  - **去掉 backdrop-filter**，改半透明 + 微阴影
  - 输入框 / 结果项样式 token 化
  - **行数预算**：< 250

---

## 阶段 D：D3 主题化（1 人天）

- [ ] **T14**：[实现] 新建 [`utils/moduleGraphTheme.js`](../../src/renderer/src/utils/moduleGraphTheme.js)
  - `readGraphTheme()`：从 `:root` 取 `--gh-graph-*` 全部值
  - `subscribeTheme(cb)`：MutationObserver 监听 `<html>` 的 `data-theme` 属性变化
  - 导出 JSDoc 类型 `GraphTheme`

- [ ] **T15**：[重构] 现有 D3 渲染代码内的硬编码颜色（hex / oklch 字面量 / element-plus 默认色）
  全部改为 `theme.xxx` 调用
  - 关键位置：节点 fill、边 stroke、label fill、tooltip 文字
  - **不动**算法 / 物理参数 / 缩放逻辑

- [ ] **T16**：[实现] 在 `ModuleGraphs.vue` 用 `onMounted` + `subscribeTheme` 重渲染当前 tab 的 D3 图
  - 200ms debounce 避免主题快切抖动
  - **验证**：切换亮 / 暗主题，四个图配色正确反色，无短暂错位

---

## 阶段 E：清理与回归（0.5 人天）

- [ ] **T17**：[清理] 在 `ModuleGraphs.vue` 全文搜索并删除：
  - 任何 `v-snackbar` / `v-dialog` / `v-progress-linear` / `v-tooltip` / `v-icon` / `v-autocomplete` 等
    （v-icon 可替换为 inline SVG 或保留少量必要的）
  - 任何 `el-tag` / `el-button` / `el-dialog` / `el-tooltip`
  - 任何 hex / rgb 硬编码颜色
  - **验证**：`grep -E "v-(snackbar|dialog|progress|tooltip|autocomplete)" ModuleGraphs.vue` 应无结果
  - **验证**：`grep -E "el-(tag|button|dialog|tooltip)" ModuleGraphs.vue` 应只剩 `el-tree`

- [ ] **T18**：[清理] 删除子组件内的 element-plus 字段（除 el-tree）和 vuetify 残留

- [ ] **T19**：[验证] 完整跑一遍 spec.md 验收清单：
  - [ ] 四个视图切换 ≤ 200ms 渐显
  - [ ] 节点 sheet 滑入 ≤ 250ms
  - [ ] ESC 能关 sheet / 快速导航 / 任何浮层
  - [ ] 暗黑主题切换全元素正确反色
  - [ ] 进度条不遮挡主图
  - [ ] localStorage `nodeThreshold` / `activeTab` 持久化生效
  - [ ] 路由 query `?repoPath=` 行为不变
  - [ ] 行数 < 1800（实测）
  - [ ] gh-token 引用 ≥ 150（`grep -c "var(--gh-" ModuleGraphs.vue` + 子组件累加）

- [ ] **T20**：[文档] 在 `docs/uiux_modernization_experience.md` 追加"脉络感知重构记录"段落
  - 关键决策（保留 el-tree）
  - 截图链接（specs/001-module-graphs-ui/screenshots/）
  - 性能数据（GPU 占用变化）

---

## 风险检查点

每个阶段结束**必须**确认：

- [ ] `npm run lint` 通过
- [ ] `npm run dev` 启动无 console error
- [ ] 同一仓库重构前 vs 重构后效果对比截图归档

## 执行指令模板

```
@specs/001-module-graphs-ui/spec.md
@specs/001-module-graphs-ui/plan.md
@specs/001-module-graphs-ui/tasks.md

执行 T01-T05（阶段 A + B）。每个任务完成后跑 npm run dev 并截图。
不要跳过验证步骤。
完成后报告：哪些任务完成、有无超出 plan.md 的改动、截图路径。
```
