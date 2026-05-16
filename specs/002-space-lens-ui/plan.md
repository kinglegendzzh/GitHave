# 技术方案：空间透镜 UIUX 重构

> **HOW**：把 SpaceLens.vue 从"Vuetify + 多色按钮 + 多 dialog 多 drawer"重构为
> "纯 token + 主辅按钮 + 统一 sheet"的沉浸式可视化页面。

**输入**：[spec.md](spec.md) + 已落地的 `specs/001-module-graphs-ui/`（共享 D3 色板与 sheet 模式）
**技术栈约束**：Electron 35 + Vue 3；保留 D3.js / MarkdownIt；**移除** Vuetify 在本文件的所有引用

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
  - `SpaceLens.vue`：**重写**为骨架 + 数据编排，行数目标 < 800
  - `components/SpaceLens/SlToolbar.vue`：**新建**，顶部工具条
  - `components/SpaceLens/SlSunburst.vue`：**新建**，主舞台容器（包裹 D3 旭日图）
  - `components/SpaceLens/SlFileTypeBar.vue`：**新建**，文件类型分布（紧凑 / 展开统一）
  - `components/SpaceLens/SlBreadcrumb.vue`：**新建**，面包屑导航
  - `components/SpaceLens/SlNodeSheet.vue`：**新建**，节点详情 sheet（参考 spec 001 的 MgNodeSheet）
  - `components/SpaceLens/SlActionSheet.vue`：**新建**，通用 sheet（配色 / 权重 / 报告等）
  - `components/SpaceLens/SlHoverBubble.vue`：**新建**，旭日图 hover 提示
  - `components/SpaceLens/SlEmptyState.vue`：**新建**，空状态卡
- [ ] 工具（`src/renderer/src/utils/`）：
  - 已抽出的旭日图 D3 渲染代码改为读 `moduleGraphTheme.js`（spec 001 落地）
  - 新建 `spaceLensPalette.js`：色卡数据持久化（如未抽过）
- [ ] 路由：**无变更**
- [ ] Go 后端：**无变更**

## 目录结构

```
src/renderer/src/
├── views3/
│   └── SpaceLens.vue                 ← 重写为骨架（< 800 行）
├── components/
│   ├── ModuleGraphs/                 ← spec 001 已建立
│   └── SpaceLens/                    ← 新建目录
│       ├── SlToolbar.vue
│       ├── SlSunburst.vue
│       ├── SlFileTypeBar.vue
│       ├── SlBreadcrumb.vue
│       ├── SlNodeSheet.vue
│       ├── SlActionSheet.vue
│       ├── SlHoverBubble.vue
│       └── SlEmptyState.vue
├── utils/
│   ├── moduleGraphTheme.js           ← spec 001 已建（共享）
│   └── spaceLensPalette.js           ← 新建（如不存在）
└── styles/
    └── tokens.css                    ← 已在 spec 001 T01 补充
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

## 实施阶段

1. **Phase A（前置依赖）**：等 spec 001 阶段 A + D 完成（D3 theme 工具已建）
2. **Phase B（骨架重写）**：父文件转 `<script setup>`，新骨架占位
3. **Phase C（次重组件落地）**：SlToolbar / SlFileTypeBar / SlBreadcrumb
4. **Phase D（主舞台落地）**：SlSunburst（嫁接现有 D3 代码）
5. **Phase E（Sheet 系统）**：SlNodeSheet / SlActionSheet（6 个 kind）
6. **Phase F（清理与回归）**：删除残留 v-* 引用，跑 lint，截图回归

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
