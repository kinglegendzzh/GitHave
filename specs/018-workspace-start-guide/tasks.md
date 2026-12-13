# 工作区行为切片

状态 in_progress。R2，独立审查上限一次，归主智能体统筹。禁止调整已有测试、提交或发布。

| 行为及 AC | 责任范围 | 验证及恢复 |
| --- | --- | --- |
| T1 引导与服务 AC1 | OnboardingGuide、MainLayout 健康状态、startup、对应语言资源 | 既有 startupExperienceWiring 与 tokenLifecycle，隔离渲染检查跳过和失败。变更与 Main 健康契约同步。 |
| T2 工作区与仓库 AC2/3 | MainLayout、QuickStart、QuickStartArt、views3/workspace、art-theme、CodeRepoManagement 与语言资源 | classicShellArtIslands、workspaceTabWindows、paperclipMainLayout、paperclipHostIntentTabs，隔离渲染空态和选仓。经典模式保留。 |
| T3 阅读 AC4，依赖 T2 | FileBrowser 和新计划入口 | scoped lint、SFC 编译、目标测试。受管文件不得传入普通仓库。 |

基线。上述现有测试共 28，27 通过。paperclipHostIntentTabs.test.mjs:109 已有 closeSession({resourceSessionId}) 源码匹配失败。只使用现有测试和隔离预览。不运行客户配置或发布。构建、真实 Electron、真机、打包和生产结果独立记录。

## 2026-12-13 验证

- Static 通过。9 个 Vue SFC 的 script、template、scoped style 均可单独编译，71 个工作区中英文键一致。目标 ESLint --quiet 无错误，git diff --check 通过。旧文件存在格式警告，没有对共享 WIP 做整文件格式化。
- Targeted 通过。Node 执行 tests/smoke/{classicShellArtIslands,paperclipMainLayout,startupExperienceWiring,paperclipHostIntentTabs,tokenLifecycle}.test.mjs 和 tests/security/workspaceTabWindows.test.mjs 共 28/28。基线中 closeSession 的换行导致源码断言失败，改为单独接收 Promise 后保留原拒绝处理，测试未修改。
- 隔离组件验证通过。真实 OnboardingGuide.setup 配合内存健康检查替身，覆盖服务异常不自动重启、阻止继续、手动重试、恢复健康和跳过保留模型偏好，首次初始化一次。内存工作区数据验证仅保留展示和原阅读入口所需字段，过期请求不能覆盖较新列表。代码页入口函数仅在路径完整匹配时绑定正确 ID，未匹配和受管会话均不触发操作。带仓库和无仓库的计划入口均正确。
- 隔离 Chromium 验证。使用本地 Vue、Vuetify、Ant Design 和实际工作区、引导组件，Electron 桥接与服务、目标页为替身，异步组件按单包测试加载器解包。1440×900 中文工作区、900×680 英文空态、1280×800 减少动态效果引导已目检。仓库筛选、键盘选择、切换代码路由、回到工作区、打开标签列表、带仓库 ID 的新计划、导入弹窗路由、查询失败重试和跳过导航通过。初次预览有一条依赖状态替身不完整的控制台提示，后续为本地隔离验证补齐数据。截图后修正两个图标名、引导淡入淡出和服务失败显示。
- 限制。磁盘空间不足，最终视觉微调后未重复运行 Chrome。实际 Electron、Monaco 文件交互、真实仓库服务、打包、生产均未在本切片验证。全仓构建另由主任务记录；未触碰客户数据或新增测试文件。

## 2026-12-13 主任务整体验证

用户已明确授权本节列明的既有测试契约更新。此授权覆盖先前切片的测试冻结约定，仅限下列路径和过期的契约断言。R2，审查由主控统筹，保留历史版本验证、负例与安全边界。

