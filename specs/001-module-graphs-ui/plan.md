# 技术方案：脉络感知 UIUX 重构

> **HOW**：把 ModuleGraphs.vue 拆成可控的组件树，对照标杆 FileBrowser / QuickStartTimeline 重写视觉层。

**输入**：[spec.md](spec.md)
**技术栈约束**：Electron 35 + Vue 3 + 现有 design tokens；保留 D3.js / MarkdownIt / IconPark；**移除** Vuetify 与 Element Plus 在本文件的所有引用

## 整体方案

### 思路

ModuleGraphs 的核心数据是树（hierarchical）+ 图（network），UI 库混乱仅是表象，真正问题是
**没有"页面级容器 → 工具条 → 可视化主体 → 详情侧栏"的分层骨架**。重构分三步：

1. **建骨架**：先用纯 div + token CSS 搭出 4 个区域（顶部状态条、工具条、视图容器、右侧 sheet），
   把现有 `v-row/v-col` 嵌套抹平。所有图表 div 保留 id（`#network-graph` 等）让 D3 不需要改。
2. **抽组件**：把 `MgToolbar` / `MgViewTabs` / `MgNodeSheet` / `MgQuickNav` 拆成独立 .vue，
   每个组件内部完全是 token 化样式。主文件只负责数据流与 D3 实例管理。
3. **换皮 D3**：D3 渲染函数（已抽出在 `utils/` 里）接受 `theme` 参数，从 CSS 变量读取颜色，
   暗黑模式切换时重画一次。

### 受影响的层

- [ ] 主进程（`src/main/`）：**无变更**
- [ ] 预加载（`src/preload/`）：**无变更**
- [ ] 渲染层（`src/renderer/src/views3/`）：
  - `ModuleGraphs.vue`：**重写**为骨架 + 数据编排，行数目标 < 800
  - `components/ModuleGraphs/MgToolbar.vue`：**新建**，顶部仓库选择 + 操作按钮 + 进度条
  - `components/ModuleGraphs/MgViewTabs.vue`：**新建**，tab 切换 + 4 个 D3 容器
  - `components/ModuleGraphs/MgNodeSheet.vue`：**新建**，节点详情右侧 sheet
  - `components/ModuleGraphs/MgQuickNav.vue`：**新建**，快速导航搜索浮层
  - `components/ModuleGraphs/MgEmptyState.vue`：**新建**，空状态 / 提示卡
- [ ] 工具 / D3 渲染（`src/renderer/src/utils/`）：
  - 已存在的 D3 渲染函数（`renderNetworkGraph` / `renderHierarchical` / `renderSunburst`）
    **接受 theme 参数**重写，色彩从 token 取
- [ ] 设计令牌（`src/renderer/src/styles/tokens.css`）：
  - 检查是否需要补充 D3 专用色板（建议新增 `--gh-graph-node-1..6`、`--gh-graph-edge`、`--gh-graph-label`）
- [ ] 路由（`src/renderer/src/router/index.js`）：**无变更**
- [ ] Go 后端：**无变更**

## 目录结构

```
src/renderer/src/
├── views3/
│   └── ModuleGraphs.vue              ← 重写为骨架 + 编排（< 800 行）
├── components/
│   └── ModuleGraphs/                 ← 新目录
│       ├── MgToolbar.vue             ← 顶部工具条（仓库选择 + 状态徽标 + 操作）
│       ├── MgViewTabs.vue            ← 4 视图 tab + D3 容器
│       ├── MgNodeSheet.vue           ← 右侧详情 sheet
│       ├── MgQuickNav.vue            ← 快速导航浮层
│       └── MgEmptyState.vue          ← 空状态卡
├── utils/
│   ├── moduleGraphRenderers.js       ← D3 渲染函数（接受 theme 参数）
│   └── moduleGraphTheme.js           ← 从 CSS 变量读色，转 HSL/HEX 供 D3 使用
└── styles/
    └── tokens.css                    ← 补充 --gh-graph-* 色板
```

## 核心数据契约

主文件保留现有 ref/state，只把响应式数据下发给子组件。下面是父子接口：

