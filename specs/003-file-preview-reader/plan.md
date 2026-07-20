# 技术方案：文件枢纽 Reader 重构

> **HOW**：把 GitResearch.vue 从"6 tab + v-dialog 弹窗预览"重写为
> "Master-Detail 双栏 + 多 tab + 沉浸式 reader + 主题化 markdown"。

**输入**：[spec.md](spec.md) + 前置 `/grill-me` 用户决策（4 项核心 + 11 项默认）

**技术栈约束**：Electron 35 + Vue 3 `<script setup>` + Vuetify 3（保留但仅作图标
fallback / 复杂组件）+ Ant Design Vue（保留 a-button）+ MarkdownIt + highlight.js

## 整体方案

### 思路

GitResearch.vue 的复杂度集中在 3 方面：
1. **数据**：6 个文件类型独立 fetch，每类有自己的 list / pagination / search
2. **预览**：md / csv / image / docx 4 种 reader，各有独立状态（mdSearch / csvHeaders 等）
3. **操作**：previewFile / openFile / renameFile / removeFile 跨多个 IPC

重构策略：
1. **状态层**：所有 6 类文件 list 统一为 `categorizedFiles: Record<CategoryKey, File[]>`，
   accordion 展开 / 折叠状态用 `expandedCategories: Set<CategoryKey>`
2. **Tab 状态**：新增 `openTabs: Tab[]` 数组 + `activeTabId` ref；`Tab` 含 `id / file /
   isPreview / readerState`
3. **Reader 子组件**：每种文件类型一个 reader 组件，按 file.type 用 dynamic
   `<component :is="">` 切换；KeepAlive 保留每个 tab 的滚动 / 搜索状态
4. **视觉系统**：完全脱离 Vuetify v-dialog / v-list-item / v-tabs 默认样式，
   自写 token 化版本，markdown 走 `styles/markdown-reader.css` 新文件

### 受影响的层

- [ ] 主进程（`src/main/`）：**无变更**
- [ ] 预加载（`src/preload/`）：**无变更**
- [ ] 渲染层（`src/renderer/src/views/`）：
  - `GitResearch.vue`：**重写**为骨架 + 数据编排，目标 < 1500 行
- [ ] 新建子组件（`src/renderer/src/components/FilePreview/`）：
  - `FpSidebar.vue` —— 左栏（搜索 + 6 accordion）
  - `FpReaderTabs.vue` —— 右栏顶部 tab 条
  - `FpReader.vue` —— reader 路由壳（按 type 分发到具体子 reader）
  - `FpMdReader.vue` —— markdown 渲染（含 TOC 触发）
  - `FpCsvReader.vue` —— CSV 表格
  - `FpImageReader.vue` —— 图片 + lightbox
  - `FpDocxReader.vue` —— docx 占位（不支持提示）
  - `FpToc.vue` —— 浮动目录树
  - `FpEmptyState.vue` —— reader 空状态
  - `FpLightbox.vue` —— 图片放大浮层（可复用）
- [ ] 工具（`src/renderer/src/utils/`）：
  - `markdownTocExtractor.js` —— 从 markdown HTML 提取 H1-H3 树
  - `copyCodeBlock.js` —— 代码块右上角"复制"按钮注入
- [ ] 样式（`src/renderer/src/styles/`）：
  - `markdown-reader.css` —— 新文件，完整 markdown 排版主题
  - 引入 `highlight.js/styles/github-dark.css` + `github.css`（替代 docco）
- [ ] 设计令牌（`src/renderer/src/styles/tokens.css`）：
  - 补充 `--gh-md-*` 排版相关 token（行宽 / 行高 / 阶层 ratio 等）

## 目录结构

```
src/renderer/src/
├── views/
│   └── GitResearch.vue                ← 重写为骨架（< 1500 行）
├── components/
│   └── FilePreview/                   ← 新目录
│       ├── FpSidebar.vue              T03-T04
│       ├── FpReaderTabs.vue           T05-T06
│       ├── FpReader.vue               T07
│       ├── FpMdReader.vue             T08-T09
│       ├── FpCsvReader.vue            T10
│       ├── FpImageReader.vue          T11
│       ├── FpDocxReader.vue           T12
│       ├── FpToc.vue                  T13
│       ├── FpEmptyState.vue           T14
│       └── FpLightbox.vue             T11 子模块
├── utils/
│   ├── markdownTocExtractor.js        T13
│   └── copyCodeBlock.js               T09
└── styles/
    ├── markdown-reader.css            T02 新建
    └── tokens.css                     T01 扩展
```

## 核心数据模型

