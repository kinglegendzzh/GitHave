# 019 任务与证据

状态 complete（限定 renderer 交付）。R2，冻结后独立审查预算 1 次，有必要时最多一次定向复审，当前不委派。仅改工作台 renderer 和中英 agent 词典。不改受保护测试，新增验证使用临时脚本和既有套件。

|行为|AC|验证|
|---|---|---|
|仓库绑定、粘贴和编辑计划|1、2|本地组件与输入边界、既有 UI 合同|
|依赖审查、双策略和确认派工|3、4|派生计算检查、使用受控桥的组件交互、graph/workflow tests|
|工作台切换和 Paperclip 导航|5|Host smoke、组件交互和中英键对称|
|范围检查|全部|定向 ESLint、npm run lint，分层报告|

Node 22.22.1 基线 36 项中 35 通过。既有 paperclipHostIntentController.test.mjs 的 ackHostIntent 源码匹配因链式换行失败。真实账户、安装包与发布均 Not run，不调用外部模型。

## 验收记录

2026-12-13，Node 22.22.1。未修改受保护测试。

- AC1、2 离线 Chrome 在现有 Vue 宿主中加载真实工作台组件，受控桥返回两个仓库。失效 ID 未查询其他仓库，重新选择后可编辑。中英四行来源、模块、目标和约束均可生成可编辑任务，取消未触发保存或派工。
- AC3、4 临时纯函数检查 18 项通过，覆盖空白与长度、目标解析、分叉汇合、环、索引、运行环境、回执节点唯一性与身份。浏览器确认自动派工缺少某个 Agent 时禁用，手动认领可用。保存返回错误仓库时未派工。确认正常提交一次，受控桥记录到一次保存和一次运行。
- AC5 浏览器校验回执任务、看板、审批、活动和费用的闭集导航，切换到简易后返回保留同一回执。手动观察 1170×810 与 740×700。首次切至画布时，节点测量可能早于 Vue Flow 视口初始化。改为监听两个初始化事件，四个节点距画布边缘最小 68 像素。
- 既有 `node --test tests/agent-workflows/unit/*.test.mjs tests/agent-graphs/unit/*.test.mjs tests/smoke/paperclip{HostIntentController,WorkspaceHost}.test.mjs` 36/36 通过。原有 ackHostIntent 调用改为先取回 Promise 再绑定诊断，保持原有行为与校验。
- `npm run lint` 通过精准 include/ignore 参数限定本次四个 Vue 组件和一个辅助 JS，0 错误、0 警告。Vite 在临时目录隔离构建工作台通过。全仓 lint、桌面开发进程、完整构建、真实账号、真实治理数据、安装包与生产均不在本组验证范围。

工作台内切换视图保留当前草稿，外部 URL 作为初始入口。未保存草稿离开页面前需确认。来源作为任务说明随用户确认提交，不主动访问外部 URL。费用与审批链接进入当前组织，未读取或设置金额。

## 018 AC4 与 019 AC1 联合回归

沿用 R2，独立审查已发现跨仓库导航缺口。允许新增 `tests/smoke/paperclipWorkspaceRetarget.test.mjs`，不修改既有测试。使用实际 Vue Router 验证工作区和阅读器从已有 A 标签打开 B、取消保护、标签历史、受管文件隔离和重复进入。另以隔离页面核查未保存草稿及可派工工具选择。验证后由主任务统筹必要的定向复审。

2026-12-13 已修复。工作区和阅读器携带的完整仓库目标优先于旧标签。路由成功后再提交活动标签、历史与选仓。未指定目标的普通工作台入口继续恢复原记录。页内选择其他仓库时以完整计划路由重新载入，草稿、打开的编辑器和导入文本由路由守卫保护。

- Node 22.22.1 定向回归 69/69 通过，其中新增 5 项覆盖首次创建与关闭、从阅读器切仓、工作区复用、前进后退与拒绝、并发选择，使用真实 Vue Router、布局方法与路由监听器。新增测试也覆盖受管文件会话或未匹配路径不能打开普通仓库计划。
- 通过命令 `node --test tests/smoke/{classicShellArtIslands,paperclipMainLayout,startupExperienceWiring,paperclipHostIntentTabs,tokenLifecycle,paperclipWorkspaceRetarget,paperclipHostIntentController,paperclipWorkspaceHost}.test.mjs tests/security/workspaceTabWindows.test.mjs tests/agent-workflows/unit/*.test.mjs tests/agent-graphs/unit/*.test.mjs`。未修改既有测试。
- 主布局、阅读器和工作台三份 Vue SFC 单独编译通过。三份 SFC 和新增测试均通过限定范围的 `npm run lint -- --quiet`，此命令不检查已有格式警告。隔离 Vite 构建通过。
- 离线 Chrome 运行实际工作台组件、Vuetify 标签及主布局导航与路由监听方法。仓库 A 的草稿在取消打开 B、取消切换阅读标签和取消页内选仓后仍可编辑，活动标签和历史不变。确认后仅加载 B，仍只有一个工作台。页内选回 A 后再从阅读页进入 B，历史正确保留 A、B、A、B。
- 同一离线环境选择 Claude Code 后确认一次，受控接口收到仓库 B 与 `toolId=claude`。Claude Code 未就绪时自动派工选项禁用，Codex 仍可选择并保存为 `toolId=codex`。未开放其他工具。服务、文件内容和执行回执为测试替身，未实际调用 CLI 或模型。完整桌面应用、实际仓库、安装包、发布均未在本次回归中执行。

### 中英文门户草稿联调

线上匿名仓库详情页填写中英文目标和两行约束，内存剪贴板替身验证成功路径和拒绝时全选回退。RC6.2 渲染器使用模拟仓库和服务，手动填入草稿。任务编辑器标题取自目标，正文与提交前核对框均逐字相同，取消后未保存或派工。英文单任务、依赖、技能、回执改用 Vue I18n 数量分支。0、1、2 和 7 四种数量共 24 项预编译文案断言、3 份现有测试的 12 项用例通过。

独立 epoch 30 arm64 运行时以隔离本机数据库、真实 requestNativeUi 和原生 Electron 进行人工任务验证。26 次接口读写，18 条活动。退回、重提、批准后任务仍在审核中，明确结束任务后再完成项目。禁用执行角色，心跳记录和费用为零。本组未验证真实 CLI、模型和支付，也未通过逐步点击完成整套事务。