- tests/smoke/paperclipAssetProtocolWiring.test.mjs 校验两种受控协议各自唯一注册及启动顺序。
- tests/smoke/paperclipBootstrapWiring.test.mjs 校验共享绑定管理器的初始化与就绪顺序。
- tests/smoke/paperclipWorldControllerWiring.test.mjs 校验当前 epoch 30 的 IIFE 绑定及前身摘要。
- tests/unit/paperclip*.test.mjs 仅在已确认旧锁与当前入口冲突时，分别按冻结历史与当前发布入口核实。不得删除用例、跳过失败或放宽安全断言。按文件定向测试后全量复验。

构建与开发运行时已通过。macOS arm64 Electron 35.1.4 使用隔离配置加载 RC5，验证欢迎页、环境提示、跳过引导、工作区、打开工作台、离线禁止派工和返回。未运行用户账户或付费模型。包内宿主、签名公证、真实服务任务与其他平台尚未验证。

tests/unit/paperclipArchive.test.mjs 为上述范围的共享历史夹具，按各版冻结清单复制补丁，仅在临时目录中重放，当前生产校验器和真实补丁目录保持不变。

### 发布前验证补充

同一轮 R2。scripts/paperclip/build-core-capability-closure.mjs 的候选命令需对照锁定版本的已打补丁源码编译，保留未打补丁仓库原样。由 tests/unit/paperclipCoreCapabilityClosureCompiler.test.mjs 分开检查历史档、当前版本、错误配对及 CLI。config/electron-builder-toolchain.lock.json 只在独立核对安装工具版本、文件摘要、来源及完整性一致后同步两个输入摘要。保留签名、离线缓存与运行时校验。

用户已授权单个宿主用例 tests/paperclip/e2e/isolatedEmbed.test.mjs 校准 epoch 30 绑定。保留既有隔离及拒绝断言，以 Electron 主进程和临时宿主做端到端验证，区分本地开发运行时与正式安装包。

主任务验证记录。3 份冒烟测试 14/14，包含共用布局的扩展集 104/104。5 个临时负例均被拒绝。历史和当前 CLI 分开验证，路径正规化后 epoch 2 的 CLI 与模块一致。打包配置核实三个工具的版本、完整性和入口摘要，以及两种 Mac 架构的助手摘要，打包策略相关 26 项测试通过。此证据不包含实际分发包。

Electron 35.1.4 arm64 的 isolatedEmbed 用例已通过，加载真实 epoch 30 IIFE。验证项目、Agent、审批、返回任务、中英文热切换与销毁，销毁后活跃关联、请求及加载监听均为 0。采用临时用户目录与内存适配器，未使用真实模型或用户项目。同步复验 epoch 18/19 两项通过，旧发行摘要仍受保护。

2026-12-13 18:52，Node 22.22.1 最终重跑 node --test --test-concurrency=2 --test-reporter=spec tests/unit/*.test.mjs tests/smoke/*.test.mjs。588/588 通过，取消、跳过、待办均为 0。Core 候选 CLI 以当前 release 锁校验后重放 47 项补丁，另保留历史证据与配对失败负例。这组结果不表示安装包、公证或真实模型执行完成。


### AC4 阅读定位

RC6 离线浏览器用合成仓库打开真实 Monaco，从长文件第 24 行定位函数、退出专注模式、切到短文件。标题指示第 1 行，正文仍从第 11 行开始。共用编辑器更换正文后未重设滚动位置。按已打开的标签保存光标与滚动位置，仅在文件变化时同步，首次打开回到起始处。验证新文件、返回原标签、显式行跳转、进入同仓库计划和未触发派工。

2026-12-13 本机 RC6.2 复测通过。FileBrowser 在会话内以标签对象为键保存坐标，关闭标签即可回收，不保存源码或用户路径。真实构建的渲染器、Vue 路由与 Monaco 运行于离线 Chrome，仓库、文件、索引和 IPC 使用自造样例。第 24 行跳转、函数定位至第 33 行、专注模式、首次打开短文件首行、返回原标签第 33 行、再回短文件第 2 行均通过。新建计划带入所选仓库，输入后预览的标题和正文一致，计划和画布只有一项，未保存或派工。该文件定向 npm run lint 无错误，733 条警告，新增定位段无警告。
