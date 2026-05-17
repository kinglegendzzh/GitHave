# 任务分解：控制台 panel 重构

> **DO**：14 个原子任务，按 Phase 推进。

**输入**：[spec.md](spec.md) + [plan.md](plan.md)

## 进度图

```
A: utils ─→ B: LogConsole 重写 ─→ C: MainLayout 集成 ─→ D: 清理 + 验收
   T01-T02   T03-T08              T09-T10             T11-T14
```

---

## 阶段 A：utils + tokens（0.3 人天）

- [ ] **T01**：[实现] 新建 [`utils/logFilter.js`](../../src/renderer/src/utils/logFilter.js)
  - `filterLogs(logs, { services, levels, query })`
  - `highlightQuery(text, query)` 返回带 `<mark>` 的 HTML（XSS-safe）
  - `formatLogTime(ts)` 输出 `HH:mm:ss.SSS`
  - JSDoc 注释

- [ ] **T02**：[设计] 在 [`tokens.css`](../../src/renderer/src/styles/tokens.css) 追加
  控制台专用 token（可选，组件内 var(--gh-*) 已够用）：
  - `--gh-console-default-height: 30vh`
  - `--gh-console-row-h: 24px`
  - `--gh-console-level-info: var(--gh-text-3)`
  - `--gh-console-level-warn: var(--gh-warning)`
  - `--gh-console-level-error: var(--gh-error)`
  - `--gh-console-level-debug: var(--gh-brand)`

---

## 阶段 B：LogConsole.vue 重写（1.5 人天）

- [ ] **T03**：[实现] LogConsole.vue 从 Options API 转 `<script setup>`，
  保留所有现有 ref / IPC listener 代码，仅做语法转换 + 加新 state：
  - `selectedLevels: Set('info','warn','error','debug')`
  - `searchQuery: ''`
  - `panelHeight: localStorage 缓存`
  - `isFullscreen: false`
  - `followTail: true`
  - `expandedRows: Set()`
  - `logs: ref([])` + `maxLogs: ref(5000)` FIFO drop

- [ ] **T04**：[实现] 重写 `<template>` 顶层为 fixed 底部 panel：
  ```html
  <div v-show="show" class="gh-console" :style="{ height: effectiveHeight + 'px' }">
    <div class="gh-console__resizer" @mousedown=...></div>
    <header class="gh-console__head">...</header>
    <div class="gh-console__toolbar">...</div>
    <div class="gh-console__body">...</div>
  </div>
  ```
  - resizer：4px 横线 + cursor row-resize + 双击重置
  - header：标题 + 服务 chips + [⛶] [×]
  - toolbar：level chips + 搜索框 + 监听状态 + [清空]
  - body：包含 RecycleScroller

- [ ] **T05**：[实现] Header 实现：
  - 高度 28px
  - 标题 "控制台" + 服务 chips（Electron-Core / BotGo-Core / FlashMemory-Core）
  - 服务 chip：active 时 brand-subtle 底，inactive 时 transparent
  - 右侧 [⛶] [×] 按钮（22px 图标 button）

- [ ] **T06**：[实现] Toolbar 实现：
  - 高度 36px
  - level chips（4 个）：info/warn/error/debug
  - 各 chip 用对应 level 颜色 + 多选 toggle
  - 搜索框：bg-2 + 14px + 实时 filter + 清除 ×
  - 监听状态 chip：监听中 → 绿点；已停止 → 灰点
  - [清空] 按钮 ghost

- [ ] **T07**：[实现] Log 列表（RecycleScroller + 行组件）：
  - import `RecycleScroller` from `vue-virtual-scroller`
  - `:item-size="24"`（默认行高）
  - 行模板：mono time + level chip + source + message
  - 关键字高亮用 `highlightQuery()` 输出 v-html
  - 单行 nowrap + ellipsis；hover 时整行 popover 展开多行 detail
  - 点击行 toggle `expandedRows`（永久展开）
  - 展开时行高 auto（暂限制在 ≤ 200px，超出滚动）

- [ ] **T08**：[实现] 跟随末尾 + 跳到最新浮动按钮：
  - `onScroll` 检测 `scrollHeight - scrollTop - clientHeight < 50` → followTail=true
  - 用户上滑 > 100px → followTail=false
  - 新日志推入时 `if (followTail) nextTick(scrollToBottom)`
  - followTail=false 时显示右下角浮动按钮 "↓ 跳到最新 (+N)"
  - 浮动按钮点击 → scrollToBottom + followTail=true

---

## 阶段 C：MainLayout 集成（0.3 人天）

- [ ] **T09**：[实现] [`MainLayout.vue`](../../src/renderer/src/components/MainLayout.vue) 
  注册全局 `Ctrl/Cmd+`` 快捷键：
  - mounted 时 `document.addEventListener('keydown', handleConsoleShortcut)`
  - 检测 `(e.metaKey || e.ctrlKey) && e.key === '\`'`
  - preventDefault + toggle `showLogConsole`
  - beforeUnmount 时移除监听

- [ ] **T10**：[实现] 把 `<LogConsole v-model="showLogConsole">` 从 dialog 接入方式
  调整：
  - 仍用 `v-model="showLogConsole"`（向后兼容）
  - 新增 `:max-logs="5000"` prop
  - 移动到 v-app **末尾**（确保 fixed 定位不被父级 overflow 截断）

---

## 阶段 D：清理 + 验收 + 文档（0.4 人天）

- [ ] **T11**：[清理] 删除 LogConsole.vue 中旧分页相关代码：
  - 删除 `<div class="custom-pagination">` 整段
  - 删除 `currentPage / pageSize / goToPage / paginatedLogs` 等
  - 删除分页相关 CSS

- [ ] **T12**：[清理] 删除原 v-dialog 包裹 + v-card + v-toolbar，
  确认所有 Vuetify 组件已替换为原生 + token CSS

- [ ] **T13**：[验证] 自动化验收：
  - 行数 < 600（grep wc -l）
  - v-dialog 数量 = 0
  - gh-token 引用 ≥ 80
  - eslint 0 errors
  - 跑过 spec.md 全部用户故事

- [ ] **T14**：[文档] 在 `docs/uiux_modernization_experience.md` 追加
  「六、控制台 panel 重构（spec-004）」段落

---

## 执行指令模板

```
@specs/004-console-panel-ui/spec.md
@specs/004-console-panel-ui/plan.md
@specs/004-console-panel-ui/tasks.md

执行 T01-T03（阶段 A + B 起步）。
每个任务完成单独 commit。完成后报告进展。
```
