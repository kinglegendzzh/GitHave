# 任务分解：文件枢纽 Reader 重构

> **DO**：22 个原子任务，按 spec → plan 拆解。每完成一个 commit 一次。

**输入**：[spec.md](spec.md) + [plan.md](plan.md)

## 约定

- 编号 `T<num>`，本 spec 从 T01 开始（独立编号）
- 完成后勾 `[x]` + commit hash
- UI 任务必须 `npm run lint` 通过（不计预先存在的 unused-vars）
- 每阶段结束截图比对前后效果归档 `specs/003-file-preview-reader/screenshots/`

## 进度图

```
A: tokens + md css ─→ B: 骨架 ─→ C: 左栏 + tabs ─→ D: 4 reader ─→ E: TOC + lightbox ─→ F: 清理
   T01-T02            T03-T04   T05-T08             T09-T14         T15-T17               T18-T22
```

---

## 阶段 A：tokens + markdown 主题（0.5 人天）

- [x] **T01** [`cc8bcf8`]：tokens.css 追加 --gh-md-* 排版色板
- [x] **T02** [`37722a5`]：markdown-reader.css 主题样式
- [x] **T03** [`cc1101e`]：追加 reader tab 系统状态层（增量策略）
- [x] **T05** [`3de251a`]：10 个子组件 stub
- [x] **T06** [`6e43823`]：FpSidebar 实现
- [x] **T08+T09** [`55ffdc8`]：FpReaderTabs + FpReader 路由壳
- [x] **T10+T11** [`fc17f35`]：FpMdReader + utils
- [x] **T12+T13+T14** [`914b161`]：FpCsvReader + FpImageReader + FpLightbox
- [x] **T15** [`8f09313`]：FpToc 浮动目录
- [x] **T16** [`28e8d12`]：接通主文件 template + 子组件 import + methods
- [x] **T18** [`2c169ef`]：清理 unused imports/components
- [x] **T20+T22** [本提交]：自动化验收 RESULTS.md + 文档追加战术沉淀
- [ ] **T04**（合并到 T16，无独立 commit）
- [ ] **T07**（合并到 T16，FpSidebar 接通在父文件 import + template）
- [ ] **T17** [⏸ 待人工]：跑过 5 个用户故事的功能 / 截图验收
- [ ] **T19** [⏸ 留下轮]：style 段 700 行死 CSS 清理
- [ ] **T21** [⏸ 待人工]：暗黑模式逐项截图归档

---
原 task 文本：
- [ ] **T01-orig**：[设计] 在 [`styles/tokens.css`](../../src/renderer/src/styles/tokens.css)
  追加 `--gh-md-*` markdown 排版 token（body/leading/width/h1-h6 阶层/code-bg/code-text），
  light + dark 双主题覆写。

- [ ] **T02**：[设计] 新建 [`styles/markdown-reader.css`](../../src/renderer/src/styles/markdown-reader.css)
  完整 markdown 主题样式：
  - `.fp-md` 容器（70ch / Geist Sans / 1.7 line-height）
  - h1-h6 阶层 + margin
  - 行内 code + fenced code 块（GitHub Dark Dimmed token 化）
  - blockquote 2px brand-muted 条 + brand-subtle 底
  - table zebra + sticky thead
  - img 居中 + shadow + zoom-in cursor
  - 链接 brand 色 + hover 下划线
  - 列表（ul/ol）正确缩进
  - 暗黑模式完整覆写

---

## 阶段 B：父骨架重写（1.0 人天）

- [ ] **T03**：[实现] [`views/GitResearch.vue`](../../src/renderer/src/views/GitResearch.vue)
  从 Options API 转 `<script setup>`：
  - 删 `export default { data() { return {...} }, methods: {...} }` 包裹
  - 全部 data 字段转 `ref()` / `reactive({...})`
  - methods 转顶层 `const fn = () => {...}` / `async function`
  - 删 `this.` 引用，改直接变量
  - lint --fix 处理缩进
  - **不改 UI**，仅语法转换，功能等价

- [ ] **T04**：[实现] 在 GitResearch.vue 添加新状态 + 骨架占位：
  - 新增 `openTabs / activeTabId / sidebarSearchQuery / expandedCategories`
  - 新增 `categorizedFiles` computed（基于现有各类 files ref 派生）
  - 删除原 `<v-tabs>` `<v-dialog>` `<v-card>` 整片 template
  - 新骨架：
    ```html
    <div class="fp-page">
      <FpSidebar />
      <main class="fp-main">
        <FpReaderTabs />
        <FpReader />
      </main>
    </div>
    ```
  - 5 个子组件先用 `<!-- TODO -->` 占位
  - 添加 `.fp-page` 基础 flex 布局