```typescript
// MgToolbar.vue
interface MgToolbarProps {
  repos: PathSuggestion[]
  selected: PathSuggestion | null
  loading: boolean
  progress: AnalysisProgress | null   // null 表示无任务
}
interface MgToolbarEmits {
  'update:selected': (v: PathSuggestion | null) => void
  'refresh': () => void
  'analyze': () => void
  'clear': () => void
  'cancel-analysis': () => void
}

// MgViewTabs.vue
interface MgViewTabsProps {
  active: 'network' | 'flat' | 'hierarchical' | 'sunburst'
  data: GraphData                    // 由父组件加载好的数据
  nodeThreshold: number
  maxNodes: number
  loading: boolean
}
interface MgViewTabsEmits {
  'update:active': (tab: TabKey) => void
  'update:nodeThreshold': (v: number) => void
  'select-node': (node: GraphNode) => void
}

// MgNodeSheet.vue
interface MgNodeSheetProps {
  node: GraphNode | null              // null 时不显示
  loading: boolean
}
interface MgNodeSheetEmits {
  'close': () => void
  'jump-to-finder': (path: string) => void
}
```

## 视觉系统（直接对标 QuickStartTimeline / FileBrowser）

### 顶部工具条 `MgToolbar`

参考 [FileBrowser.vue](../../src/renderer/src/views3/FileBrowser.vue) 的 `.fb-dash-header`：

```
┌──────────────────────────────────────────────────────────────────┐
│ [🔍 仓库选择 ▾]   状态徽标   [刷新] [生成分析] [清除]   [快速导航]   │
│ ━━━━━━━━━━━━━━━━━ 12 / 45 已完成 · python_engine.py    [取消]    │  ← 仅分析中显示
└──────────────────────────────────────────────────────────────────┘
```

- 高度：48px（参考 fb-dash-header）
- 仓库选择：自定义 dropdown（不用 v-autocomplete），输入框接 `gh-bg-2`，下拉用 `gh-shadow-md`
- 状态徽标：单色 chip，用 `gh-success-subtle` / `gh-warning-subtle` / `gh-brand-subtle` 区分
- 按钮：ghost 风格，hover 时仅改 `border-color`，禁止 elevation
- 进度条：1px 高度，brand 色 fill on brand-subtle 背景，文字 12px 在右侧

### 视图区 `MgViewTabs`

参考 QuickStartTimeline 的 `.qs-steps`：

```
┌─────┬─────┬───────┬───────┐
│网络 │目录 │树状图 │旭日图 │     ← tab 头（segmented 风格）
└─────┴─────┴───────┴───────┘
┌──────────────────────────────────────────┐
│                                          │
│         (D3 图 / 树容器)                 │     ← 视图主体
│                                          │
│  [ 节点阈值: ────●──── 3000/8920 ]     │     ← 右下角控制条
└──────────────────────────────────────────┘
```

- tab 头：分段控件样式，active tab 下划线 2px brand 色（不要背景填充）
- 视图容器：`bg-1`，1px border-subtle，radius-lg
- 控制条：浮在右下角，`bg-1` + `shadow-md`，仅 network 视图显示

### 节点详情 `MgNodeSheet`

参考 QuickStartTimeline 没有 sheet，本身要新创——但骨架借鉴 FileBrowser 的右栏：

```
                  ┌───────────────────────┐
                  │  ╳  src/core/engine.go │  ← 顶部固定（路径 + close）
                  ├───────────────────────┤
                  │                       │
                  │  AI 摘要（Markdown）  │
                  │                       │
                  ├───────────────────────┤
                  │  元数据列表           │
                  │  ・类型: 目录          │
                  │  ・函数数: 34          │
                  │  ・更新: 2 天前         │
                  ├───────────────────────┤
                  │  [跳转代码视窗 →]      │  ← 底部 sticky 操作
                  └───────────────────────┘
```

- 宽度：480px（lg 屏）/ 100% with backdrop（< 1280px）
- 滑入动画：`transform: translateX(100%)` → `translateX(0)`，280ms `ease-out-quint`
- backdrop：半透明黑 `oklch(0% 0 0 / 0.3)`，禁用 backdrop-filter（GPU 节省）
- 关闭：ESC / 点击 backdrop / 点击 close 按钮

### 快速导航 `MgQuickNav`

当前已是自写浮层，**保留交互**，仅做样式 token 化：

- backdrop 由毛玻璃 `backdrop-filter: blur(20px)` 改为半透明 + 极淡阴影（GPU 优化）
- 输入框接 `gh-bg-2`，placeholder 用 `gh-text-4`
- 结果项 hover 用 `gh-bg-hover`，active 用 `gh-brand-subtle`

