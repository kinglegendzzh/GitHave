# 规范：控制台模块 UIUX 重构

> **WHAT / WHY**：把"控制台"从右下角 1200px v-dialog 弹窗，重塑为
> VS Code Terminal 风格的底部可折叠 panel，配合按 level/source/全文搜索
> 三维过滤 + 紧凑单行 + 虚拟滚动 + hover 展开。

## 一句话描述

让需要观察 Electron 主进程 / BotGo / FlashMemory 日志的开发者，**在不打断
代码阅读节奏的情况下随时拉起底部 panel** 实时追日志，并通过紧凑信息密度
+ 三维过滤快速定位问题。

## 背景与动机

### 当前现状

页面文件 [`LogConsole.vue`](../../src/renderer/src/components/LogConsole.vue)（879 行）：

- **形态**：`<v-dialog max-width="1200" content-class="log-console-dialog">` 位于
  右下角的浮动弹窗
- **3 服务类型**：Electron-Core / BotGo-Core / FlashMemory-Core
- **当前过滤**：仅按服务 chip 多选过滤
- **分页**：默认 50 条/页，自写分页控件
- **关闭逻辑**：close 按钮 + minimize 按钮（隐藏到状态栏）
- **样式**：Vuetify 默认 + 一些自定义 CSS

### 痛点

1. **弹窗形态打断节奏**：每次查日志必须打开/关闭，遮挡主内容
2. **分页破坏实时性**：要看最新日志得切到末页，看历史得回到首页
3. **过滤维度不足**：只能按服务分，看错误日志要肉眼扫
4. **信息密度低**：每条日志卡片化，10 条就占满一屏
5. **零设计语言**：与 QuickStartTimeline / FileBrowser 等已重构页风格脱节

### 业务驱动

- 开发期日志面板是**最高频功能**之一，体验直接关联调试效率
- 与 spec-001/002/003 已建立的设计语言形成统一
- 作为"全屏沉浸 + 可呼出底部 panel"的实践，为后续可能新增的
  "调试控制台 / 输出面板"建立交互模板

### 范围

**包含**：

- 整页 LogConsole.vue 从 v-dialog 重写为 VS Code Terminal 风格底部 panel
- 高度可调（拖动 / 最大化 / 最小化三态）+ localStorage 缓存高度
- 三维过滤：服务 chip 多选 / level chip 多选 / 全文搜索实时 filter
- 紧凑单行布局：`time | level | source | message` 一行 hover 展开
- 虚拟滚动（vue-virtual-scroller）替代分页
- 内存中保留最近 N 条（默认 5000），超出自动 drop 最旧
- 暗黑模式完整覆盖
- 全屏快捷键 `Ctrl/Cmd+`` 切换

**不包含**：

- 不改后端 IPC 推送日志的逻辑（保留现有 `window.electron.logListeners.*`）
- 不实现日志持久化（关闭应用即丢失）
- 不实现"按时间范围"过滤（决策项 2 用户没选）
- 不实现日志导出
- 不做正则匹配模式（默认 substring 匹配）

## 用户故事

### 故事 1：实时追日志

**作为** 调试某个 IPC 调用的工程师
**我想** 在不离开当前文件浏览的情况下随时看到日志流
**以便** 用 1s 而非 5s 切换上下文

**步骤**：
1. 在任意页面（文件枢纽 / 代码视窗等）按 `Ctrl/Cmd+`` 
2. 底部 30vh 高度 panel 滑入（200ms）
3. 日志实时滚动到底部（除非用户上滑暂停了 follow）
4. 再按 `Ctrl/Cmd+`` 或顶部 [×] 关闭

### 故事 2：定位错误

**作为** 用户报"刚才点了导入按钮报错"
**我想** 快速看到最近的 error 级别日志
**以便** 不必滚 10000 条全部日志

**步骤**：
1. 拉起 panel
2. 顶部 level chip 多选只勾 [error]
3. 列表瞬时只剩 error 日志
4. hover 某条 → 展开看完整 stack
5. 看完取消勾选恢复全部

### 故事 3：搜索某关键字

**作为** 排查"端口 19151 connection refused"
**我想** 用关键字检索日志
**以便** 不必逐条肉眼扫

**步骤**：
1. 顶部搜索框输入 `19151`
2. 列表实时 filter（不需要 Enter）
3. 高亮匹配字符
4. 清空搜索框恢复全部

### 故事 4：调高 panel 看更多

**作为** 长时间排查复杂问题
**我想** 让 panel 占更多屏幕
**以便** 一次看到更多上下文

**步骤**：
1. 拖动 panel 顶部 4px 分隔条向上
2. 鼠标停留区域显示 `↕` 指示
3. 释放时高度被 `localStorage.setItem('gh.console.height', value)` 缓存
4. 双击分隔条重置默认 30vh
5. 点 [⛶] 全屏切到 100vh
6. 再点 [⛶] 恢复

### 故事 5：高吞吐稳定

**作为** 启动后 5 分钟产生了 8000 条日志的用户
**我想** UI 仍流畅响应
**以便** 不会因为日志面板拖累整个 app

**步骤**：
1. 日志数 > 阈值（5000）后自动 drop 最旧的
2. 虚拟滚动只渲染可见 ±10 条 DOM
3. 内存占用稳定（不会无限增长）

## 验收标准

### 视觉

- [ ] v-dialog 数量 = 0（彻底改为 fixed 定位 panel）
- [ ] 整页硬编码 hex / rgb 颜色 = 0
- [ ] 暗黑模式所有元素正确反色
- [ ] gh-token 引用 ≥ 80
- [ ] level 配色：info=text-3 / warn=warning / error=error / debug=brand
- [ ] hover 行整体高亮 bg-2

### 交互

- [ ] `Ctrl/Cmd+`` 全局快捷键切换 panel 开关
- [ ] 顶部 4px 分隔条拖动调高度，光标 `row-resize`
- [ ] 双击分隔条重置默认（30vh）
- [ ] [⛶] 按钮切全屏（30vh ↔ 100vh）
- [ ] [×] 关闭
- [ ] 服务 chip 多选 / level chip 多选过滤实时生效
- [ ] 搜索框输入实时 filter（无 Enter）
- [ ] 关键字高亮（`<mark>`）
- [ ] hover 某行 → 展开多行 stack trace（如果有）
- [ ] 点击行 → toggle 永久展开（再点收起）
- [ ] 自动滚动到底部；用户上滑后停留，新日志出现时显示"↓ 跳到最新"浮动按钮

