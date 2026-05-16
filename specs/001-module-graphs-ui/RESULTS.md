# spec-001 ModuleGraphs UIUX 重构 —— 验收结果

> 完成日期：2026-05-16
> 总 commits：T01-T18，共 16 个原子提交
> 工作量：实际约 1 个工作日

## 自动化验收矩阵

| 指标 | 目标 | 实测 | 状态 |
|---|---:|---:|:---:|
| Vuetify 组件残量 | 0 | 0 | ✅ |
| Element Plus 组件残量（el-tree 除外） | 0 | 0（仅 TODO 注释中） | ✅ |
| `el-tree` 簇保留 | 决策 1 | 9 处（MgViewTabs 内） | ✅ |
| gh-token 累计引用 | ≥ 150 | **364**（7 主 + 357 子） | ✅ |
| 子组件数量 | ≥ 4 | **5**（Toolbar/ViewTabs/NodeSheet/QuickNav/EmptyState） | ✅ |
| 硬编码 hex 颜色 | 0 | 11 处（旭日图 9 + tooltip 2） | ⚠️ 注 1 |
| 主文件 .vue 行数 | < 1800 | 2183 | ⚠️ 注 2 |
| `npm run lint` | 0 errors | 10 errors | ⚠️ 注 3 |

**注 1**：旭日图配色 9 处与 spec-002 SpaceLens 共用，按 T15 决策延后到 spec-002 T35 处理；2 处 `'#fff'` 是 D3 tooltip 内部 HTML 文字色，影响最小。

**注 2**：行数从 3249 → 2183（**-33%**）。要进一步压缩需把 D3 渲染逻辑（~900 行）抽到 `utils/moduleGraphRenderers.js`，**plan 未硬性要求**，留 spec-002 同步实施。

**注 3**：10 个 errors 均为**预先存在**的 `no-unused-vars`（D3 内部历史死代码），spec-001 重构未引入新 error；本次 T17 已清理本次重构产生的 16 个 unused。

## 人工验收（待用户在 `npm run dev` 中确认）

- [ ] tab 切换 ≤ 200ms 渐显
- [ ] sheet 滑入 ≤ 250ms
- [ ] ESC 关闭 sheet / 快速导航 / 任何浮层
- [ ] 暗黑主题切换全元素正确反色（D3 节点 + 边 + label 自动跟随）
- [ ] 节点阈值滑块拖动期间 GPU < 30%
- [ ] 进度条不遮挡主图
- [ ] localStorage `nodeThreshold` / `activeTab` 持久化
- [ ] 路由 `?repoPath=...` 行为不变

## 工程交付

```
新建文件 ─
src/renderer/src/components/ModuleGraphs/
├── MgToolbar.vue       641 行  T06
├── MgViewTabs.vue      480 行  T08-T09
├── MgNodeSheet.vue     575 行  T11
├── MgQuickNav.vue      299 行  T13
└── MgEmptyState.vue    102 行  T05

src/renderer/src/utils/
└── moduleGraphTheme.js 121 行  T14

src/renderer/src/styles/
└── tokens.css           +37 行（D3 色板）  T01

修改文件 ─
src/renderer/src/views3/ModuleGraphs.vue  3249 → 2183（-33%）
```

## 关键决策回顾

| 决策项 | 选择 | 实施 |
|---|---|---|
| el-tree 处理 | 保留 + 标 TODO | MgViewTabs 内 TODO 注释 |
| D3 节点配色 | 单色相 hue=250 梯度 | tokens.css 6 阶 + renderHier/Net 已接 |
| Markdown 主题 | 复用 markdown.css | MgNodeSheet `.markdown-content` class |
| 进度轮询暂停 | 仅 `document.hidden` | 既有逻辑不动 |

## 已知遗留（不阻塞验收）

1. 旭日图配色硬编码（9 处）→ spec-002 T35
2. D3 渲染函数（hierarchical / network / sunburst / active）仍在 ModuleGraphs.vue
   内联，可抽 `utils/moduleGraphRenderers.js`
3. `:deep(.markdown-content)` 全段保留作为 v-html 兜底，可与 markdown.css 全局化整合
4. 10 个预先存在的 unused vars（enrichNodesWithDescription / PADDING_X 等）

## 后续行动

- spec-002 SpaceLens UIUX 重构（T21-T46）—— 共享 `utils/moduleGraphTheme.js`
- 下一轮单独 spec：el-tree → 虚拟列表
- 下一轮单独 spec：D3 渲染函数抽 utils
