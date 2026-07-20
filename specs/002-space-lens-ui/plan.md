# 技术方案：空间透镜 UIUX 重构

> **HOW**：把 SpaceLens.vue 从"Vuetify + 多色按钮 + 多 dialog 多 drawer"重构为
> "纯 token + 主辅按钮 + 统一 sheet"的沉浸式可视化页面。
>
> **v2 修订（2026-05-23）**：迁移策略改为"路由级双轨 + 用户流分片"，避免上次
> "一刀切删 dialog/drawer / 拆子组件状态散架"导致的回退。详见底部
> [迁移策略 v2](#迁移策略-v2路由级双轨--用户流分片activation-gate)。

**输入**：[spec.md](spec.md) + 已落地的 `specs/001-module-graphs-ui/`（共享 D3 色板与 sheet 模式）
**技术栈约束**：Electron 35 + Vue 3；保留 D3.js / MarkdownIt；**移除** Vuetify 在新文件的所有引用

## 整体方案

### 思路

SpaceLens 的复杂度在两个维度：
1. **横向**：顶部工具条按钮过多，需重新分层（主操作 / 次操作 / 隐藏到菜单）
2. **纵向**：dialog/drawer 是不同实现，需要统一成一个 sheet 系统

重构分四步：

1. **复用 spec 001 沉淀**：直接借 `MgNodeSheet` 的样式与转场作为本页 `SlNodeSheet` 模板，
   D3 色板共享 `--gh-graph-*`
2. **顶部按钮收敛**：保留主按钮"深度扫描"（brand），其余 4 个次操作归到 ghost 按钮组，
   配色方案 / 权重 / AI 参考 等高频但次要的，挪到主舞台右上角图标按钮
3. **统一 sheet 系统**：抽出 `SlActionSheet`（通用容器），通过 prop `kind="palette|weight|report|architecture|finder|index"` 切换内容
4. **文件类型分布合并**：紧凑 / 展开切到同一组件 `SlFileTypeBar`，用 CSS `data-state` 切换布局，无 DOM 重建

### 受影响的层

- [ ] 主进程（`src/main/`）：**无变更**
- [ ] 预加载（`src/preload/`）：**无变更**
- [ ] 渲染层（`src/renderer/src/views3/`）：
  - `SpaceLens.vue` (v1)：**完全不动**——作为 legacy 备份并随时可切回
  - `SpaceLensV2.vue` (v2)：**新建**，从零搭起；目标 < 600 行
  - `components/SpaceLens/SlToolbar.vue`：**新建**，顶部工具条
  - `components/SpaceLens/SlSunburst.vue`：**新建**，主舞台容器（包裹 D3 旭日图）
  - `components/SpaceLens/SlFileTypeBar.vue`：**新建**，文件类型分布（紧凑 / 展开统一）
  - `components/SpaceLens/SlBreadcrumb.vue`：**新建**，面包屑导航
  - `components/SpaceLens/SlNodeSheet.vue`：**新建**，节点详情 sheet（参考 spec 001 的 MgNodeSheet）
  - `components/SpaceLens/SlActionSheet.vue`：**新建**，通用 sheet（配色 / 权重 / 报告等）
  - `components/SpaceLens/SlHoverBubble.vue`：**新建**，旭日图 hover 提示
  - `components/SpaceLens/SlEmptyState.vue`：**新建**，空状态卡（含"在 v1 中打开此功能"逃生门）
  - `components/SpaceLens/SlAlphaBanner.vue`：**新建**，顶部 alpha/beta banner（含 switch back 链接）
- [ ] 状态层（`src/renderer/src/composables/`）：
  - `useSpaceLens.js`：**新建**，单例 composable，所有 Sl* 组件唯一状态源
- [ ] 工具（`src/renderer/src/utils/`）：
  - `sunburstRender.js`：**新建**，从 v1 抽出 D3 渲染纯函数（保持 v1 行为）
  - `spaceLensPalette.js`：**新建**，色卡数据持久化
- [ ] 路由（`src/renderer/src/router/index.js`）：
  - 新增 `/space-v2/:localPath?` → SpaceLensV2
  - C8 之前：v1 在 `/space`、v2 在 `/space-v2`（dev flag/Try V2 chip 触达）
  - C8 之后：v2 升 `/space`，v1 移到 `/space-legacy`（保留一个版本周期后删）
- [ ] Go 后端：**无变更**

## 目录结构

```
src/renderer/src/
├── views3/
│   ├── SpaceLens.vue                 ← v1，整轮不动
│   └── SpaceLensV2.vue                ← v2，新建（C1）
├── components/
│   ├── ModuleGraphs/                 ← spec 001 已建立
│   └── SpaceLens/                    ← 新建目录
│       ├── SlToolbar.vue              ← C2 ship
│       ├── SlSunburst.vue             ← C3 ship
│       ├── SlHoverBubble.vue          ← C3 ship
│       ├── SlBreadcrumb.vue           ← C3 ship
│       ├── SlFileTypeBar.vue          ← C3 ship
│       ├── SlNodeSheet.vue            ← C5 ship
│       ├── SlActionSheet.vue          ← C6 ship
│       ├── SlEmptyState.vue           ← C1 ship（占位 / 逃生门）
│       └── SlAlphaBanner.vue          ← C3 ship（首次对外）
├── composables/
│   └── useSpaceLens.js                ← C1 ship（状态契约铁律）
├── utils/
│   ├── moduleGraphTheme.js            ← spec 001 已建（共享）
│   ├── sunburstRender.js              ← C3 ship（抽 D3 函数）
│   └── spaceLensPalette.js            ← C6 ship
└── styles/
    └── tokens.css                     ← 已就位（fix 提交里补的 import）
```

## 顶部按钮重新分层

当前 5 个不同色按钮 → 重新分配：

| 按钮 | 旧设计 | 新设计 | 位置 |
|---|---|---|---|
| 深度扫描 | purple fill | **brand fill（主按钮）** | 工具条左侧（紧邻仓库选择） |
| 构建索引 | orange outlined | ghost | 工具条右侧次操作组 |
| 代码视窗 | thirdary outlined | ghost | 同上 |
| 解释流程图 | teal outlined | ghost | 同上 |
| 生成报告 | indigo outlined | ghost | 同上 |
| 配色方案 | dialog 触发 | 🎨 icon 按钮 | **主舞台右上角** |
| 权重配置 | dialog 触发 | ⚙ icon 按钮 | **主舞台右上角** |
| AI 参考开关 | v-switch | toggle 按钮 | 主舞台右上角 |
| 全量扫描开关 | v-switch | 自定义 toggle | 工具条左侧 |

→ 工具条剩 1 个主按钮 + 4 个 ghost；主舞台右上角 3 个 icon。视觉层次清晰。

## Sheet 系统统一

```vue
<!-- SlActionSheet.vue -->
<SlActionSheet
  v-model:open="sheetState.open"
  :kind="sheetState.kind"
  :data="sheetState.data"
  @apply="onSheetApply"
/>
```

`kind` 枚举：
- `palette`：配色方案选择（替换原 `v-dialog`）
- `weight`：权重配置（替换原 `v-dialog`）
- `report`：生成代码分析报告（替换原 `v-navigation-drawer`）
- `architecture`：生成架构图（替换原 `v-navigation-drawer`）
- `finder`：跳转代码视窗（替换原 `v-navigation-drawer`）
- `index`：构建索引（替换原 `v-dialog`）

`SlActionSheet` 内部用 dynamic component 或 `v-if` 链根据 kind 渲染对应表单。
**这意味着 6 个原弹窗压缩到 1 个组件 + 6 个 slot/section**。

## 视觉系统

### 顶部工具条 `SlToolbar`

```
┌────────────────────────────────────────────────────────────────────┐
│ [🔍 仓库 ▾]  [全量扫描 ◯]   [⚡深度扫描]              │
│                                  ┌──────────────────────────────┐  │
│                                  │ [索引] [视窗] [流程] [报告]   │  │  ← 次操作组
│                                  └──────────────────────────────┘  │
│ ━━━━━━━━━━━━━━ 扫描中：src/core...   [取消]                       │  ← 仅扫描时
└────────────────────────────────────────────────────────────────────┘
```

### 主舞台 `SlSunburst`

```
┌──────────────────────────────────────────────────────────────┐
│                                                  🎨 ⚙ 🧠     │  ← 浮动 icon 组
│                                                              │
│                       ╭─────╮                                │
│                    ╭──┤旭日图├──╮                            │
│                    │  ╰─────╯  │                             │
│                    │  D3 SVG   │                             │
│                                                              │
│  ◯ src › core › auth.go                                      │  ← 面包屑（底部）
└──────────────────────────────────────────────────────────────┘
```

- 背景：`bg-0`，与页面一致
- 浮动 icon：圆形按钮，`bg-1` + 1px border-subtle，hover 时 `border-strong`
- 面包屑：底部 sticky，`bg-1/0.8`，分隔符用 `›`

### 文件类型分布 `SlFileTypeBar`

紧凑模式（默认）：

```
┌──────────────────────────────────────────────────────────────┐
│ 📊 文件类型分布  5 种    [详情 ▾]                              │
│ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━         │  ← 单条比例条
│ ●.go 45%   ●.js 23%   ●.md 12%   ●.json 10%   ●其他 10%      │
└──────────────────────────────────────────────────────────────┘
```

展开模式（点击展开）：在原 div 上扩展，**不是新 DOM**，CSS grid-template-rows 过渡

```
┌──────────────────────────────────────────────────────────────┐
│ 📊 文件类型分布  5 种    [收起 ▴]                              │
│ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━         │
│ ●.go 45%   ●.js 23%   ●.md 12%   ●.json 10%   ●其他 10%      │
│ ─────────────────────────────────────────────────────────── │
│                                                              │
│   ┌──────────┐    .go    234 个    ━━━━━━━━━━━━━━━ 45%      │
│   │   饼图   │    .js    122 个    ━━━━━━━━━━ 23%           │
│   │  (D3)    │    .md     58 个    ━━━━━ 12%                │
│   └──────────┘    .json   45 个    ━━━ 10%                  │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

### 节点详情 / 通用 Sheet

直接复用 spec 001 的 `MgNodeSheet` 样式与转场。`SlNodeSheet` 与 `SlActionSheet` 共享一个
`<sl-sheet-base>` 基础组件（或借鉴 MgNodeSheet 的 class 命名），保证：
- 宽度 480px / 100% 切换断点
- backdrop 半透明黑（无 backdrop-filter）
- ESC 关闭
- Teleport to body

## 数据契约

```typescript
// SlToolbar.vue
interface SlToolbarProps {
  repos: PathSuggestion[]
  selected: PathSuggestion | null
  fullScan: boolean
  scanning: boolean
  progress: ScanProgress | null
}
interface SlToolbarEmits {
  'update:selected': (v) => void
  'update:fullScan': (v: boolean) => void
  'scan': () => void
  'cancel-scan': () => void
  'open-sheet': (kind: SheetKind) => void
}

// SlSunburst.vue
interface SlSunburstProps {
  data: SunburstData | null
  palette: Palette
  colorMode: 'horizontal' | 'vertical'
  theme: GraphTheme
}
interface SlSunburstEmits {
  'select-node': (node: SunburstNode) => void
  'open-sheet': (kind: 'palette' | 'weight' | 'ai-ref') => void
  'breadcrumb-change': (path: string[]) => void
}

// SlActionSheet.vue
interface SlActionSheetProps {
  open: boolean
  kind: 'palette' | 'weight' | 'report' | 'architecture' | 'finder' | 'index' | null
  data: any  // 因 kind 而异
}
interface SlActionSheetEmits {
  'update:open': (v: boolean) => void
  'apply': (kind, payload) => void
}
```

## 关键流程

```
进入 /space/:localPath
       ↓
父 SpaceLens.vue
   ├─ 读取 query 参数、localStorage
   ├─ 加载 pathSuggestions
   └─ 把数据下发给各子组件

用户点击"深度扫描"
       ↓
SlToolbar emit 'scan'
父调用 IPC，更新 progress
进度通过 prop 反向流回 SlToolbar

用户点击旭日图扇区
       ↓
SlSunburst emit 'select-node'
父打开 SlNodeSheet
面包屑同步更新

用户点击 🎨 icon
       ↓
SlSunburst emit 'open-sheet' kind='palette'
父打开 SlActionSheet kind='palette'
sheet 内点击色卡 → emit 'apply' → 父更新 palette state
SlSunburst 收到新 palette prop → 重画 D3
```

## 迁移策略 v2：路由级双轨 + 用户流分片（activation gate）

### 失败回顾

上一版 plan 的"Phase B 删除整页 dialog/drawer/overlay → 业务函数掏空 + console.warn 占位"
策略，制造了一批"假按钮"和"undefined is not a function"；同时 SlToolbar/SlSheet 等子组件
拆开时父子状态契约没先冻结，导致 props/emits 接不上。这两条是直接导致用户**回退代码**的根因。

### 新策略三个铁律

1. **v1 文件全程不动**：`SpaceLens.vue` 是 legacy 兜底，整个迁移过程随时可一行代码切回
2. **状态契约 C1 前先冻结**：`useSpaceLens.js` composable 单例必须先 ship，所有 Sl* 子组件
   只从它读写状态，**禁止** 子组件互相 props 直连父级。父子状态散架问题从源头消解
3. **每个 Cut ship 完整可演示用户流**：永远不出现"假按钮"。未实现的入口一律渲染
   `SlEmptyState`，提供"在 v1 中打开此功能"逃生门 → 跳 `/space?ref=v2`，v1 自己显式打开
   对应弹窗

### Activation gate（三段对外）

```
Phase 0 (dev only)        Phase 1 (alpha)        Phase 2 (beta → GA)
  C1 ─→ C2 ─────────→  C3 ─→ C4 ──────────→  C5 ─→ C6 ─→ C7 ─→  C8
  路由 + 接 IPC          首次开放 "Try V2"      features 渐齐         默认 + v1 转 legacy
  仅 localStorage flag    banner: "v2 Alpha"     banner: "v2 Beta"
```

- **C3 = aha milestone**：首次让用户看见旭日图（D3 渲染 + hover + 面包屑），这是 v2 vs v1
  视觉差异最大的时刻
- **C3 前 v2 对用户隐身**：仅 `localStorage.SPACE_LENS_V2_DEV=true` 时显示路由入口
- **C3 起 v1 工具条出现 chip**：`✨ New SpaceLens preview available [Try V2 →]`，点击跳
  `/space-v2`，记 `localStorage.spacelens_v2_tried=true`
- **v2 内永远有 escape hatch**：顶部 `SlAlphaBanner` 右侧固定 "Switch back to v1" 链接

### Empty state 规约

每个未实现的入口都长这样：

```
┌─────────────────────────────────────────────────┐
│ 🚧 构建索引                                       │
│ 这个功能还在 v2 路线图里                          │
│ [ 在 v1 中打开此功能 →  /space?ref=v2 ]          │
└─────────────────────────────────────────────────┘
```

`SlEmptyState` props：`{ title, hint, deepLink, deepLinkLabel }`。

### Cut 时间线与对外可见度

| Cut | Ship 内容 | 对外开放 | Banner 文案 |
|---|---|---|---|
| **C1** | 路由 `/space-v2`、SpaceLensV2.vue 空壳、useSpaceLens 契约、SlEmptyState | dev flag 才显示 | "🔧 V2 Dev Preview" |
| **C2** | SlToolbar 接 IPC（仓库下拉 + 扫描按钮 + loading） | dev flag | 同上 |
| **C3** ⭐ | D3 旭日图、SlHoverBubble、SlBreadcrumb、SlFileTypeBar、SlAlphaBanner、v1 中 "Try V2" chip | **首次对外（alpha）** | "✨ SpaceLens v2 Alpha · Sunburst + navigation · [Send feedback] [Switch back]" |
| **C4** | zoom 钻取、面包屑同步、ESC 退栈 | alpha | "v2 Alpha · Navigation ready" |
| **C5** | SlNodeSheet（节点详情） | **beta** | "v2 Beta · Detail panel ready" |
| **C6** | SlActionSheet（palette + weight） | beta | "v2 Beta · Customization ready" |
| **C7** | SlActionSheet (report / architecture / index / finder) | **RC** | "v2 RC · Full feature parity" |
| **C8** | `/space` 默认 v2、v1 移 `/space-legacy`、banner 撤除 | **GA** | — |

### 状态契约（`useSpaceLens.js`，C1 前冻结）

```js
// 草案 — C1 ship 前最终定稿
export function useSpaceLens() {
  return {
    // —— 数据 ——
    repoPath: Ref<string>,         // 当前选中仓库 path
    repos: Ref<PathSuggestion[]>,  // 仓库下拉列表
    lensData: Ref<SunburstData|null>, // 旭日图数据
    fileTypeStats: Ref<FileTypeStat[]>,
    isScanning: Ref<boolean>,
    progress: Ref<{ percent, message, scanned, total } | null>,
    fullScan: Ref<boolean>,

    // —— 钻取栈 ——
    breadcrumb: Ref<{ name, path, depth }[]>,
    activeNode: Ref<SunburstNode|null>,

    // —— sheet 控制 ——
    activeSheet: Ref<'palette'|'weight'|'report'|'architecture'|'finder'|'index'|null>,
    sheetData: Ref<any>, // 因 kind 而异

    // —— 视觉偏好 ——
    palette: Ref<Palette>,
    colorMode: Ref<'horizontal'|'vertical'>,
    aiReferenceMode: Ref<boolean>,

    // —— 动作 ——
    loadRepos: () => Promise<void>,
    triggerScan: (opts) => Promise<void>,
    cancelScan: () => void,
    drillInto: (node) => void,
    drillUp: (depth) => void,
    openSheet: (kind, data?) => void,
    closeSheet: () => void,
    applyPalette: (palette) => void,

    // —— 持久化 ——
    loadPrefs: () => void,    // 从 localStorage 读 palette / colorMode / aiReferenceMode
    savePrefs: () => void,
  }
}
```

所有 Sl* 子组件**只读这个 composable**，禁止互传 props 描述业务状态。**例外**：父→子可
传纯展示参数（如 `loading` boolean）。

### 旧 `## 实施阶段` 已废弃

原 Phase A-F 实施顺序不再适用。新顺序见 [tasks.md](tasks.md) 的 C1-C8。

## 风险与权衡

| 风险 | 影响 | 缓解 |
|---|---|---|
| 6 个原 dialog/drawer 合并到 1 个 SlActionSheet | 组件膨胀，超 600 行 | 用 dynamic component 或子 slot，每个 kind 独立子文件 |
| 文件类型紧凑 → 展开过渡使用 `grid-template-rows` 在所有 WebKit 版本表现 | 可能某些版本不支持平滑过渡 | 用 `max-height` + `overflow: hidden` 备选方案 |
| 旭日图色板切换需要 D3 全量重画 | 切换时短暂闪 | 提前 prepare 新色板，在 rAF 内 fade-out → swap → fade-in |
| 全量扫描进度涉及 fm_http 推送 | 进度更新频率高，重渲染抖 | 父文件中节流，每 200ms 最多更新一次 |
| Vuetify v-breadcrumbs 行为差异 | 自写面包屑可能漏边界 | 详尽列举：单项、5+ 项折叠、点击中间、过长截断 |
| spec 001 与 002 并行开发的 D3 工具版本冲突 | 共享 `moduleGraphTheme.js` 可能被两边同时改 | 强制 spec 001 先合入 main，spec 002 基于其分支 |

## 决策记录

> ✅ 表示已与产品方拍板；下方决策为执行硬约束。

- [x] **保留"配色方案"功能，但从 dialog 改为 sheet 入口** —— 主舞台右上角 🎨 icon
  触发 `SlActionSheet kind='palette'`。色卡内容数据本身不变，仅样式 token 化。
  影响：T38 的 `SlSheetPalette` 子文件按计划落地。
- [x] **AI 参考开关移到主舞台浮动 icon** 🧠 —— 不再放在工具条；工具条更干净。
  开关状态保留持久化逻辑不变；icon 高亮表示开启。
  影响：T26 工具条**不**包含此开关；T33 SlSunburst 浮动 icon 组含此项。
- [x] **顶部 4 个次操作按钮保持直接暴露** —— ghost 风格 button 组，
  不合并为下拉菜单。用户高频使用，直接可见优先。
  影响：T26 工具条按原设计实现 4 个 ghost 按钮。
- [x] **旭日图主题切换瞬切** —— rAF 内重画，不做 fade 过渡动画。
  影响：T35 主题切换实现简化；不需要 `subscribeTheme` 的复杂过渡逻辑。
