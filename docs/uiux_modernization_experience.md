# GitHave UI/UX 现代化与视觉调优实战经验录

本篇文档总结了 GitHave 客户端前端 `QuickStartTimeline` 及相关骨架界面的重构调优经验。在此次迭代中，我们彻底抛弃了“拼凑感极强的默认框架样式”，用前端工程化的手段追求了“Apple / Linear 级别”的极简工业质感。

## 一、核心技术栈演进 (Tech Stack)

在此次大修中，我们经历了对前端渲染方案极限的探索：

1. **从 DOM 到 WebGL (Three.js)**：初期尝试使用 BufferGeometry 构建神经网络宇宙。
2. **从 WebGL 到 Pretext (终极方案)**：为了展现代码助手的独特属性（文本信息阵列），我们最终选用了 Cheng Lou 的 **`@chenglou/pretext`** 核心引擎。
   - **零 DOM 排版**：直接利用无头文本引擎进行换行和测算。
   - **Canvas 2D 瀑布流**：在主线程使用 `requestAnimationFrame` 直接渲染数以百计的高速代码气泡屏，直接绕过浏览器的 `Reflow (重排)` 性能陷阱，达到常驻 60-120fps 的丝滑度。
3. **Vanilla CSS + 纯量化变量引擎**：拒绝冗余的 Tailwind 大圆角大阴影预设，全部使用原生 CSS `var(--gh-xxx)` 控制。

## 二、顶级交互设计模式 (Design Patterns)

### 1. 全息交互透视 (Holographic Parallax UI)
拒绝“在一个大方块里写字”的传统布局：
- **设计范式**：移除主控面板 (`.qs-hero-inner`) 实体的 `background` 和 `border`。
- **技术实现**：在 Vue 中建立全局视区鼠标侦听器 (`heroMouseX/Y`)。对容器赋予原生的 `perspective(1000px)` 和反向偏转角度，同时对其内部的子元素施加巨大的 `transform: translateZ()` (如 60px、100px)。
- **视觉反馈**：使得 DOM 文本元素像是脱离了显示器的 3D 悬浮全息投影，完美融合在 Canvas 背景的数据瀑布流中。

### 2. 空气感光源与对比差 (Optical Fusion & Contrast)
- 在去除了实体背景遮罩后，为了对抗背景里五颜六色的高亮代码瀑布：
  - **动态阻尼滤镜**：`.qs-hero-overlay` 使用 `radial-gradient` 在屏幕中央区域打上极其柔和的环境暗角，而在外围区域完全透明。
  - **弥散阴影**：取代 `box-shadow` 作为块阴影，转为对主标题赋予多层次、大模糊半径的 `text-shadow`，使其宛如发光字般悬浮。

### 3. "发牌"动效与动画解偶架构 (Dealing Entrance & Transition Decoupling)
在处理复杂列表组件进入动画时，沉淀了一套完美的排雷架构：
- **问题**：直接在 `IntersectionObserver` 中对待显示元素施加 `transform` 会导致元素物理包围盒丢失，或者使用全局 JS 设置 `transition-delay` 导致后续的 Hover 交互产生严重延迟和粘滞感。
- **解决方案 (Design Pattern)**：
  - **物理原点挂载**：待进场元素绝对不允许用 `transform` 位移屏幕，只设置 `opacity: 0`。保证交叉观察器 100% 精确 Hit-testing。
  - **Keyframes 引擎接管**：进场过程交由原生的 `@keyframes` + `animation` 执行，并且加上 `animation-fill-mode: backwards` 以确保准备信号周期的隐藏状态。这完美地隔离了后续由 `.qs-step-col:hover` 触发的普通 `transform transition`。
  - **JS 定时销毁**：采用 `setTimeout(() => wipe delay, 1500)` 将进场初期的强行延迟参数擦拭干净，解放组件的极速响应能力（0.2s 的干脆 Hover 放大）。