```typescript
interface FileEntry {
  path: string
  name: string
  type: 'md' | 'csv' | 'png' | 'jpg' | 'jpeg' | 'docx' | string
  modifiedTime: number
  tags?: string[]
  main_tags?: string[]
  category: CategoryKey
}

type CategoryKey =
  | 'codeReport' | 'commitAnalysis' | 'commitDetails'
  | 'contributionChart' | 'activityHeatmap' | 'weeklyReport'

interface ReaderTab {
  id: string                    // uuid，与 file.path 不同避免同名冲突
  file: FileEntry
  isPreview: boolean            // 单击=true（替换），双击=false（钉住）
  readerState?: any             // 各 reader 内部状态（如 md scroll / csv sort）
}

interface SidebarState {
  searchQuery: string
  selectedCategoryFilter?: CategoryKey  // 单选过滤
  expandedCategories: Set<CategoryKey>
}

interface ReaderViewState {
  isFullscreen: boolean
  tocOpen: boolean
}
```

## 子组件契约

### FpSidebar.vue

```typescript
interface Props {
  categorizedFiles: Record<CategoryKey, FileEntry[]>
  expandedCategories: Set<CategoryKey>
  activeFile: FileEntry | null
  searchQuery: string
  loading: Record<CategoryKey, boolean>
}
interface Emits {
  'update:searchQuery': (v: string) => void
  'update:expandedCategories': (set: Set<CategoryKey>) => void
  'preview-file': (file: FileEntry) => void       // 单击
  'pin-file': (file: FileEntry) => void           // 双击 / Enter
  'rename-file': (file: FileEntry) => void
  'remove-file': (file: FileEntry) => void
  'open-external': (file: FileEntry) => void
  'refresh-category': (cat: CategoryKey) => void
}
```

### FpReaderTabs.vue

```typescript
interface Props {
  tabs: ReaderTab[]
  activeTabId: string | null
}
interface Emits {
  'update:activeTabId': (id: string) => void
  'close-tab': (id: string) => void
  'pin-tab': (id: string) => void                  // 双击 tab 钉住
}
```

### FpReader.vue（路由壳）

```typescript
interface Props {
  tab: ReaderTab | null      // null 时显示空状态
  isFullscreen: boolean
}
interface Emits {
  'toggle-fullscreen': () => void
  'open-external': (file: FileEntry) => void
}
// 内部 dynamic <component :is="readerByType[tab.file.type]"> 分发
```

### FpMdReader.vue

```typescript
interface Props {
  file: FileEntry
  content: string                       // 已经 IPC 取回的原文
  loading: boolean
}
interface Emits {
  'request-content': (file: FileEntry) => void
}
// 内部：
// - 解析 markdown → html
// - 抽 TOC（H1-H3）
// - 注入代码块复制按钮
// - 暴露 toc / 当前章节 给父
```

### FpCsvReader.vue / FpImageReader.vue / FpDocxReader.vue

类似契约，各自维护 type-specific state（csvData / lightboxOpen / docx 占位）。

### FpToc.vue

```typescript
interface Props {
  open: boolean
  toc: { id: string; text: string; level: 1|2|3 }[]
  activeId: string | null
}
interface Emits {
  'update:open': (v: boolean) => void
  'jump-to': (id: string) => void
}
```

### FpEmptyState.vue / FpLightbox.vue —— 简单 props，从略

## 视觉系统

### 整体布局

```
┌────────────────────────────────────────────────────────────┐
│ 文件枢纽 navbar （v-toolbar 保留，含 [刷新] 按钮）           │
├──────────────┬─────────────────────────────────────────────┤
│ 320px        │ FpReader 主区                                │
│ FpSidebar    │ ┌─tab 条─────────────────────────────────┐  │
│              │ │ [用户手册 ×][API ×]+              ⛶TOC│  │
│              │ ├──────────────────────────────────────┤  │
│ ▼分组        │ │  reader 主体（按 type 分发）        │  │
│  📄 file 1   │ │                                       │  │
│  📄 file 2 ▶ │ │  Markdown / CSV / Image / Docx        │  │
│              │ │                                       │  │
│ ▶分组2 (3)   │ └──────────────────────────────────────┘  │
└──────────────┴─────────────────────────────────────────────┘
```

全屏模式（左栏折叠）：

```
┌────────────────────────────────────────────────────────────┐
│ 文件枢纽 navbar （仍保留，决策 2）                            │
├────────────────────────────────────────────────────────────┤
│ ┌─tab 条─────────────────────────────────────────────────┐│
│ │ [用户手册 ×][API ×]+                       ⛶折叠 TOC▾│ │
│ ├────────────────────────────────────────────────────────┤│
│ │  reader 主体占满                                      │ │
└─└────────────────────────────────────────────────────────┘┘
```

### FpSidebar 设计

