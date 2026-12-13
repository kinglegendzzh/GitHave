# 工作台可接入的工具、供应商与模型

2026-12-13，按当前仓库的配置清单、代码路径和本地离线验证整理。工具清单有 2 个内置组件、6 个 CLI 或独立环境。只有 Codex CLI 和 Claude Code 进入 GitHave 的受控自动派工链。用户还需在自己的设备上满足工具就绪、仓库绑定、Paperclip 可用及任务本身的前置条件。

## 用户入口

- `/agent-runtimes` 查看本机工具状态、云模型预设、按需读取的 Ollama 清单。下方的 CC Switch 按工具读取已有供应商配置。切换前会要求确认应用和供应商，成功后重新读取工具状态。
- `/model` 使用既有模型配置流程。运行环境中的预设选择只改变预览，不修改地址、凭证、默认模型或某一 CLI 的设置。
- `/paperclip?mode=canvas&step=plan` 审查计划，选择就绪工具后由用户确认派工。手动认领不会自动启动 CLI。

## 工具支持深度

下表版本取自 [工具锁](../../config/agent-toolchains.lock.json)。锁覆盖 macOS 和 Windows 的 arm64 与 x64。列有版本表示仓库提供对应版本的安装描述，是否已安装、能否登录、能否执行仍按设备实际检查。

|工具|交付方式或锁定版本|登录检查与配置|Paperclip 和工作台|
|---|---|---|---|
|Paperclip|内置|由 Main 检查编排服务|项目、任务和执行编排|
|CC Switch|内置|按所选工具读取已有供应商，另有 MCP、技能和快照|配置服务，不执行任务|
|Codex CLI|0.151.0|固定登录引导及 `login status`，CC Switch 可管理既有供应商|`codex_local`，满足运行条件可自动派工|
|Claude Code|2.1.226|固定登录引导及 `auth status` 中的 `loggedIn`，CC Switch 可管理既有供应商|`claude_local`，满足运行条件可自动派工|
|OpenCode|1.18.25|固定登录引导及 `auth list` 凭证数量检查，CC Switch 可管理配置|`opencode_local` 已登记，未进入 GitHave 自动派工|
|Pi|0.84.4|有交互登录入口及 CC Switch 配置，缺少可验证的登录状态解析|`pi_local` 已登记，未开放自动派工|
|Hermes|四种平台均标记不支持|可查看或管理已有 CC Switch 配置，无可安装锁定版本|`hermes_local` 已登记，未开放自动派工|
|DeepSeek Harness|0.1.1-rc.2|独立环境的工具健康检查，无 CC Switch 应用绑定|无对应派工适配器，健康检查不验证 API 账户|

核查路径包括 [CLI 兼容性锁](../../config/paperclip-agent-cli.lock.json)、[登录引导](../../src/main/agentToolchains/AgentCliLoginHandoff.js)、[登录状态解析](../../src/main/agentToolchains/AgentCliAuthenticationProbe.js)、[Main 工具观测](../../src/main/agentToolchains/AgentToolchainMainService.js)、[本地可执行文件校验](../../src/main/agentToolchains/AdapterRuntimeResolver.js) 和 [就绪条件](../../src/main/agentToolchains/ToolchainStatusProjector.js)。

派工范围取 [受控分派映射](../../src/main/agentToolchains/AgentAssignmentReadiness.js)、[单任务服务](../../src/main/agentWorkflows/AgentWorkflowService.js)、[单任务网关](../../src/main/agentWorkflows/PaperclipWorkflowGateway.js)、[图节点协议](../../src/main/agentGraphs/AgentGraphSchema.js) 与 [画布网关](../../src/main/agentGraphs/PaperclipGraphGateway.js) 一致支持的范围。运行环境页使用 Main 提供的 `governedAdapter` 和 `ready` 计算数量。这个字段仅适用于展示，执行仍由 Main 完成权限和版本校验。

## 模型供应商与用途

[模型配置页](../../src/renderer/src/views3/ModelConfigV2.vue) 与 [运行环境页](../../src/renderer/src/views3/AgentProviderCoverage.vue) 共享[预设表](../../src/renderer/src/service/modelProviderPresets.js)。下表是配置项数量，包含路由别名、可能重复或过期的模型名。硅基流动的云端列表中也含有嵌入模型。未向任何厂商发送请求，无法据此推导实时模型目录、账号可用性或费用。

|供应商或本地来源|云端选项|嵌入选项|配置用途及示例|
|---|---:|---:|---|
|GitHave AI|3|3|分析路由 `auto`、`openai`、`qwen`，索引可选 BGE 等|
|硅基流动|12|4|DeepSeek、Qwen、Llama 等，索引含 BGE、BCE、Jina|
|阿里云百炼|11|4|Qwen 对话及代码模型，索引含 `text-embedding-v2`|
|OpenAI|7|3|含 `gpt-4o`，索引含 `text-embedding-3-small`|
|DeepSeek|2|0|`deepseek-chat`、`deepseek-reasoner`|
|火山引擎豆包|4|0|Doubao Pro 与 Lite 选项|
|Anthropic|5|0|Claude Sonnet、Haiku、Opus 选项|
|月之暗面 Kimi|3|0|Moonshot v1 选项|
|智谱 AI|6|1|GLM 选项，索引含 `embedding-2`|
|合计|53|15|9 家云端供应商，其中 5 家包含嵌入预设|
|Ollama|按设备|按设备|用户点击才读取本地模型名，不推断用途和运行状态|

[已有桌面桥](../../src/preload/index.js) 的 `listModels` 指向 [Main 的 list-models](../../src/main/index.js)。缺少 Ollama 命令时底层也可能返回空数组，页面因此提示检查安装与本地清单。该操作没有下载、运行模型或自动修改配置的步骤。

[CC Switch 摘要](../../vendor/cc-switch-core/src/main.rs) 和 [工具链接口](../../src/main/agentToolchains/AgentToolchainController.js) 只支持特定配置操作。当前供应商清单不含正在使用的模型或选中供应商 ID，无法将上述任一模型推断为某个 CLI 的实际执行模型。应用内可列出、切换或删除已有供应商配置，未新增写入密钥或添加供应商的接口。

## 后续缺口

1. 如要允许第三种自动派工工具，优先评估 OpenCode。先验证账号与目标供应商、受控运行时和取消流程，再同步升级 Paperclip 的[执行授权](../../vendor/paperclip/patches/1008-verified-cli-executable-authority.patch)、[启动约束](../../vendor/paperclip/patches/1010-held-cli-spawn-custody.patch)、GitHave 网关和图协议，并做真实设备验收。
2. Pi 需可验证的登录状态。Hermes 还需提供适配平台的锁定安装资产。DeepSeek Harness 若要自动派工还缺独立适配器及授权链。
3. 若要展示每个任务实际使用的供应商和模型，需要可脱敏的当前配置及执行回执。判断预设是否仍可用则需要用户授权的账号级验证，不能用预设名称或 CLI 安装状态代替。

本次验证范围见[检查记录](./tasks.md)。