### 4. 高阶编辑排版 (Editorial Typography)
为了消除 "AI 生成界面的廉价感"：
- 严格遵循 1.25x 递增的字号比例尺。
- 引入外围优雅的艺术字体（如 **“站酷小薇 ZCOOL XiaoWei”**）结合经典衬线体 `Georgia` 作为大标题渲染引擎。
- 扩大 `letter-spacing` (如 `0.05em`) 赋予中文字符充分的呼吸和留白感，使其从一个简单的 Tooltip 跃升为“艺术海报级”审美。

---
> *The ultimate interface is a vanishing interface. —— 我们所做的这些看似复杂的渲染优化和坐标运算，只为在一个目的：让用户感受不到阻滞，只有沉浸其中的愉悦。*

## 三、UI/UX 智能 Agent 技能（Skills）图谱与实战应用

在本项目追求极致视觉美化和前端工程化的交付过程中，庞杂的任务可以被拆解给不同的细分领域 Agent 技能矩阵。以下是在日常开发中与模型（如 Antigravity）配合时，可随时调用的高阶技能全景图：

### 1. 结构与降噪 (Structure & Reduction)
*在下笔狂欢前先做减法，确立界面骨骼。*
- **distill**：大刀阔斧地做减法。当发现界面信息过载、边框阴影泛滥时，用于剔除噪音，回归包豪斯式的干净本质。
- **arrange (layout)**：改善和重构界面网格，修复单调的间距、糟糕的眼动流向，重新构建视觉层次（Hierarchy）。
- **normalize**：统一组件系统。当页面是由多方粘合导致边距、圆角不统一时，用于“抹平”违和感。

### 2. 视觉张力与排版 (Visual Impact & Typography)
*调控视觉的频段，拒绝毫无个性的默认设计。*
- **bolder**：当界面太过“安全”、无聊、缺乏人格时，用于放大元素的视觉冲击力、增强留白与体量对比（常用于 Hero 区域）。
- **quieter**：防晕眩降噪。当界面要素过多、色彩喧闹、侵略性过强时，用于压暗背景、降低饱和度、还原克制而专业的阅读心流。
- **colorize**：战略性赋色。为冷冰冰的单色线框界面注入带有情感温度的主题色系统。
- **typeset**：字体排印大师。修复糟糕的字号阶层、字重设置与行高（如本次实战中对英文字符与汉字使用 `letter-spacing` 调优和衬线艺术字体挂载）。

### 3. 微交互与沉浸感 (Motion & Delight)
*前端开发的灵魂，在 16 微秒（一帧）之间做文章。*
- **animate**：为死板的 DOM 树注入目标明确的入场、转场与悬停微交互。
- **delight**：产品中的“彩蛋与高光”。添加弹性动画、拟物反馈等细节，把“仅仅能用”转换为“令人愉悦”。
- **overdrive**：打破 DOM 极限的技术狂暴模式。当需要 120fps 渲染、WebGL Shader 或复杂的 Canvas 粒子视差联动极客特效时召唤（如本次的 Pretext Kinetic Matrix）。
- **polish**：船入港前的最后一轮修饰。锁定到毫米级别的像素对齐、贝塞尔曲线缓动调优（如本次将卡片 Hover 响应时间极致缩短压片）。

### 4. 系统工程与风控 (Engineering & Auditing)
*把好防线，拦截一切廉价的 AI 生成反模式。*
- **frontend-design / teach-impeccable**：底座审美风控。强行拉起 AI 的审美底线，封阻并警告各种廉价生成痕迹（大圆角、丑陋渐变等），只交付纯量化、具备艺术指导级（Art-Directed）的代码。
- **audit**：像严厉的考官一样，对现有视图执行 P0-P3 级别的渲染性能、可访问性（A11y）或过度嵌套检测。
- **critique**：纯粹的 UX 评估。站在专家视角为布局逻辑、情感共鸣与认知负荷打分并挑刺。
- **optimize**：解决卡顿、重排（Layout Thrashing）瓶颈和过大的 JS bundle（如刚才排查过渡动画中的 `z-index` 锁定延迟）。
- **extract / harden**：提炼。从庞大杂乱的代码堆中，精准抽取可复用的 Design Tokens 或高质量纯组件。
- **adapt**：响应式折叠转换，确保所有魔幻动效在不同甚至移动设备的视口下都能优雅降级或自适应重构。