---

## 阶段 C：左栏 + tab 条（1.5 人天）

- [ ] **T05**：[实现] 建 `components/FilePreview/` 目录 + 9 个 stub 组件
  （FpSidebar / FpReaderTabs / FpReader / FpMdReader / FpCsvReader /
  FpImageReader / FpDocxReader / FpToc / FpEmptyState / FpLightbox），
  每个含完整 defineProps + defineEmits + stub template + 警告样式。

- [ ] **T06**：[实现] [`FpSidebar.vue`](../../src/renderer/src/components/FilePreview/FpSidebar.vue)
  完整实现：
  - 顶部 56px：搜索框 + （可选）类型 chip 多选
  - 主体：6 个 accordion section
  - 每行 36px：图标 + 名称 + 修改时间（mono small）+ tags chip
  - hover bg-2 / active brand-subtle
  - 行尾 [⋯] dropdown menu（外部打开 / 重命名 / 删除）
  - 单击 emit 'preview-file'，双击 / Enter emit 'pin-file'
  - 行数预算 < 500

- [ ] **T07**：[实现] GitResearch.vue 接入 FpSidebar：
  - 把 `categorizedFiles` / state / handlers 下发
  - emit 处理函数对接现有 IPC（previewFile / openFile / showRenameDialog / remove*File）
  - 验证：选项 5 个 tab 切换 → 左栏点文件 → 进 preview 流程（reader 暂无）

- [ ] **T08**：[实现] [`FpReaderTabs.vue`](../../src/renderer/src/components/FilePreview/FpReaderTabs.vue)
  完整实现：
  - 32px 高 + bg-1 + 底 border-subtle
  - tab：图标 + 文件名（preview 斜体）+ × hover 显示
  - active 上 2px brand 条 + bg-0 + text-1
  - inactive bg-1 + text-3 + hover bg-2
  - 横向 overflow-x + 边缘渐隐
  - 右侧 [⛶] 全屏 + [TOC ▾] 按钮（TOC 后续 T15 接通）
  - 行数预算 < 350

---

## 阶段 D：4 种 Reader（2.5 人天）

- [ ] **T09**：[实现] [`FpReader.vue`](../../src/renderer/src/components/FilePreview/FpReader.vue)
  路由壳：
  - 空状态 → 渲染 FpEmptyState
  - 有 tab → 按 `tab.file.type` 用 `<KeepAlive max="8">` + dynamic `<component :is="">`
    分发到具体 reader
  - 监听 toggle-fullscreen / open-external 转发到父
  - 行数预算 < 200

- [ ] **T10**：[实现] [`FpMdReader.vue`](../../src/renderer/src/components/FilePreview/FpMdReader.vue)
  markdown 渲染主体：
  - 引入 markdown-reader.css（仅本组件 import）
  - MarkdownIt 配置复用现有（保留 hljs 高亮）
  - 渲染 `<div class="fp-md" v-html="renderedHtml" />`
  - mounted 后：
    · 注入代码块复制按钮（utils/copyCodeBlock.js）
    · 抽出 TOC（utils/markdownTocExtractor.js）
    · 暴露 toc / activeId 给父
  - 暴露 md 搜索栏（保留现有 mdSearch* 逻辑，迁移到 reader 顶部条）
  - 大文件分块：保留现有 mdCurrentChunk / mdTotalChunks
  - 行数预算 < 550

- [ ] **T11**：[实现] [`utils/copyCodeBlock.js`](../../src/renderer/src/utils/copyCodeBlock.js)
  + [`utils/markdownTocExtractor.js`](../../src/renderer/src/utils/markdownTocExtractor.js)：
  - copyCodeBlock：mounted 后给所有 `<pre>` 注入 `.copy-btn`，点击 navigator.clipboard.writeText
  - tocExtractor：querySelectorAll('h1,h2,h3')，输出 `{ id, text, level }` 数组；
    自动给每个 h 加 id（slug）
  - 各 < 80 行

- [ ] **T12**：[实现] [`FpCsvReader.vue`](../../src/renderer/src/components/FilePreview/FpCsvReader.vue)
  CSV 渲染：
  - 顶部条：N 列 × M 行 chip + 大文件提示
  - 表格 zebra + sticky thead + 横向滚动
  - 单元格 ellipsis + title tooltip
  - 行数预算 < 300

