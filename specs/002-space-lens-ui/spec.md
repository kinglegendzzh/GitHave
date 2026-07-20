# 规范：空间透镜（SpaceLens）UIUX 重构

> **WHAT / WHY**：把"空间透镜"从典型的"Vuetify 紫色科技风"页面，
> 重塑为符合 GitHave 设计语言（QuickStartTimeline / FileBrowser 标杆）的克制专业界面。

## 一句话描述

让通过旭日图 / 文件类型分布探索代码仓库空间分布的开发者，**在沉浸的可视化主舞台**
里完成"扫描 → 看图 → 钻取 → 生成报告"，告别当前撞色按钮 + 多重弹窗 + 紫色绷带的视觉污染。

## 背景与动机

### 当前现状

页面文件 [`src/renderer/src/views3/SpaceLens.vue`](../../src/renderer/src/views3/SpaceLens.vue)（4372 行）：

- **Vuetify 重度依赖**：102 个 `v-card` / `v-row` / `v-col` / `v-dialog` / `v-toolbar` / `v-breadcrumbs`
- **零 gh-token**：1 个 token 引用，主样式硬编码颜色（大量 `color="purple"` / `color="indigo"` / `color="teal"` / `color="orange"`）
- **多色按钮综合症**：顶部一排按钮分别使用 4 种不同 Material 颜色（purple / orange / teal / indigo），
  视觉嘈杂，无主次
- **多个 v-dialog 弹窗**：配色方案选择、权重配置、AI 参考确认、构建索引等弹出层堆叠
- **多个右侧抽屉**：分析报告、架构图、代码视窗抽屉用 `v-navigation-drawer` 实现，与节点详情弹窗体验不一致
- **文件类型分布**：有"紧凑 / 展开"两套互斥实现，紧凑模式是自写堆叠条，展开模式是 v-card + Vuetify 饼图，两者风格撕裂
- **面包屑用 `v-breadcrumbs`**：默认 Material 风格与页面其他自写部分不协调
- **D3 旭日图**：标签 / 节点 / hover 提示使用硬编码颜色，与主题脱节

### 业务驱动

- 用户在空间透镜里**视觉停留时间最长**（旭日图深度探索），任何视觉杂音都被放大
- 标杆 FileBrowser 的右栏沉浸式体验已经验证用户偏好
- 当前 SpaceLens 5 种主色按钮 + 4 种弹窗 + 2 种抽屉的组合让"页面感觉是 demo 拼凑而非产品"
- 与 ModuleGraphs 同期重构（spec 001），共享 D3 主题工具

### 范围

**包含**：

- 全部 Vuetify 视觉组件切换到 gh-* token + 自建原生组件
- 顶部工具条多色按钮统一收敛为"主操作 + 次操作"两级层次
- 文件类型分布合并为单一组件，紧凑 / 展开通过状态切换而非两套 DOM
- 配色方案 / 权重配置 / AI 参考 / 索引构建对话框统一改为右侧 sheet
- 分析报告 / 架构图 / 代码视窗抽屉统一改为右侧 sheet
- 面包屑导航重写为自定义 + token 化
- 主旭日图 D3 渲染色板接入 token 系统，与 ModuleGraphs 共享 `--gh-graph-*`
- 文件类型 hover 气泡 / tooltip 卡片统一样式

**不包含**：

- 旭日图布局算法 / 缩放交互逻辑
- 后端 API 调整（getSpaceLensData / generateAnalysisReport 等保持不变）
- 配色方案的色卡数据本身（仅样式重构，色卡内容不变）
- AI 权重配置的业务规则
- 多语言支持

## 用户故事

### 故事 1：选择仓库 + 触发深度扫描

**作为** 想看仓库目录空间分布的开发者
**我想** 在一个克制的顶部条选择仓库、决定是否全量扫描、触发分析
**以便** 不被五颜六色按钮干扰对仓库的判断

**步骤**：
1. 进入 `/space`，看到顶部一行：仓库下拉 + 全量扫描开关 + "深度扫描"主按钮
2. 主按钮是 brand 色 fill，次操作（构建索引 / 代码视窗 / 生成报告 / 解释流程图）是 ghost 风格
3. 点击主按钮 → 顶部出现进度条，主舞台开始构建旭日图

### 故事 2：探索旭日图 + 看文件类型分布

**作为** 已加载数据的用户
**我想** 在主舞台聚焦旭日图，同时知道当前层级的文件类型分布
**以便** 上下文不丢失

**步骤**：
1. 旭日图占据主区域，背景与 bg-0 一致，色板与主题协调
2. 顶部紧贴主舞台有一行"文件类型分布"紧凑条：单色比例条 + 5 个 chip 图例
3. 点击紧凑条 → 在主舞台上方滑出展开面板（饼图 + 详细列表），不遮挡旭日图
4. 鼠标 hover 旭日图扇区 → 右上角出现 tooltip 卡片，显示路径 + 大小 + 子项数

### 故事 3：钻取节点 + 跳转代码视窗

**作为** 看到感兴趣扇区的工程师
**我想** 点击后从右侧滑出详情面板，并能跳转代码视窗
**以便** 在统一交互模型中完成探索

**步骤**：
1. 点击旭日图扇区 → 右侧滑出 sheet（与 ModuleGraphs 节点详情一致样式）
2. sheet 内显示路径、AI 摘要、子项列表、跳转按钮
3. 面包屑同步更新当前路径，点击面包屑任意层可回退

### 故事 4：触发生成报告 / 架构图

**作为** 想生成 AI 分析报告的用户
**我想** 在一个右侧 sheet 中确认参数后触发
**以便** 不被弹窗中断思路