参考 [MgToolbar](../../src/renderer/src/components/ModuleGraphs/MgToolbar.vue) +
[VS Code Explorer]：

- 320px 固定宽 + `bg-1` 背景 + 右边 1px border-subtle 分隔
- 顶部 56px：搜索输入框 `bg-2` + 类型 chip 多选条（保留现有 selectedFileTypes 逻辑）
- 主体 accordion：6 个 section，每个 header 32px 含 [展开箭头] [图标] [名称] [计数 chip]
- accordion 展开时显示文件列表：每行 36px，hover bg-2，active(=tab) brand-subtle
- 行尾 [⋯] 按钮 hover 显示，触发 dropdown menu（在外部打开 / 重命名 / 删除）

### FpReaderTabs 设计

VS Code 同款：

- 高度 32px + `bg-1` 背景 + 底部 1px border-subtle
- tab 内：图标 + 名称 (preview 模式斜体) + × 按钮（hover 显示）
- active tab `bg-0` + 上方 2px brand-muted bar + 名称 text-1
- inactive tab `bg-1` + 名称 text-3 + hover `bg-2`
- 横向 overflow scroll-x（无 wrap），边缘渐隐
- 右侧 [+] 按钮 disabled（仅占位，未来快速打开）
- 最右侧 [⛶] 全屏 + [TOC ▾]

### FpMdReader 视觉细节（markdown-reader.css）

参考 GitHub / Linear / Stripe 文档：

```css
.fp-md {
  font-family: var(--gh-font-sans);
  font-size: var(--gh-md-body, 16px);
  line-height: var(--gh-md-leading, 1.7);
  max-width: var(--gh-md-width, 70ch);
  margin: 0 auto;
  padding: 32px 24px 64px;
}

.fp-md h1 { font-size: clamp(1.75rem, 3vw, 2.4rem); margin-top: 36px; ... }
.fp-md h2 { font-size: 1.875rem; margin-top: 32px; ... border-bottom: ... }
.fp-md h3 { font-size: 1.5rem; ... }
/* H4-H6 1.25× ratio */

.fp-md code:not(pre code) {
  font-family: var(--gh-font-mono);
  background: var(--gh-bg-2);
  padding: 2px 6px;
  border-radius: var(--gh-radius-sm);
}

.fp-md pre {
  background: var(--gh-md-code-bg);  /* dark 主题色 */
  padding: 16px;
  border-radius: var(--gh-radius-md);
  overflow-x: auto;
  position: relative;
}

.fp-md pre .copy-btn {
  position: absolute; top: 8px; right: 8px;
  opacity: 0; transition: opacity 200ms;
}
.fp-md pre:hover .copy-btn { opacity: 1; }

.fp-md blockquote {
  border-left: 2px solid var(--gh-brand-muted);  /* 注：spec-001 禁忌是 >=4px，2px OK */
  background: var(--gh-brand-subtle);
  padding: 12px 16px;
  margin: 16px 0;
}

.fp-md table {
  border-collapse: collapse;
  width: 100%;
  margin: 16px 0;
}
.fp-md thead { position: sticky; top: 0; background: var(--gh-bg-2); }
.fp-md tbody tr:nth-child(even) { background: var(--gh-bg-1); }

.fp-md img {
  display: block;
  margin: 24px auto;
  max-width: 100%;
  box-shadow: var(--gh-shadow-md);
  cursor: zoom-in;
}
```

### FpToc 设计

```
┌──────────────────────┐
│ 目录          [×]     │
├──────────────────────┤
│  一、概述              │
│  二、认证       ◀ 当前│
│    认证方式            │
│    Token              │
│  三、端点列表          │
└──────────────────────┘
```

- 240px 宽，固定右上角，浮在 reader 上方
- `bg-1` + shadow-lg + radius-md
- 当前章节 highlight `bg-brand-subtle` + brand 字色
- 滚动文档时 IntersectionObserver 触发 active 切换
- 点击章节 smooth scroll + 关闭 TOC（移动端体验更好）

## 关键流程

```
进入 /report
       ↓
父 GitResearch.vue
   ├─ 加载所有 6 类文件 list（保留现有 fetchAllReports / 各类 fetch*Files API）
   ├─ 初始化 openTabs = [], activeTabId = null
   └─ 把 categorizedFiles + 状态下发给 FpSidebar / FpReaderTabs / FpReader

用户单击 FpSidebar 列表项 file
       ↓
FpSidebar emit 'preview-file' file
父：
  - 找 openTabs 中 isPreview=true 的 tab → 替换为新 file（同一 tab）
  - 没有 → 新建 tab { isPreview: true }
  - activeTabId = newTab.id
  - 触发 IPC 拉 file content（如未缓存）

用户双击文件 / Enter
       ↓
emit 'pin-file' file
父：
  - 当前 preview tab 升级为永久 tab（isPreview=false）
  - 创建新 preview tab 以备下次替换

用户点 tab × 关闭
       ↓
emit 'close-tab' id
父：openTabs 移除；若是 active，焦点跳右侧 tab

用户点 ⛶ 全屏
       ↓
FpReader emit 'toggle-fullscreen'
父：isFullscreen 反转，左栏 width 200ms 过渡为 0

用户点 TOC 章节
       ↓
FpToc emit 'jump-to' id
父：document.getElementById(id).scrollIntoView({ behavior: 'smooth' })
```

