# 技术方案：控制台 panel 重构

> **HOW**：把 LogConsole.vue 从 v-dialog 弹窗重写为 VS Code Terminal 风格
> 底部可折叠 panel + 三维过滤 + 虚拟滚动。

**输入**：[spec.md](spec.md) + brainstorming 4 项核心决策

## 整体方案

### 思路

LogConsole 重构的复杂度在 3 处：
1. **容器形态切换**：v-dialog → fixed 定位的底部 panel，需重做高度状态机
2. **过滤维度扩展**：1 → 3（服务 + level + 全文），需要 3 个 computed 串联
3. **虚拟滚动**：分页 → 5000 条内存缓冲 + 可见区域 DOM 渲染

策略：保留所有现有 IPC / data ref，仅重写 template + 添加新过滤 state，**零回归后端逻辑**。

### 受影响的层

- [ ] 主进程：**无变更**
- [ ] preload：**无变更**
- [ ] 渲染层：
  - `components/LogConsole.vue`：**重写**，行数目标 < 600
  - `components/MainLayout.vue`：加全局快捷键监听 + 把 `<LogConsole>` 移到 v-app 末尾固定挂载
- [ ] 工具：**新建** `utils/logFilter.js`（提取过滤逻辑便于测试）

## 目录结构

```
src/renderer/src/
├── components/
│   ├── LogConsole.vue           ← 重写（< 600 行）
│   └── MainLayout.vue           ← 加快捷键 + 接入方式微调
├── utils/
│   └── logFilter.js             ← 新建：filter / search / level match
└── styles/
    └── tokens.css               ← 新增 --gh-console-* 高度令牌（可选）
```

## 核心状态

```typescript
interface ConsoleState {
  // 显隐 & 形态
  show: boolean              // v-model from parent
  isFullscreen: boolean      // 30vh ↔ 100vh
  panelHeight: number        // 像素（< 100vh，> 80px）

  // 过滤
  selectedServices: Set<'system' | 'childProcess'>
  selectedLevels: Set<'info' | 'warn' | 'error' | 'debug'>
  searchQuery: string

  // 日志缓冲
  logs: LogEntry[]           // 最近 N 条（默认 5000）
  maxLogs: number            // 容量上限
  expandedRows: Set<string>  // 永久展开的行 id（hover 不算）
  hoveredRow: string | null  // 临时 hover 展开
  followTail: boolean        // 自动滚到底（默认 true，用户上滑后变 false）
}

interface LogEntry {
  id: string                 // uuid
  time: number               // timestamp
  level: 'info' | 'warn' | 'error' | 'debug'
  source: string             // 'Electron-Core' | 'BotGo-Core' | 'FlashMemory-Core'
  service: 'system' | 'childProcess'
  message: string            // 主消息（单行）
  detail?: string            // 多行 stack（hover/click 展开）
}
```

## 视觉系统

### 整体布局

```
┌─────────────────────────────────────────────────────────────┐
│ 主应用 navbar                                                │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│   主内容区（路由 view）                                       │
│                                                              │
│                                                              │
├──── 4px 拖拽分隔条（cursor: row-resize）─────────────────────┤
│ 控制台                          [Electron][BotGo][FM] [×]    │ ← header
│ [info][warn][error][debug]  🔍 搜索  📡 监听中  🗑 清空 ⛶    │ ← toolbar
├─────────────────────────────────────────────────────────────┤
│ 14:32:01  INFO  Electron-Core  应用启动成功                  │
│ 14:32:01  INFO  BotGo-Core      监听端口 19151               │
│ 14:32:02  ERROR Electron-Core  连接 5566 失败  ▶            │ ← 可展开
│ 14:32:02  WARN  FlashMemory     索引未就绪                   │
│ ...（virtual scroll）                                        │
└─────────────────────────────────────────────────────────────┘
```

### Header（24px）

```
[控制台]  服务 chips  spacer  [⛶][×]
```

- 高度 28px
- 标题 + 服务 chips 多选（点击 toggle）
- 右侧工具按钮：[⛶] 全屏切换、[×] 关闭

### Toolbar（36px）

```
[info][warn][error][debug]  [搜索框  ⌕]    监听状态    [清空]
```

- level chips（4 个）多选
- 搜索框：bg-2 + 14px 输入框
- 监听状态：监听中 → 绿点；已停止 → 灰点
- [清空] 按钮：清空所有日志

### Log List（虚拟滚动）

每行紧凑单行格式：
```
[时间 mono] [LEVEL chip] [source] [message...]                    [▶ 展开]
```

- 行高 24px（紧凑）
- 字体：mono 字体（time / source）+ sans 字体（message）
- level chip 颜色：
  - INFO  灰 (text-3)
  - WARN  黄 (warning)
  - ERROR 红 (error)
  - DEBUG 蓝 (brand)
- 关键字高亮：`<mark>` 用 warning-subtle 背景
- 单行 nowrap + ellipsis；hover 时整行展开多行（绝对定位 popover）
- 点击 ▶ 永久展开（高度自适应）
- 展开后显示 detail（stack trace）

### 分隔条 + 高度状态机

- 顶部 4px 横线 `bg-border` + cursor row-resize
- mousedown → mousemove 实时更新 panelHeight
- mouseup → `localStorage.setItem('gh.console.height', value)` 缓存
- 双击分隔条重置 30vh
- 拖到 < 80px 自动收到 80px
- 拖到 > 85vh 触发 isFullscreen=true 切到 100vh

