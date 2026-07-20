# 规范：脉络感知（ModuleGraphs）UIUX 重构

> **WHAT / WHY**：把"脉络感知"从三套 UI 库（Vuetify + Element Plus + Vue 原生）混搭的杂烩，
> 重塑为符合 GitHave 设计语言（QuickStartTimeline / FileBrowser 标杆）的统一界面。

## 一句话描述

让阅读代码仓库依赖结构的开发者，**在一个克制、专业、不打扰**的界面里完成"看图 → 钻取 → 读 AI 摘要"
的全流程，告别当前 Element Plus 默认皮 + Vuetify 弹窗 + 自写毛玻璃三重审美撕裂。

## 背景与动机

### 当前现状

页面文件 [`src/renderer/src/views3/ModuleGraphs.vue`](../../src/renderer/src/views3/ModuleGraphs.vue)（3249 行）：

- **三套 UI 库混用**：`v-autocomplete` / `v-dialog` / `v-progress-linear` (Vuetify) +
  `el-tabs` / `el-tree` / `el-dialog` / `el-table` / `el-descriptions` / `el-tag` (Element Plus) +
  自定义"毛玻璃 sidebar"快速导航
- **零 gh-token**：8 个 token 引用全部在小角落，主样式硬编码颜色与间距
- **视觉撕裂**：el-tag 的圆角/字号、v-btn 的 elevation 阴影、el-tree 的默认配色彼此打架
- **交互不一致**：详情用 `el-dialog` 80% 宽度，快速导航是自写右抽屉，列表筛选是 Vuetify
- **D3 图独立绘制层**（network/hierarchical/sunburst 三个 SVG），背景色、文字色、tooltip 全部脱离 token 系统

### 业务驱动

- 用户在四个 tab（网络结构 / 目录树 / 树状图 / 旭日图）之间频繁切换，**视觉跳变**让信息追踪困难
- 标杆 QuickStartTimeline / FileBrowser 已建立统一审美，**脉络感知是仅次于代码视窗的复杂可视化页**，
  必须升级以避免拉低整体调性
- 当前页面使用 Options API，与项目"新组件 `<script setup>`"约定不符（见 [vue-conventions.md](../../.claude/rules/vue-conventions.md)）

### 范围

**包含**：

- 全部 UI 组件切换到 gh-* token + 自建原生组件，仅保留 Monaco / D3 / MarkdownIt 等非 UI 库依赖
- 拆出 `<script setup>` + Composition API，按区域抽子组件
- 四个图表视图的背景 / 文字 / tooltip 风格统一接入 token
- 详情面板从 Dialog 改为右侧 sheet（与 FileBrowser 一致）
- 顶部工具条（仓库选择 / 刷新 / 生成分析 / 清除分析 / 节点阈值滑块）的视觉重构

**不包含**：

- D3 力导向图的物理参数 / 旭日图算法变化
- 后端 API 改动（`getModuleGraphs` / `updateModuleGraphs` 等保持不变）
- 索引构建逻辑（点击"建议先构建索引"跳转 `/scan` 保持不变）
- 多语言（i18n）支持

## 用户故事

### 故事 1：仓库选择与分析触发

**作为** 想了解某仓库模块结构的开发者
**我想** 在一个干净的顶部条选择仓库、看到当前分析状态、按需触发"生成分析"
**以便** 不被多色按钮 / 弹窗 / tooltip 干扰

**步骤**：
1. 进入 `/module-graphs`，看到顶部一行：仓库下拉 + 当前状态徽标（"未分析" / "12/45 进行中" / "已完成"）
2. 下拉选择某个已索引仓库
3. 状态徽标自动更新；如果未分析，主区域显示空状态引导
4. 点击"生成分析" → 顶部徽标变为进度条 + 当前文件 + 取消按钮，**主区域不被遮挡**

### 故事 2：在四个视图之间切换看模块结构

**作为** 想看代码模块拓扑的工程师
**我想** 用 tab 在网络图 / 目录树 / 树状图 / 旭日图之间切换
**以便** 用不同角度理解同一份数据

**步骤**：
1. 点击 tab"网络结构"→ 显示 D3 力导向图，背景与页面 bg-0 一致，节点配色与 token 协调
2. 点击 tab"目录树"→ 显示树形列表，每行用 gh-* token 排版，文件 / 目录 / 已分析 / 已索引等标签风格统一
3. tab 切换有 200ms 渐显，无白屏闪烁
4. 网络图右上角的节点阈值滑块、"快速导航"按钮风格与顶部工具条一致

### 故事 3：钻取节点详情

**作为** 看到一个目录卡 / 节点点击它的开发者
**我想** 在一个右侧抽出面板里看到 AI 摘要 / 路径 / 函数计数 / 子项
**以便** 不丢失主图上下文

**步骤**：
1. 点击树节点或图节点 → 右侧滑出 480px 面板，主图保留可见
2. 面板顶部固定路径与 close 按钮，中间是 AI 摘要 (Markdown 渲染) + 元数据列表
3. 面板内子项列表使用与主树相同的样式
4. 按 Esc 或点击遮罩关闭面板

### 故事 4：分析进行中的进度可见性