## Markdown 主题化

### tokens.css 扩展（T01）

```css
:root {
  /* === MARKDOWN READER === */
  --gh-md-body: 16px;
  --gh-md-leading: 1.7;
  --gh-md-width: 70ch;
  --gh-md-h1: clamp(1.75rem, 3vw, 2.4rem);
  --gh-md-h2: 1.875rem;
  --gh-md-h3: 1.5rem;
  --gh-md-h4: 1.25rem;
  --gh-md-h5: 1.1rem;
  --gh-md-h6: 1rem;
  --gh-md-code-bg: oklch(97% 0.005 250);     /* 浅灰 */
  --gh-md-code-text: oklch(20% 0.01 250);
}

[data-theme="dark"], .v-theme--dark {
  --gh-md-code-bg: oklch(14% 0.008 250);     /* 极深 */
  --gh-md-code-text: oklch(85% 0.005 250);
  --gh-md-leading: 1.75;
}
```

### highlight.js 主题切换（T08）

```js
// 动态 import 两个主题，根据 data-theme 切换 link 启用状态
// 或者直接复用项目 markdown.css，在 dark 模式下覆写
```

最简方案：在 markdown-reader.css 中**手写** github-dark + github-light token
适配版（避免引入两个 hljs theme 文件 + 切换逻辑）。

## 实施阶段

```
A. tokens 与 markdown 主题   T01-T02   (0.5d)
B. 父骨架重写                T03-T04   (1.0d)
C. 左栏 + tab 条             T05-T08   (1.5d)
D. Reader 子组件             T09-T14   (2.5d)
E. TOC + lightbox + 工具    T15-T17   (1.0d)
F. 清理 + 验收 + 文档        T18-T22   (0.5d)

总计：~7 人天
```

## 风险与权衡

| 风险 | 影响 | 缓解 |
|---|---|---|
| GitResearch.vue 3573 行业务逻辑复杂，重写引入回归 | 高 | 父文件保留所有 IPC / data 函数；仅 template + state 重写，分阶段提交 |
| MarkdownIt 配置与 hljs 主题切换可能冲突 | 中 | T08 先在独立 fp-md 容器内验证，不动 :deep(.markdown-content) 兜底 |
| 6 类文件 list 当前各自维护 ref，统一到 categorizedFiles 改动大 | 中 | 保留所有原 ref；在父级加 computed 派生 categorizedFiles，不改 fetch 逻辑 |
| recycle-scroller 在新 FpSidebar 内可能需要重新配置 | 低 | 单 accordion section 内文件数通常 < 100，先用普通 v-for；超过 50 项再上虚拟列表 |
| 全屏 transform 动画在大 tab 列表下可能卡 | 低 | will-change: transform；动画时长 200ms，不长不短 |
| KeepAlive 多 reader tab 内存占用 | 低 | 默认 max=8 tab；超过自动 LRU 卸载 |

## 决策记录

> 已与产品方拍板（前置 grill-me 对话），为执行硬约束。

- [x] **容器形态 = Master-Detail 双栏** —— 左 320px + 右剩余
- [x] **多文件 = 右栏内多 tab**（VS Code 风格，本 session 内有效，无持久化）
- [x] **6 文件类型 = 左栏 accordion 分组**（非顶部 tab，非 spotlight 浑成）
- [x] **全屏 = 仅隐藏左栏**（保留主应用 navbar / sidebar / tabs）
- [x] **Markdown 排版完整升级**：字体 / 字号阶层 / 代码块 / TOC / 表格 / 图片
- [x] **代码块主题** = GitHub Dark Dimmed (dark) / GitHub Light (light)
- [x] **TOC** = 自动触发（H2 ≥ 3 个）+ 右上角 240px 浮动面板 + scroll-spy
- [x] **图片 lightbox** = 点击放大 + Esc / 点击外部关闭
- [x] **快捷键** = Cmd/Ctrl+\ 切全屏；Esc 退出全屏
- [x] **左栏宽度** = 320px 固定（不可拖拽，< 1024px 改 dropdown）
- [x] **列表项交互** = 单击=preview tab 替换；双击/Enter=钉住永久 tab