### 工程

- [ ] LogConsole.vue 转 `<script setup>` + Composition API
- [ ] 行数 < 600（当前 879）
- [ ] 使用 `vue-virtual-scroller` 虚拟滚动（项目已装）
- [ ] 内存保留最近 5000 条（可配置）
- [ ] 暴露 prop `maxLogs` 给父组件调
- [ ] `npm run lint` 0 errors

### 性能

- [ ] 持续接收 100 条/秒日志时 UI 60fps
- [ ] 高度 resize 时不卡顿（节流 60fps）
- [ ] panel 关闭时虚拟滚动 unobserve，CPU 接近 0

### 兼容性

- [ ] 现有 IPC `window.electron.logListeners.*` 调用不变
- [ ] MainLayout 中的 `<LogConsole v-model="show">` 接入方式向后兼容（增量加入快捷键 / 高度 prop）
- [ ] `selectedLogTypes` / `selectedServices` 等过滤状态保留

## 边界情况

- **panel 拖到 < 80px 高度** → 自动收到 80px（防误操作隐藏）
- **拖超过 viewport 85%** → 触发全屏态（自动设 isFullscreen=true）
- **日志暴增（> 1000 条/秒）** → 自动暂停 UI 更新，显示"已堆积 N 条，点击应用"
- **关闭 panel 时仍接收日志** → 后台累积，重开时显示积累的所有
- **搜索 keyword 无匹配** → 空态卡 "无匹配日志"
- **服务全部取消勾选** → 视为"全选"（防止用户误清空全部 filter 后空白）
- **跨日志类型搜索** → 搜索匹配 message + source + level + time 字段
- **跨平台快捷键** → macOS `Cmd+`` / Win/Linux `Ctrl+``

## 非目标

- **不**实现日志导出（用户可手动选择文本复制）
- **不**做正则匹配（默认 substring）
- **不**做"按 time range 过滤"（决策项 2 未选）
- **不**做"自动追加错误标记""错误统计"等高级分析
- **不**改后端 IPC 推送频率 / 缓冲策略
- **不**做移动端适配

## 度量

| 指标 | 当前 | 目标 |
|---|---:|---:|
| LogConsole.vue 行数 | 879 | < 600 |
| v-dialog 数量 | 1 | 0 |
| gh-* token 引用 | ? | ≥ 80 |
| 过滤维度 | 1 (按服务) | 3 (服务 + level + 全文) |
| 日志容量 | 分页 50/页 | 虚拟滚动 5000 条 |
| 信息密度 | 卡片化 | 紧凑单行 |
| 快捷键 | 无 | Ctrl/Cmd+`` |

**成功信号**：开发者主观评价"和 VS Code Terminal 同等顺手"
**失败信号**：拉起 panel 仍要等几百 ms / 8000 条后卡顿 / 全文搜索无响应

## 相关材料

- 标杆：[VS Code Terminal](https://code.visualstudio.com/docs/terminal/basics) 的 panel 形态
- 标杆：[`FileBrowser.vue`](../../src/renderer/src/views3/FileBrowser.vue) 的 fb-* 命名 + 信息密度
- 设计令牌：[`tokens.css`](../../src/renderer/src/styles/tokens.css)
- 共享 sheet 模式：[`MgNodeSheet.vue`](../../src/renderer/src/components/ModuleGraphs/MgNodeSheet.vue)
- 现有 IPC：`window.electron.logListeners.*`（保留不变）
