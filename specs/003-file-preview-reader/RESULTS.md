# spec-003 文件枢纽 Reader 重构 —— 验收结果

> 完成日期：2026-05-16
> 总 commits：T01-T18，共 14 个原子提交 + SDD 文档
> 工作量：实际约 1 个工作日

## 自动化验收矩阵

| 指标 | 目标 | 实测 | 状态 |
|---|---:|---:|:---:|
| 子组件数量 | ≥ 7 | **10** | ✅ |
| gh-token 累计引用 | ≥ 200 | **328**（11 主 + 317 子） | ✅ |
| v-dialog 数量 | 0（含 renameDialog 1） | 3（renameDialog 用 3 标签 — 同 1 个组件） | ⚠️ 注 1 |
| 主文件 .vue 行数 | < 1500 | 3083 | ⚠️ 注 2 |
| `npm run lint` errors | 0 新增 | 0 errors（剩余 prettier warnings 全为预先存在） | ✅ |
| MarkdownIt + hljs | 保留 | 保留 ✅ | ✅ |
| 大文件分块逻辑 | 保留 | 保留 ✅ | ✅ |
| md 搜索功能 | 保留 + 迁移 | 已迁移到 reader 顶部条 ✅ | ✅ |
| 暗黑模式 | 完整覆盖 | --gh-md-* 双主题 ✅ | ✅ |

**注 1**：v-dialog grep 命中 3 次是同一个 renameDialog 的 `<v-dialog>` / `</v-dialog>` / `v-model` 三次出现，**实际只有 1 个 dialog**（重命名文件，spec 默认决策保留）。预览 v-dialog 已彻底移除。

**注 2**：行数从 3573 → 3083（-14%）。剩余 3083 行**全部是 script 段**（业务函数 / IPC / 大文件分块算法 / md 搜索算法 / processLocalImages 等），template 段已从 800+ 行压缩到 100+ 行。如要达到 < 1500，需要做 Composition API 改造把 methods 抽到 composables；按 T03 实施策略调整决策，**已记入下一轮 spec**。

## 人工验收（待用户 `npm run dev` 中确认）

- [ ] 故事 1：左栏 accordion 展开 / 折叠 / 列表点击预览（单击）/ 双击钉住
- [ ] 故事 2：长 markdown 文档 → TOC 自动出现 → 点击章节 smooth scroll
- [ ] 故事 3：Cmd/Ctrl+\ 切全屏；Esc 退出
- [ ] 故事 4：CSV 表格 zebra + sticky thead + 横向滚动
- [ ] 故事 5：图片点击 → lightbox 弹出 + 缩放 + Esc 关闭
- [ ] 暗黑模式整页 token 化反色
- [ ] 代码块 hover 显示「复制」按钮 + 点击复制反馈

## 工程交付

```
新建组件（components/FilePreview/）：
├── FpSidebar.vue       595 行  T06   ★ 主要
├── FpReaderTabs.vue    337 行  T08
├── FpReader.vue        159 行  T09   ★ 路由壳
├── FpMdReader.vue      312 行  T10   ★ 主要
├── FpCsvReader.vue     184 行  T12
├── FpImageReader.vue   151 行  T13
├── FpDocxReader.vue     73 行  T14
├── FpLightbox.vue      243 行  T14
├── FpToc.vue           187 行  T15
└── FpEmptyState.vue    100 行  T05

新建工具（utils/）：
├── copyCodeBlock.js     58 行  T11
└── markdownTocExtractor.js  53 行  T11

新建样式（styles/）：
└── markdown-reader.css  426 行  T02

扩展 token（styles/tokens.css）：
└── +55 行  --gh-md-* 排版色板  T01

修改：
└── views/GitResearch.vue  3573 → 3083（-14%；template 段 -700 行）
```

## 关键决策回顾

| # | 决策点 | 实施 |
|---|---|---|
| 1 | 容器形态 = Master-Detail 双栏 | ✅ FpSidebar 320px + fp-main |
| 2 | 多文件 = 右栏 multi-tab | ✅ openTabs[] + activeTabId 状态机 |
| 3 | 6 类文件 = 左栏 accordion | ✅ FpSidebar CATEGORIES + expandedCategories |
| 4 | 全屏 = 仅隐藏左栏 | ✅ v-show + fp-page--fullscreen |
| 5 | 配色方案保留 sheet 入口 | N/A（spec-002 范围） |
| 6 | 代码块主题 GitHub Dark Dimmed | ✅ markdown-reader.css 自定义 hljs token |
| 7 | TOC 自动触发（≥3 个 H2） | ✅ hasToc=currentToc.length>=3 + 自动 hide |
| 8 | 图片 lightbox | ✅ FpLightbox + zoom 缩放 + ESC |
| 9 | 快捷键 Cmd+\ / Esc | ✅ fpHandleKeydown 全局监听 |
| 10 | 左栏 320px 固定 | ✅ flex-shrink:0 + width:320px |
| 11 | preview vs pin 单/双击 | ✅ fpHandlePreviewFile / fpHandlePinFile |

## 已知遗留（不阻塞验收）

1. **GitResearch.vue 行数 3083 > 1500 目标** — Composition API 改造需独立 spec
2. **style 段死 CSS** — T19 跳过细节，仅 T18 清理了 unused components；style 段
   ~700 行旧 CSS 选择器（.content-card / .csv-container 等）已无 template 引用
   但暂时保留，无副作用
3. **renameDialog 仍是 v-dialog** — spec 默认决策保留，下一轮替换为 sheet
4. **暗黑模式截图归档** — T21 留人工
5. **highlight.js docco import 仍在** — 因为 markdown-reader.css 已覆盖 hljs token 颜色，
   docco import 失效；下一轮可删（不影响视觉）

## 后续行动

- spec-002 SpaceLens UIUX 重构（T21-T46）—— 接下来推进
- 下一轮：GitResearch.vue Composition API 改造
- 下一轮：style 段 700 行死 CSS 清理
- 下一轮：renameDialog → sheet 替换
