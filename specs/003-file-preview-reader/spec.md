# 规范：文件枢纽 Reader 重构

> **WHAT / WHY**：把"文件枢纽"从"列表 + 98% 模态弹窗预览"重塑为
> "Master-Detail 双栏 + 多 tab + 沉浸式 reader"，并系统性提升 Markdown 排版美学。

## 一句话描述

让查看 AI 生成报告 / CSV 数据 / 图片资产的开发者，**在一个 VS Code 风格的双栏 +
多 tab 界面**里连续切阅多个文件，告别"点一个文件就把页面盖死"的弹窗体验。

## 背景与动机

### 当前现状

页面文件 [`src/renderer/src/views/GitResearch.vue`](../../src/renderer/src/views/GitResearch.vue)（3573 行）：

- **预览容器是 `v-dialog max-width:98%`**：几乎全屏的 Vuetify 模态弹窗，每打开一个
  文件就把列表完全遮挡，关掉才能选下一个
- **6 个文件类型 tab**（代码分析报告 / 提交分析 / 提交明细 / 贡献榜 / 热力图 /
  仓库报刊）—— 互斥切换，看不到全貌
- **Markdown 排版用 hljs `docco` 主题**：浅蓝代码块、默认字体、行高 1.6、无行宽
  cap、无 TOC，长文档阅读吃力
- **无快捷键 / 无沉浸模式**：用户在多文件浏览场景需要反复点开关闭

### 业务驱动

- 用户在文件枢纽**主要消费 AI 生成的中长文档**（代码分析报告 / 仓库报刊周报 /
  架构分析），是高频阅读场景
- 文件枢纽是 GitHave 的输出沉淀页，**视觉品质直接关联用户对 AI 产出的信任度**
- 与 spec-001 已建立的 sheet 模式（MgNodeSheet）形成对比——同样的 80%+ 信息密度
  场景，弹窗模式 vs Master-Detail 双栏，后者明显更专业

### 范围

**包含**：

- 整个 GitResearch.vue 主视图从"6 tab 切换 + dialog"重写为"Master-Detail 双栏"
- 左栏 320px 固定，含搜索框 + 6 类 accordion 分组
- 右栏多 tab（VS Code 风格）+ reader 主体 + 浮动 TOC + 全屏切换
- Markdown 排版完整重写：字体 / 字号阶层 / 行宽 / 代码块 / 引用 / 表格 / 图片
- 代码块主题从 hljs docco → GitHub Dark / Dark Dimmed
- 图片支持 lightbox 点击放大
- 表格 zebra + sticky thead + 横向滚动
- 暗黑模式完整覆盖

**不包含**：

- 不改后端 IPC（previewFile / openFile / showRenameDialog / 各类 fetch*Files API 保持不变）
- 不改 MarkdownIt 配置（链接 / 表格 / 图片处理规则保持，仅升级 hljs 主题 + 包裹样式）
- 不改大文件分块逻辑（mdTotalChunks / mdCurrentChunk 保留）
- 不改 md 搜索高亮逻辑（搜索算法保留，仅迁移工具条位置到 reader 顶部）
- 不持久化 reader tabs（仅 session 内有效；刷新页面从空状态开始）
- 不实现"文件类型筛选"的复杂逻辑（保留现有 selectedFileTypes 多选 chip 模式，但放到搜索框旁）
- 不做移动端适配（桌面 Electron 应用，最小窗口 1024×720）

## 用户故事

### 故事 1：浏览多个 AI 报告

**作为** 检查本周 AI 分析输出的工程师
**我想** 在不离开列表的前提下连续切阅多个 markdown 报告
**以便** 快速横向对比、不被弹窗中断节奏

**步骤**：
1. 进入 `/report`，看到左栏 6 个 accordion 分组（当前活跃分组默认展开）
2. 单击 `用户手册.md` → 右栏出现一个**预览 tab**（文件名斜体表示 preview 模式）
3. 单击 `API.md` → 同一 preview tab 被**替换**（VS Code 同款交互）
4. 双击 `architecture.md` → tab 钉住（文件名正体），同时 API.md 钉住为永久 tab
5. 一共 3 个 tab 并排可见，可任意切换、关闭、横向滚动