### 5. 文案体验与增长 (UX Writing & Product Flow)
*产品的终点是向人传达意义。*
- **clarify**：翻译“机器语”。梳理、润色那些晦涩难懂的用户报文、微操作提示和表单标签。
- **onboard (onboarding-cro)**：关注转化。专精于首次登录的新手引导（First-run experience）规划、注册链路的空状态破冰（这也正是 `QuickStartTimeline.vue` 本身存在的最大战略意义）。

### 6. 主题美学与架构流派 (Aesthetics & Architecture)
*这些技能（源自 `Leonxlnx/taste-skill` 系列）用于在项目全局强力贯彻特定的设计流派语境，并规范代码输出的工艺标准。*
- **taste-skill**：主设计引擎（Main Design Skill）。生成高端前端代码的核心调度技能，全面覆盖网格布局、高级排版、色彩空间控制以及弹簧缓冲微动效。
- **redesign-skill**：翻新利器。接手旧项目时的先锋特型技能，先做地毯式审计，找出历史遗留的设计缺陷并修复后，再进行升级。
- **soft-skill**：高级软性/拟物光影美学。摒弃生硬线条，专注打造昂贵而柔和的界面观感，强调大量留白、深邃柔软的弥散阴影和舒适的弹性动效。
- **minimalist-skill**：极简编辑流（Editorial Style）。对标 Notion / Linear 风格的神器。强制要求深色单色调面板、极致纤细的边框控制，拒绝任何多余渐变和重阴影。
- **brutalist-skill** (BETA)：工业野蛮主义。将冷酷的瑞士网格排印工艺与 CRT 绿字终端极客风格彻底融合的代码生成范式。
- **stitch-skill**：工业级标准底座。全面兼容 Google Stitch 的设计规则系统，能为大型项目自动建立完善的样式词典体系，甚至一键导出可复用的 `DESIGN.md`。
- **output-skill**：工程纪律纠察。专门对付 AI 生成过程中的“偷懒”行为。严格拦截带有 `// 逻辑写在这里...` 或者被腰斩的代码块，强制要求交付完整的、达到生产级别的无缝源码。

### 7. 图标资产与物料 (Iconography & Assets)
*原生工具链闭环，拒绝在各大素材网站里复制粘贴。*
- **better-icons** (`better-auth/better-icons`)：Iconify 图标宇宙的命令行及 Agent 核心工具端。
  - **海量图库对接**：AI 可以不受浏览器跳转限制，直接在项目中搜索来自全球 200+ 主流图标库（如 Lucide, MDI, Heroicons）。
  - **工作流集成**：通过命令行 `better-icons search <query>` 进行检索，或利用 `better-icons get <id>` 瞬间抓取 SVG 原文，彻底把寻图、调色、引入这个过程融入进 Agent 对话式研发流中。

---

## 四、脉络感知（ModuleGraphs）重构记录 — spec-001

> 提交日期：2026-05-16 · 16 个原子 commit · 实际 ~1 工作日

### 战术沉淀

**1. SDD 驱动下的"破坏 → 重建"节奏**

按 spec → plan → tasks 三层文档先行，把 3249 行单文件大重构拆为 18 个原子任务，
每个 commit 范围 = 1 个文件 1 个明确产出，留痕完整可回溯。中间故意经历两次
"暂时性破坏"阶段（T04 删 dialog 后弹窗不可见；T05 placeholder 阶段子组件 stub
是黄色虚线警告），不掩盖中间态，迫使 review 时关注每个 commit 的可验证性。

**2. el-tree 决策："保留 vs 重写"的边界判断**