### 全屏模式

- 整个 panel 占 100vh，覆盖在主应用前
- 顶部除了 [⛶] 切回外加一个 [⏷] 收到最小化

## 过滤管线（logFilter.js）

```js
// utils/logFilter.js
export function filterLogs(logs, { services, levels, query }) {
  const q = query.trim().toLowerCase()
  return logs.filter(log => {
    if (services.size && !services.has(log.service)) return false
    if (levels.size && !levels.has(log.level)) return false
    if (q && !logMatchesQuery(log, q)) return false
    return true
  })
}

function logMatchesQuery(log, q) {
  return (
    log.message.toLowerCase().includes(q) ||
    log.source.toLowerCase().includes(q) ||
    log.level.includes(q) ||
    formatTime(log.time).includes(q)
  )
}

export function highlightQuery(text, query) {
  if (!query) return text
  // 简单 substring 标记，避免正则注入
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx < 0) return text
  return (
    escapeHtml(text.slice(0, idx)) +
    `<mark>${escapeHtml(text.slice(idx, idx + query.length))}</mark>` +
    escapeHtml(text.slice(idx + query.length))
  )
}
```

## 虚拟滚动

复用项目已装的 `vue-virtual-scroller`（GitResearch 当前也在用，但 spec-003 已移除）。
新版直接 import：

```vue
<RecycleScroller
  :items="filteredLogs"
  :item-size="24"
  key-field="id"
  class="gh-console__list"
  @scroll="onScroll"
>
  <template #default="{ item: log }">
    <LogRow :log="log" :query="searchQuery" :expanded="..." />
  </template>
</RecycleScroller>
```

`onScroll` 检测是否在底部，控制 `followTail` 状态：
- 用户滚到底部 → followTail = true
- 用户上滑 > 100px → followTail = false
- 新日志推入时如果 followTail=true 自动 `scrollToBottom()`
- followTail=false 时显示"↓ 跳到最新（+N 条）"浮动按钮

## 高度状态机

```js
const HEIGHT_KEY = 'gh.console.height'
const DEFAULT_HEIGHT = window.innerHeight * 0.30
const MIN_HEIGHT = 80

const panelHeight = ref(loadCachedHeight())
const isFullscreen = ref(false)

function effectiveHeight() {
  if (!show.value) return 0
  if (isFullscreen.value) return window.innerHeight
  return panelHeight.value
}
```

resize 节流：

```js
let rafId = 0
function onResize(e) {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    const next = Math.max(MIN_HEIGHT, window.innerHeight - e.clientY)
    if (next > window.innerHeight * 0.85) {
      isFullscreen.value = true
    } else {
      panelHeight.value = next
    }
  })
}
```

## 关键流程

```
1. 应用启动
   ↓
   MainLayout mounted
   ↓ 注册 document keydown listener
   ↓ 监听 Ctrl/Cmd+` 切换 show

2. 用户按 Ctrl+`
   ↓
   show.value = !show.value
   ↓ panel 滑入 / 滑出（200ms transform）

3. 接收日志（现有 IPC）
   ↓
   window.electron.logListeners.*(callback)
   ↓ callback 推入 logs 数组
   ↓ logs.length > maxLogs 时 splice 最旧
   ↓ followTail=true 时 scrollToBottom

4. 用户过滤
   ↓
   chip 多选 / 输入搜索
   ↓ computed filteredLogs 重新计算
   ↓ RecycleScroller 自动 diff 重渲染

5. 用户拖动分隔条
   ↓
   mousedown → 节流 rAF 更新 panelHeight
   ↓ mouseup → localStorage 持久化
```

## 实施阶段

1. **Phase A**：tokens + logFilter utils（0.3 人天）
2. **Phase B**：LogConsole.vue 重写（1.5 人天）
3. **Phase C**：MainLayout 集成 + 快捷键（0.3 人天）
4. **Phase D**：清理 + 验收 + 文档（0.4 人天）

总 ≈ 2.5 人天

## 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 现有 logListeners 数据结构与新 LogEntry 不匹配 | 中 | 在 callback 内做适配映射，不改后端 |
| vue-virtual-scroller 在动态高度行（展开 stack）时跳变 | 中 | 限制展开仅 hover popover 不改行高；点击展开走 sticky popover |
| Ctrl+` 与终端快捷键冲突（仅 macOS Terminal.app） | 低 | 仅在 v-app 内捕获，不影响外部 |
| 全屏切换瞬间布局抖动 | 低 | transform 用 height transition 200ms |
| 5000 条 log 切换过滤时 computed 重算开销 | 低 | computed 是 lazy + diff，实测 < 16ms |

## 决策记录

> ✅ 已与产品方拍板。

- [x] **容器形态 = 底部可折叠 panel**（VS Code Terminal 风格）
- [x] **过滤维度** = 服务 chip + level chip + **全文搜索**（不含时间范围）
- [x] **日志行 = 紧凑单行** + hover 展开 stack（不卡片化、不段落多行）
- [x] **高吞吐 = 虚拟滚动**（替代分页）
- [x] 默认高度 30vh + localStorage 缓存
- [x] 全屏阈值：拖到 > 85vh 自动切全屏
- [x] 最小高度 80px（防误操作隐藏）
- [x] 内存上限 5000 条（FIFO drop 最旧）
- [x] 快捷键 Ctrl/Cmd+` 全局切换
- [x] 关键字高亮 = `<mark>` 包裹（substring 匹配，不支持正则）