- [ ] **T13**：[实现] [`FpImageReader.vue`](../../src/renderer/src/components/FilePreview/FpImageReader.vue)
  图片渲染 + lightbox：
  - 居中 + max 80% reader 高度 + shadow-md
  - hover zoom-in cursor，点击 → 打开 lightbox
  - 错误状态：损坏图标 + 重试 + 在外部打开
  - 行数预算 < 200

- [ ] **T14**：[实现] [`FpLightbox.vue`](../../src/renderer/src/components/FilePreview/FpLightbox.vue)
  +  [`FpDocxReader.vue`](../../src/renderer/src/components/FilePreview/FpDocxReader.vue)
  +  [`FpEmptyState.vue`](../../src/renderer/src/components/FilePreview/FpEmptyState.vue)：
  - Lightbox：Teleport to body + 半透明黑 + img max 90vw/90vh + Esc 关闭 + +/- 缩放
  - Docx：占位卡 "暂不支持预览" + "在外部打开" 按钮
  - EmptyState：插画 SVG + 引导文字 + 键盘提示
  - 各 < 200 行

---

## 阶段 E：TOC + 工具 + reader 接通（1.0 人天）

- [ ] **T15**：[实现] [`FpToc.vue`](../../src/renderer/src/components/FilePreview/FpToc.vue)：
  - 240px 浮动 panel + bg-1 + shadow-lg
  - h1-h3 分级缩进
  - 当前章节 brand-subtle 高亮（基于 IntersectionObserver scroll-spy）
  - 点击 smooth scroll + 关闭面板
  - 行数预算 < 200

- [ ] **T16**：[实现] GitResearch.vue 接入所有 reader：
  - openTabs / activeTabId 状态机
  - preview-file 替换 preview tab 逻辑
  - pin-file 升级 tab 永久态
  - close-tab 焦点跳转
  - 单击 tab vs 双击 tab 行为
  - 全屏切换 + 快捷键（Cmd+\ / Esc）
  - TOC 状态联动

- [ ] **T17**：[验证] 跑完 spec.md 主要用户故事：
  - 故事 1 多文件浏览（单击 / 双击 / × 关闭）
  - 故事 2 长文档 + TOC 跳转
  - 故事 3 全屏切换
  - 故事 4 CSV 表格
  - 故事 5 图片 lightbox

---

## 阶段 F：清理 + 验收 + 文档（0.5 人天）

- [ ] **T18**：[清理] GitResearch.vue 删除所有 v-dialog / v-tabs / v-list-item 残留
  + 删除 fetchAllReports / previewFile 等业务函数中已无用的过渡代码。
  目标：主文件 < 1500 行。

- [ ] **T19**：[清理] 删除 GitResearch.vue style 段死 CSS（原 .markdown-container /
  .csv-container / .image-container 等迁移到子组件后留下的浮云）。
  目标：style 段 < 200 行（仅保留 .fp-page 容器）。

- [ ] **T20**：[验证] 自动化验收：
  - grep v-dialog / v-tabs / v-list-item = 0（除 v-icon 等保留项）
  - grep 硬编码 hex = 0（除 hljs 内置主题）
  - 主文件行数 < 1500
  - 子组件 ≥ 7
  - gh-token 累计 ≥ 200
  - `npm run lint` 0 个新增 error

- [ ] **T21**：[验证] 暗黑模式逐项检查（截图归档）：
  - 左栏 / tab 条 / reader 容器
  - markdown body / 标题 / 代码块 / 引用 / 表格 / 图片
  - TOC 浮层 / lightbox / empty state

- [ ] **T22**：[文档] 在 `docs/uiux_modernization_experience.md` 追加
  「五、文件枢纽 Reader 重构（spec-003）」段落，沉淀：
  - Master-Detail + 多 tab 设计模式
  - markdown 主题化方法论
  - TOC scroll-spy + 代码块复制按钮等微交互
  - 与 spec-001 sheet 模式的对比

---

## 执行指令模板

```
@specs/003-file-preview-reader/spec.md
@specs/003-file-preview-reader/plan.md
@specs/003-file-preview-reader/tasks.md

执行 T01-T02（阶段 A：tokens + markdown 主题）。
每个任务完成后单独 commit。
不要跳过验证步骤。
完成后报告：哪些任务完成、有无超出 plan.md 的改动。
```