目录树视图依赖 element-plus 的 `el-tree`（9 处引用）。本次决策**保留** +
TODO 注释（spec 决策项 1），将"虚拟列表替换"留至下一轮独立 spec。判断依据：
- 当前 PR 已达 5 子组件 + 4 大功能区改造的体量上限
- el-tree 的 slot 内容已被 token 化（chip / btn / mono path），视觉冲突已消解
- 自写虚拟树需要 +1.5 天且引入 hover/expand/scroll 自定义状态机风险
- 单 PR 巨大化会让 review 失焦，分批合入更稳

**3. D3 主题化的"读 CSS 变量"模式**

新建 `utils/moduleGraphTheme.js` 让 D3 渲染从 `getComputedStyle(root)` 读
`--gh-graph-*` 全部令牌：
- `readGraphTheme()` 一次性读取（自动响应当前 data-theme）
- `subscribeTheme(cb)` MutationObserver 监听 `<html data-theme>` 切换
- D3 渲染函数内 `attr('fill', graphTheme.nodes[i])` 替代 hardcode hex
- 主题切换走 200ms 防抖 + 重置 `graphsRendered` 标志触发 `renderActiveGraph()`

这套模式可复用到任何"D3 + 主题切换"的可视化页（spec-002 SpaceLens 直接复用）。

**4. Sheet 系统统一交互模型**

原 `el-dialog 80% 宽度` 详情弹窗遮挡主图，且与右侧 drawer 行为不一致。
重构为 `MgNodeSheet` 右侧 480px 滑入 sheet：
- `Teleport to body` 突破父级 overflow 截断
- 280ms `ease-out-quint` 转场
- backdrop 半透明黑（不用 backdrop-filter，GPU 友好）
- ESC / 点 backdrop / close 按钮三路关闭
- `document.body.style.overflow` scroll lock

`MgQuickNav` 是 `MgNodeSheet` 的窄版变体（360px），共享同一套交互骨架。

### 战略意义

脉络感知是 spec-001（第 1 个 SDD 实战）。它验证了三件事：

1. **SDD 三层文档的工程价值** — 决策提前锁定（4 项核心 + 4 项次要），执行时
   零回头讨论；commit 留痕清晰，blame 可追到 task 编号
2. **多 UI 库混搭页面的可重构性** — Vuetify + Element Plus + 原生 div 三重
   撕裂的页面，通过分阶段（骨架 → 子组件 → D3 主题 → 清理）可以平稳过渡
3. **共享基建的复用性** — `tokens.css` D3 色板 + `moduleGraphTheme.js` 工具
   + Sheet 交互模式将被 spec-002 SpaceLens 直接复用

### 工程交付

```
新增组件：
  components/ModuleGraphs/  Toolbar/ViewTabs/NodeSheet/QuickNav/EmptyState (5 文件)
新增工具：
  utils/moduleGraphTheme.js  D3 主题读取与订阅
扩展 token：
  styles/tokens.css  +37 行 --gh-graph-* 色板（light + dark）
主文件重写：
  views3/ModuleGraphs.vue  3249 → 2183 行（-33%）
```

参见 `specs/001-module-graphs-ui/RESULTS.md` 获取完整验收矩阵。

---

## 五、文件枢纽 Reader 重构（spec-003）

> 提交日期：2026-05-16 · 14 个原子 commit + SDD 文档 · 实际 ~1 工作日
> 来源：`/grill-me /brainstorming` 4 轮对话锁定的 7 个核心决策 + 11 个默认决策

### 战术沉淀

**1. 从「模态弹窗」到「Master-Detail + 多 tab」的范式跃迁**