### 故事 2：阅读长文档（含代码块 + 章节）

**作为** 阅读完整代码分析报告（5000 字 + 多代码块）的用户
**我想** 借助 TOC 快速跳到关心的章节，代码块视觉清晰可复制
**以便** 不被默认排版的杂乱拖累

**步骤**：
1. 打开 `code-analysis-report-2024.md`
2. 文档含 ≥3 个 H2 → 右上角自动出现 `TOC ▾` 按钮
3. 点 TOC → 右侧滑出 240px 浮动面板，显示 H1-H3 层级树
4. 滚动文档时 TOC 当前章节自动高亮
5. 代码块右上角 hover 出现「复制」按钮，主题是 GitHub Dark
6. 引用块左侧 2px brand-muted 条 + 浅 brand-subtle 底色
7. 表格 zebra 行 + 表头 sticky，超 200 行底部出现"全部 X 行已展示"

### 故事 3：沉浸式专注阅读

**作为** 需要专注阅读 30 分钟周报的用户
**我想** 一键隐藏列表 / 全屏 reader
**以便** 视觉聚焦不被分类、tab 等元素分散注意力

**步骤**：
1. 在 reader 顶部点 `⛶ 全屏` 按钮，或按 `Cmd+\` / `Ctrl+\`
2. 左栏 320px 列表瞬时折叠（200ms transform 过渡），reader 占满整个文件枢纽视图
3. 主应用 navbar / tabs / sidebar 全部保留（决策项 2 仅隐藏左栏）
4. 顶部多 tab 仍可见，可继续切换文件
5. 按 `Esc` 或再点同一按钮恢复

### 故事 4：CSV 数据浏览

**作为** 查看周统计 CSV 的用户
**我想** 数据表格清晰可读、表头粘性、超大行数有提示
**以便** 不必下载到 Excel 才能看

**步骤**：
1. 单击 `weekly-stats.csv` → reader 切到 CSV 视图
2. 顶部条显示 N 列 × M 行 + 大文件提示（若 > 1000 行）
3. 表格 zebra 行（bg-1 隔行）+ sticky thead + 横向滚动条
4. 单元格内容长 → 单行 + ellipsis；hover 显示 tooltip 完整文本

### 故事 5：图片资产预览

**作为** 查看贡献榜图片 / 热力图的用户
**我想** 图片居中、shadow、点击放大
**以便** 看清细节

**步骤**：
1. 单击 `commits-heatmap-202403.png` → reader 切到图片视图
2. 图片居中显示，最大 80% reader 高度，shadow-md
3. 点击图片 → lightbox 全屏放大，再次点击 / Esc 关闭
4. lightbox 支持 +/- 缩放、ESC 退出

## 验收标准

### 视觉一致性

- [ ] 整页 `v-dialog` 数量 = 0（包括预览 dialog、重命名 dialog 都改 sheet）
- [ ] 整页 `<v-tabs>` 主类型切换替换为左栏 accordion
- [ ] 整页硬编码 hex 颜色 = 0（含 markdown 内联 style）
- [ ] 暗黑模式切换后，reader 内 markdown / 代码块 / 表格 / 图片 lightbox 全部正确反色
- [ ] 代码块主题：light 模式 `github-light`，dark 模式 `github-dark-dimmed`
- [ ] gh-token 引用累计 ≥ 200（当前 6）

### 交互

- [ ] 单击列表项 → 替换当前 preview tab（≤ 100ms 响应）
- [ ] 双击列表项 / Enter 键 → 钉住为永久 tab
- [ ] × 关 tab → 焦点跳右侧 tab（最后一个关 → reader 显示空状态）
- [ ] 多 tab 横向滚动（>5 个时）
- [ ] `Cmd/Ctrl+\` 切换全屏；`Esc` 退出全屏
- [ ] TOC 文档 ≥3 个 H2 时自动出现按钮；点击 240px 面板滑入
- [ ] 滚动文档时 TOC 当前章节自动高亮（scroll-spy）
- [ ] 代码块 hover → 右上角出现「复制」按钮；点击 ✓ 反馈
- [ ] 图片点击 → lightbox；Esc 关闭

### 工程

- [ ] GitResearch.vue 转 `<script setup>` + Composition API
- [ ] 主文件行数 < 1500（当前 3573 行，目标拆出 ≥ 7 子组件）
- [ ] 至少 7 个新子组件（FpSidebar / FpReaderTabs / FpMdReader / FpCsvReader /
      FpImageReader / FpToc / FpEmptyState）
- [ ] `npm run lint` 通过（不计预先存在的 unused-vars）

### 性能

- [ ] 左栏 accordion 展开 / 折叠无白屏抖动
- [ ] 切 tab ≤ 100ms 切换（v-show + KeepAlive 保持 reader 状态）
- [ ] 大文件分块逻辑保留（>500KB 自动分块）
- [ ] TOC scroll-spy 用 IntersectionObserver，不轮询

### 兼容性

- [ ] 路由 `/report` 保持不变
- [ ] 现有 IPC 调用全部保留（previewFile / openFile / renameFile / removeXFile /
      fetch*Files / processLocalImages 等）
- [ ] MarkdownIt 配置不动，仅 hljs theme 切换
- [ ] localStorage 现有字段不变

## 边界情况

- **空仓库 / 无文件** → 左栏显示空状态卡 + 右栏显示插画"暂无文件"
- **某分类无文件** → accordion 标题旁显示 `0`，展开后空状态文案
- **文件加载失败** → reader 内显示错误卡 + 重试按钮 + 在外部打开按钮
- **不支持的文件类型**（如 docx）→ reader 显示"暂不支持预览，请在外部打开"+ 按钮
- **markdown 文件无 H2** → TOC 按钮不出现
- **图片加载失败** → 显示损坏图标 + 在外部打开按钮
- **CSV 解析失败** → 显示原始文本（fallback 到 textarea readonly）
- **多 tab > 10 个** → 横向滚动条 + 渐隐边缘
- **同一文件已在 tab 中** → 点击切到该 tab，不重复打开
- **重命名当前打开的文件** → tab 标题同步更新；如果重命名 tab 不在 active 则同步标题
- **删除当前打开的文件** → 关该 tab，焦点跳右侧

## 非目标

- **不**做 markdown 编辑（reader = 只读）
- **不**做 git diff 视图（已在 spec 之外的 /diff/viewer）
- **不**实现文件搜索（除了左栏顶部的按文件名 filter）
- **不**做 PDF 预览（如有 PDF 走"在外部打开"）
- **不**做 reader 内画图 / 标注
- **不**做导出 PDF / 打印
- **不**做云同步 / 跨设备

## 度量

| 指标 | 当前 | 目标 |
|---|---:|---:|
| 主文件行数 | 3573 | < 1500 |
| 模态弹窗数 | 2 (preview + rename) | 0 |
| gh-* token 引用 | 6 | ≥ 200 |
| 子组件数 | 0 | ≥ 7 |
| 预览触发到内容可见 | 弹窗动画 ~300ms | tab 切换 ≤ 100ms |
| 长文档导航 | 需手动滚动 | TOC scroll-spy |

**成功信号**：用户主观评价"和代码视窗 / 快速开始一个味道，并且阅读体验更好"
**失败信号**：仍出现 dialog 截断 / hljs docco 浅蓝代码块 / 无 TOC / 字体杂乱

## 相关材料

- 标杆：[`QuickStartTimeline.vue`](../../src/renderer/src/views3/QuickStartTimeline.vue)
- 标杆：[`FileBrowser.vue`](../../src/renderer/src/views3/FileBrowser.vue)
- spec-001 sheet 模式：[`MgNodeSheet.vue`](../../src/renderer/src/components/ModuleGraphs/MgNodeSheet.vue)
  （本 spec 不用 sheet，但 close/esc/动画借鉴）
- 设计 brief 来源：本 spec 前置 `/grill-me /brainstorming` 4 轮对话
- 设计令牌：[`tokens.css`](../../src/renderer/src/styles/tokens.css)
- 当前 markdown 样式：[`styles/markdown.css`](../../src/renderer/src/styles/markdown.css)
