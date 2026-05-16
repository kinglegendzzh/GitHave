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