原 `v-dialog max-width:98%` 让用户每打开一个文件就把整页盖住。重构后：
- 左栏 320px 固定 FpSidebar 永驻
- 右栏 multi-tab reader（VS Code 风格），单击 = preview 替换、双击 = 钉住永久
- 顶部「⛶ 全屏」按钮一键隐藏左栏（仅左栏，不破主应用 chrome）
- `Cmd/Ctrl+\` 快捷键切换

设计上这是一次范式从「modal interruption」到「continuous browsing」的转变。
准确判断：90% 的用户操作场景是**连续切阅 3-5 个文件**，弹窗模式让每次切换增加
2 次点击 + 视觉打断。

**2. 「preview tab 替换 vs pinned tab 永久」交互模型**

参考 VS Code Explorer：
- 单击列表项 → 文件名**斜体**显示在 tab，下次单击另一个文件会**替换**这个 tab
- 双击列表项 / 在 tab 上双击 → 文件名变正体，**钉住**为永久 tab
- × 关 tab → 焦点 fallback 右侧 > 左侧 > 空状态

这套交互避免了「我点 10 个文件结果开了 10 个 tab」的混乱，又保留了「我要并排
对比两个文件」的能力。决策项 11 的精髓在这里。

**3. Markdown 主题化方法论**

新建 `styles/markdown-reader.css`（426 行），作用域限定 `.fp-md` 命名空间，
**与原 `styles/markdown.css`（其他场景使用）共存不冲突**。

关键技术：
- **完整 hljs token 重写**：不引入第三方 hljs theme css，直接覆写所有
  `.hljs-keyword / .hljs-string / .hljs-number` 等 token 颜色，light/dark 双套。
  好处：色板与 GitHave brand 完全一致，色彩切换无外部依赖。
- **字号阶层 1.25× ratio**：h1 clamp(1.75rem, 3vw, 2.4rem) → h6 1rem
- **行宽 cap 70ch**：避免长文档阅读眼动疲劳
- **暗色 line-height 1.75**（vs light 1.7）：浅字需更多呼吸感
- **行内 vs 块代码两档背景**：内联 oklch(97%)，块 oklch(98%)（dark 反之）

**4. 微交互：TOC scroll-spy + 代码块复制按钮**

两个非阻塞 utils（utils/markdownTocExtractor.js / utils/copyCodeBlock.js）：
- `extractToc()` 用 querySelectorAll('h1,h2,h3') + slugify 生成 id 注入
- `IntersectionObserver` 监听章节可见性，rootMargin `-80px 0 -50% 0`
  让滚动到屏幕上 1/3 处的章节算作 active，体验最稳
- `attachCopyButtons()` 在 mounted 后给所有 `<pre>` 注入 `.fp-md-copy` 按钮
  navigator.clipboard.writeText + 1.6s 「已复制」反馈

这些都是「让阅读 30 分钟报告的用户感到舒服」的细节。

**5. Vuetify scoped 陷阱 + Teleport 主题继承问题（spec-001 已踩，本次复用）**

复用 spec-001 经验：
- `<v-list-item>` 在 scoped style 下必须用 `:deep()` 才能选中
- Teleport to body 的 sheet/lightbox 脱离 `<v-app>` 的 `.v-theme--dark` 作用域，
  需要用 `useTheme() + themeClass` 手动挂回（FpLightbox 已应用）

### 战略意义

spec-003 是 spec-001 之后的**第二次完整 SDD 实战**。验证了：

1. **`/grill-me /brainstorming` 前置对话** + **SDD 三层文档** 的组合非常有效。
   spec 文档 + 11 项默认决策让执行阶段几乎无回头讨论。
2. **Master-Detail + multi-tab 是「沉淀页」类视图的最佳形态**——这个模式
   未来可以复用到「智能体配置」「提交审查」等其他 list-detail 页面。
3. **Markdown 主题化作为独立 css 文件 + 自定义 hljs token 覆写**比引入外部
   hljs theme 更可控，色彩与品牌完全一致。

### 工程交付

```
新建：
  components/FilePreview/  10 个组件（2341 行）
  utils/copyCodeBlock.js + markdownTocExtractor.js  (111 行)
  styles/markdown-reader.css  (426 行)
  styles/tokens.css  +55 行 --gh-md-* 排版色板

主文件：
  views/GitResearch.vue  3573 → 3083（-490 行；template -700 行，新增 state/methods +210）