**作为** 触发了 AI 分析的用户
**我想** 在不打开任何弹窗的情况下持续看到进度
**以便** 可以同时浏览已有数据

**步骤**：
1. 触发分析后，顶部出现细条状进度条 + "12/45 已完成 · python_engine.py"
2. 进度条颜色用 brand 色，背景半透明 brand-subtle
3. 鼠标悬停进度条 → 显示 tooltip："还需约 3 分钟 · 点击查看详情"
4. 完成后进度条 fade 消失，徽标变为绿色 ✓ "已完成"

## 验收标准

### 视觉一致性

- [ ] 整页 `v-card` / `v-dialog` / `el-dialog` / `el-tabs` / `el-tree` / `el-tag` / `el-table` 数量 = 0
- [ ] 整页 hex / rgb 硬编码颜色 = 0，所有颜色走 `var(--gh-*)` 或 OKLCH 计算
- [ ] D3 力导向图的节点 / 边 / label / tooltip 配色全部来自 token 计算
- [ ] 暗黑模式切换后，**所有元素**（含 D3 图）正确反色

### 交互

- [ ] tab 切换无白屏，渐显 ≤ 200ms
- [ ] 节点点击 → 右侧 sheet 滑入 ≤ 250ms，主图保持可见
- [ ] 按 Esc 关闭 sheet / 快速导航 / 任何浮层
- [ ] 节点阈值滑块拖动有节流，松手才触发重渲染
- [ ] "生成分析"进度条不遮挡主图

### 工程

- [ ] 文件迁移到 `<script setup>` + Composition API；不再是 `export default { setup() { ... } }`
- [ ] 主文件 .vue 行数 < 1800（当前 3249，目标拆出 4 个子组件）
- [ ] 重构后产出至少 4 个子组件（建议：`MgToolbar.vue` / `MgViewTabs.vue` / `MgNodeSheet.vue` / `MgQuickNav.vue`）
- [ ] gh-token 引用数 ≥ 150（当前 8）
- [ ] `npm run lint` 通过

### 性能

- [ ] tab 切换时只初始化当前可见的 D3 图（已具备的 lazy 渲染策略保留）
- [ ] 节点阈值滑块拖动期间 GPU 使用率 < 30%
- [ ] 进度轮询暂停在非激活 tab / 文档隐藏时（`document.hidden`）

### 兼容性

- [ ] 路由 query 参数 `?repoPath=...` 行为不变
- [ ] localStorage 的 `nodeThreshold` 和 `activeTab` 持久化不变
- [ ] `getModuleGraphs` / `updateModuleGraphs` / `deleteModuleGraphs` / `checkIndexApi` 等 API 调用不变

## 边界情况

- **仓库未选择** → 主区域显示插画式空状态："选择一个仓库开始"，引导按钮指向 `/repo`
- **仓库已选但未构建索引** → 显示提示卡片："建议先构建索引"，按钮跳转 `/scan`
- **分析进行中再次切换仓库** → 提示 confirm sheet："正在分析中，切换会丢失进度？"
- **网络断开** → 顶部出现 toast，进度条变为灰色 dashed
- **极大数据（30000+ 节点）** → 滑块默认值降低，主区域显示"建议把节点阈值调到 X 以下"提示
- **节点点击但元数据不全** → sheet 内只展示已有字段，缺失字段不显示空行
- **AI 摘要为空** → sheet 内显示"暂无 AI 分析摘要，点击生成"按钮

## 非目标

- **不**改 D3 算法 / 物理参数 / 旭日图层级算法
- **不**重新设计后端数据结构
- **不**接入新的可视化库（如 ECharts / Cytoscape），继续用 D3
- **不**实现节点搜索的高级语法（fuzzy / regex），保持当前 includes 匹配
- **不**做移动端适配（桌面应用，最小窗口 1024×720）

## 度量

| 指标 | 当前 | 目标 |
|---|---:|---:|
| 主文件行数 | 3249 | < 1800 |
| Vuetify 组件残量 | 8 | 0 |
| Element Plus 组件残量 | ≈ 20+ | 0 |
| gh-* token 引用 | 8 | ≥ 150 |
| 子组件数量 | 0 | ≥ 4 |
| GPU 占用（拖滑块） | 未测 | < 30% |

**成功信号**：用户主观评价"和代码视窗、快速开始一样的味道"
**失败信号**：仍出现彩色按钮、混杂的圆角、tooltip 字号不一致

## 相关材料

- 标杆：[`src/renderer/src/views3/QuickStartTimeline.vue`](../../src/renderer/src/views3/QuickStartTimeline.vue)（100% 重构完成）
- 标杆：[`src/renderer/src/views3/FileBrowser.vue`](../../src/renderer/src/views3/FileBrowser.vue)（391 gh-token，dashboard 区域为最佳样板）
- 设计系统：[`src/renderer/src/styles/tokens.css`](../../src/renderer/src/styles/tokens.css)
- UIUX 经验录：[`docs/uiux_modernization_experience.md`](../../docs/uiux_modernization_experience.md)
- 关联 spec：`specs/002-space-lens-ui/`（空间透镜同期重构）