**步骤**：
1. 点击顶部"生成代码分析报告"次按钮 → 右侧 sheet 滑入
2. sheet 内显示参数表单（目标路径 / AI 参考范围 / 权重选择）
3. 点击"确认"触发后台任务，sheet 自动关闭，顶部出现进度条
4. 完成后顶部出现 toast："报告已生成，查看 →"，点击跳转 `/report`

### 故事 5：切换配色方案 / 权重

**作为** 想调整旭日图配色的用户
**我想** 点击调色板图标在右侧 sheet 中选色卡
**以便** 不打断对图的注意力

**步骤**：
1. 点击主舞台右上角 🎨 图标 → 右侧 sheet 滑入
2. sheet 内显示"配色模式"分段控件 + 预设色卡网格
3. 点击色卡立即应用到旭日图（无需点击"确认"），sheet 保持开启便于继续尝试
4. 点击空白处 / Esc 关闭

## 验收标准

### 视觉一致性

- [ ] 整页 `v-card` / `v-dialog` / `v-row` / `v-col` / `v-toolbar` / `v-breadcrumbs` / `v-navigation-drawer` 数量 = 0
- [ ] 整页 `color="purple|orange|teal|indigo"` 硬编码 Material 色名 = 0
- [ ] 顶部按钮配色只有"主操作 brand"+"次操作 ghost"两层（≤ 2 种视觉风格）
- [ ] 暗黑模式切换后，所有元素（含旭日图）正确反色
- [ ] 与 ModuleGraphs（spec 001）使用同一套 `--gh-graph-*` 色板

### 交互

- [ ] 所有原 v-dialog 改为右侧 sheet（与 ModuleGraphs 一致）
- [ ] 所有原 v-navigation-drawer 改为右侧 sheet（统一交互）
- [ ] Sheet 滑入 ≤ 250ms
- [ ] ESC 关闭任何 sheet / 浮层
- [ ] 旭日图扇区点击 → sheet 滑入；面包屑同步更新
- [ ] 文件类型分布紧凑 / 展开切换在同一组件内完成，无 DOM 重建

### 工程

- [ ] 主文件转 `<script setup>` + Composition API
- [ ] 主文件 .vue 行数 < 1800（当前 4372，目标拆出 5 个子组件）
- [ ] 重构后产出至少 5 个子组件（建议：
  `SlToolbar.vue` / `SlSunburst.vue` / `SlFileTypeBar.vue` / `SlNodeSheet.vue` / `SlActionSheet.vue`）
- [ ] gh-token 引用数 ≥ 200（当前 1）
- [ ] `npm run lint` 通过

### 性能

- [ ] 旭日图 hover / zoom 期间 GPU 使用率 < 35%
- [ ] 全量扫描进度轮询暂停在 `document.hidden`
- [ ] 文件类型紧凑条不持续动画（无闲置 rAF）
- [ ] sheet backdrop 不使用 `backdrop-filter: blur`

### 兼容性

- [ ] 路由 `/space/:localPath?` 参数行为不变
- [ ] 现有 IPC 调用（`getSpaceLensData` / `generateAnalysisReport` /
  `generateArchitectureMap` / `buildIndex`）不变
- [ ] localStorage 持久化字段（如有）保持兼容

## 边界情况

- **未选择仓库** → 主舞台显示空状态插画 + "选择仓库开始扫描"引导
- **仓库未索引** → 顶部提示 + 跳转 `/scan` 按钮
- **全量扫描超时（> 60s）** → 顶部进度条变 warning 色，给"中止"按钮
- **旭日图数据为空** → 主舞台显示"暂无数据"+ "重新扫描"按钮
- **节点路径过深（> 8 层）** → 面包屑自动折叠中间用 `...`
- **AI 分析失败** → toast 错误提示 + 重试按钮
- **同时多个 sheet 触发** → 后开的覆盖前一个（不堆叠）
- **暗色主题下旭日图初始化** → 初始读 theme，不需要重渲染

## 非目标

- **不**改旭日图布局算法 / D3 zoom 交互
- **不**接入新的 viz 库
- **不**实现旭日图导出为 PNG / SVG 功能
- **不**改后端"全量 vs 普通"扫描策略
- **不**做移动端适配

## 度量

| 指标 | 当前 | 目标 |
|---|---:|---:|
| 主文件行数 | 4372 | < 1800 |
| Vuetify 组件数量 | 102 | 0 |
| `color="purple\|orange\|teal\|indigo"` 出现次数 | 30+ | 0 |
| gh-* token 引用 | 1 | ≥ 200 |
| 子组件数量 | 0 | ≥ 5 |
| 弹窗 / 抽屉数量 | 4 dialog + 3 drawer | 0 dialog + 1 sheet 系列 |
| 旭日图 GPU 占用 | 未测 | < 35% |

**成功信号**：用户在 SpaceLens / ModuleGraphs / FileBrowser 之间切换感觉是同一产品
**失败信号**：仍出现紫色按钮、Material 默认阴影、风格撕裂的弹窗

## 相关材料

- 标杆：[`QuickStartTimeline.vue`](../../src/renderer/src/views3/QuickStartTimeline.vue)
- 标杆：[`FileBrowser.vue`](../../src/renderer/src/views3/FileBrowser.vue)
- 共同 spec：`specs/001-module-graphs-ui/`（同期重构脉络感知，共享 D3 色板与 sheet 模式）
- 设计令牌：[`tokens.css`](../../src/renderer/src/styles/tokens.css)
- UIUX 经验录：[`docs/uiux_modernization_experience.md`](../../docs/uiux_modernization_experience.md)