文档：
  specs/003-file-preview-reader/  spec + plan + tasks + RESULTS（4 文件）
```

参见 `specs/003-file-preview-reader/RESULTS.md` 获取完整验收矩阵。

---

## 六、控制台 panel 重构（spec-004）

> 提交日期：2026-05-17 · 4 个原子 commit + SDD 文档 · 实际 ~0.5 工作日
> 来源：`/brainstorming` 1 轮 4 决策对话锁定

### 战术沉淀

**1. 从「右下角弹窗」到「底部可折叠 panel」的范式跃迁**

原 LogConsole 用 `<v-dialog max-width="1200">` 浮在右下角，每次查日志需要
打开 → 看 → 关闭，与"边写代码边追日志"的开发节奏不匹配。重构后：
- Teleport to body + fixed bottom + slide-up transition
- 30vh 默认 + 拖拽分隔条 + localStorage 缓存 + > 85vh 自动全屏
- `Cmd/Ctrl+\`` 全局快捷键拉起 / 收起（VS Code Terminal 同款）

panel 不再"占据"屏幕，而是"驻留"在底部，开发者可以在不切换上下文的
情况下随时拉起追日志。

**2. 三维过滤管线的可组合性**

把过滤逻辑抽到 `utils/logFilter.js`：

```js
filterLogs(logs, { services, levels, query })
```

三个维度通过 `&&` 串联，每个维度是 `Set<string>`（空 Set = 显示全部）。
关键字搜索跨 message / source / level / formatted time / detail 5 个字段。
这种设计可复用到任何"多维过滤 + 搜索"场景。

**3. 虚拟滚动 + FIFO buffer 的高吞吐策略**

- `vue-virtual-scroller` + `:item-size="24"` 紧凑单行
- 内存中保留最新 5000 条，超出自动 drop 最旧
- 用户上滑后停留（followTail=false），新日志累计到 newLogsAfterScrollUp，
  浮动按钮 `↓ 跳到最新 (+N)` 一键回到底部

这套模式适用所有"实时流"场景（聊天 / 监控 / metric 流）。

**4. 关键字高亮的 XSS-safe 实现**

```js
highlightQuery(text, query)
// 内部：escapeHtml → indexOf → `<mark>` 包裹
// 仅高亮第一处（避免性能 + 视觉噪声）
// 所有非匹配文本通过 escapeHtml 转义
```

输出可以直接 v-html，零 XSS 风险。

**5. hover 行 popover 展开 vs 永久展开两种交互**

- **hover**：absolute 浮在原行上方，背景 bg-1 + shadow-md，离开自动收起
- **点击行（有 detail 时）**：toggle expandedRows Set 永久展开，显示
  `<pre>` 多行 stack trace

两种交互不冲突 —— hover 用于快速扫一行长 message，click 用于读完整 stack。

### 战略意义

spec-004 验证了**轻量 SDD + 单一原子大重构**的可行性：
- brainstorming 仅 1 轮 4 问题就锁定方向（不需要前置 grill-me 多轮）
- T03-T08 这 6 个高耦合任务通过 Write 一次性覆写（不强行拆开半成品）
- T11-T12 由 Write 覆写隐含完成（删旧 = 不写）
- T09 由组件内部 onMounted 隐含完成（不需要 MainLayout 单独注册）

实际工作量 ~0.5 人天，远低于 plan 估算的 2.5 人天 —— **当决策足够锁定 +
代码可以一次性重写时，分阶段切片反而是浪费**。

### 工程交付

```
utils/logFilter.js                148 行
styles/tokens.css                  +21 行 (--gh-console-*)
components/LogConsole.vue         879 → 995（v-dialog 0 / gh-token 108）
components/MainLayout.vue          +199 / -25（接新接口契约）
specs/004-console-panel-ui/        spec + plan + tasks + RESULTS
```

参见 `specs/004-console-panel-ui/RESULTS.md` 获取完整验收矩阵。