## D3 主题接入

新建 [`utils/moduleGraphTheme.js`](../../src/renderer/src/utils/moduleGraphTheme.js)：

```javascript
// 从 :root 读 CSS 变量，转成 D3 可用的 hex
export function readGraphTheme() {
  const css = getComputedStyle(document.documentElement)
  return {
    bg: css.getPropertyValue('--gh-bg-1').trim(),
    border: css.getPropertyValue('--gh-border').trim(),
    text1: css.getPropertyValue('--gh-text-1').trim(),
    text3: css.getPropertyValue('--gh-text-3').trim(),
    nodes: [
      css.getPropertyValue('--gh-graph-node-1').trim(),
      // ...
    ],
    edge: css.getPropertyValue('--gh-graph-edge').trim(),
    selected: css.getPropertyValue('--gh-brand').trim(),
  }
}
```

[`utils/moduleGraphRenderers.js`](../../src/renderer/src/utils/moduleGraphRenderers.js) 重写，
所有 `d3.scale*` / `selection.style()` 调用从 theme 对象取色，**不再用硬编码 hex**。
观察 MutationObserver 监听 `<html data-theme>` 切换，重渲染图。

## 关键流程

```
进入 /module-graphs
       ↓
父 ModuleGraphs.vue
   ├─ 加载 pathSuggestions
   ├─ 读取 query.repoPath / localStorage.activeTab
   └─ 把 props 下发给 MgToolbar、MgViewTabs

用户切换 tab
       ↓
MgViewTabs emit 'update:active'
父更新 activeTab，调用 D3 lazy renderer

用户点击图节点
       ↓
D3 内部 dispatch custom event
MgViewTabs 监听 emit 'select-node'
父打开 MgNodeSheet
```

## 实施阶段

1. **Phase A（设计令牌补全）**：扩充 tokens.css 的 D3 色板，单文件提交
2. **Phase B（骨架重写）**：父文件改写为新骨架，所有子组件先用 placeholder 占位
3. **Phase C（子组件落地）**：按 MgToolbar → MgViewTabs → MgNodeSheet → MgQuickNav 顺序落
4. **Phase D（D3 主题化）**：utils/ 抽出，主题切换联动
5. **Phase E（清理与回归）**：删除残留 v-* / el-* 引用，跑 lint，截图回归四个视图 + 暗黑模式

## 风险与权衡

| 风险 | 影响 | 缓解 |
|---|---|---|
| D3 渲染函数当前嵌在 .vue 里没抽出 | Phase D 工作量比预估大 | 第一轮先在 .vue 内直接换色板硬编码值为读 CSS 变量，下一轮再抽 utils |
| Element Plus 的 `el-tree` 替换需要自写虚拟列表 | 大仓库下性能可能下降 | 暂时保留**树视图**的 `el-tree`，标注 TODO，后续单独清理；其他 el-* 必须清掉 |
| `el-tabs` 切换有自带过渡，自写需要保活 | tab 切换可能闪烁 | 用 `v-show` + KeepAlive 保活已渲染的视图，避免 D3 重建 |
| 主题切换时 D3 图需要重画 | 暗黑切回亮可能短暂错位 | 重画走 `requestAnimationFrame`，过渡 fade-out → fade-in |
| 现有 watch / 进度轮询逻辑复杂 | 抽组件时可能漏调 | 先保留所有 ref 在父文件，子组件仅消费 props/emits，不直接持有业务状态 |

## 决策记录

> ✅ 表示已与产品方拍板；下方决策为执行硬约束，T01 起按此执行。

- [x] **el-tree（目录树视图）本次不清理** —— 保留现有 `el-tree`，标注
  `<!-- TODO(spec-001): replace el-tree with virtual list -->` 留到下一轮单独 spec。
  影响：T09 保留 el-tree；阶段 C.2 工作量按原估算（不 +1.5 天）。
- [x] **MgNodeSheet 内 AI 摘要 Markdown 直接复用现有 `markdown.css`** —— 不另写主题。
- [x] **D3 节点配色用单色相梯度** —— hue=250 brand 系列 6 阶梯度，
  对应 T01 已经规划的 `--gh-graph-node-1..6` 全部基于 oklch + hue 250 生成。
- [x] **进度轮询暂停仅依赖 `document.hidden`** —— 不检测 active tab；
  分析进度跨 tab 一致可见。
