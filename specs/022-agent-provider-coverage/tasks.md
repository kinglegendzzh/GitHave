# 022 行为验证

状态 complete（限工具链与模型清单）。R3，冻结后至多 1 次同轴独立审查，必要时一次定向复审，不另委派。

|行为|AC|验证|
|---|---|---|
|登录探针与受控派工投影|1、2|既有 toolchain 套件及新增 tests/agent-toolchains/unit/agentProviderCoverage.test.mjs，覆盖误判与非受控适配器|
|供应商与应用绑定|3|延时交叉响应、失败与作用域切换，禁止跨应用写错|
|模型来源与工具展示|4|中英文对称、只读本地工具、预设与派工区分、定向 lint|

仅新增授权范围内的供应商工具链单测，既有测试不改。基线 Node 22.22.1 聚焦 28/28，临时错误夹具中 Codex 零退出码与 Not logged in 被错误判为 authenticated。真实模型、登录、安装与生产均 Not run。

## 本地验收记录

2026-12-13，Node 22.22.1。仅包含本次工具链与模型来源的限定改动。

- AC1、2 登录探针拒绝否定、矛盾、未知状态与不明确的 API Key 后缀。受控分派严格匹配工具与适配器。运行时校验测试涵盖授权、租约、锁定版本和安装回执漂移。
- AC3 受控异步测试覆盖旧请求迟到、跨应用切换、无关资源失败、返回类型不符、空标识、重号和快照。离线 Chrome 中切换 Claude 到 OpenCode 后再释放 Claude 的迟到响应，页面仍保留 OpenCode。取消确认未发出写请求，测试替身收到确认后的目标应用为 OpenCode，随后重新读取一次状态。
- AC4 隔离构建真实 Vue 组件，在离线 Chrome 以 1170×880 中文页面和 680×800 英文页面验证。预览供应商不会写配置或读取 Ollama。点击后可展示去重后的名称，读取失败及 CC Switch 不可用时有明确提示。中英文 runtime 字段与插值名称对称。
- 测试共 45/45 通过，包含新增 6 项。前 34 项覆盖工具状态、认证、受控派工、运行环境、IPC、CC Switch，另 11 项覆盖工具锁、引导登录和执行授权。命令如下，使用支持大括号展开的 shell。

```sh
node --test tests/agent-toolchains/unit/{agentAssignmentReadiness,agentCliAuthenticationProbe,agentRuntimeManagerUi,agentToolchainPreload,agentToolchainIpc,statusProjector,agentProviderCoverage}.test.mjs tests/agent-toolchains/integration/{ccSwitchCoreManager,agentToolchainController}.test.mjs
node --test tests/agent-toolchains/unit/{lockedToolRegistry,agentCliLoginHandoff}.test.mjs tests/agent-toolchains/integration/adapterRuntimeResolver.test.mjs
```

- 静态检查通过。三份 Vue 文件可解析、编译，抽取前后的预设逐字一致。针对选定的 8 个 JS、Vue 和测试文件执行 ESLint 及限定范围的 `npm run lint` 均通过。ModelConfigV2.vue 单独按 HEAD 比对，修改前后既有 2431 条 lint 诊断，按规则、严重程度和消息统计无新增。
- Vite 隔离构建运行环境页面通过，界面测试使用本地受控接口替身。未运行完整开发进程、全量构建、真实 CLI 登录、真实供应商切换、实际模型调用、安装包、真实 Windows 或发布。设备和线上状态未知。未变更锁、权限、用户配置和端点。

入口与限制见[工具和供应商矩阵](./coverage.md)。
