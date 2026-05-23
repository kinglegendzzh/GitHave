# spec-006 向量引擎显式化 + UI 切换

> 编号：006
> 编写日期：2026-05-23
> 触发：spec-005 验收过程中发现新版 fm_http (flashmemory commit 1097242,
> 2026-05-06) 把请求体的 `faiss: true` 字段当作未知字段静默丢弃；服务端
> `config.GetEngine()` 在 yaml 未声明时默认走 zvec，但启动期的
> `useZvec := cfg.ZvecConfig.Engine == "zvec"` 在 yaml 空时为 false，会
> 照样 spawn 一个用不到的 Python Faiss HTTP 进程。启动期与运行期决策
> 不一致，造成隐性资源浪费 + 用户对"现在用的是哪种引擎"困惑。

## 用户故事

**作为** GitHave 用户
**当** 我打开"模型与环境配置"页
**期望** 能清楚看到当前向量引擎是 Faiss 还是 Zvec、能一键切换、且切换
后索引服务自动重启，不需要我自己折腾命令行或重启应用

**附带场景**：

1. 默认装机 → 走 Faiss（与历史行为一致；Python Faiss HTTP 服务在 5533
   端口拉起；renderer 请求显式带 `engine: "faiss"`）
2. 切换到 Zvec → fm_http 自动重启，启动时跳过 Faiss spawn，省一个 Python
   进程；renderer 接口请求开始带 `engine: "zvec"`
3. 切换后已有的 `.gitgo/zvec_collections` 或 faiss 索引文件保留不动，UI
   给出红色横幅"需要对每个仓库重新执行『构建索引』"
4. 高级调校：用户可以改 dimension（适配 embedding 模型）/ metric_type /
   python_path / query_threads / optimize_on_build
5. 切换期间（≤ 30s）页面 disable 保存按钮 + 显进度，超时给红色 snackbar

## 验收标准（必须满足）

| # | 验收点 | 验证方式 |
|---|---|---|
| AC1 | `bin/fm.yaml::zvec_config` 6 字段全部显式声明，engine 默认 `faiss` | 文件 diff + smoke 测试 |
| AC2 | renderer 调 fm_http 的接口请求体含 `engine` 字段、不再含 `faiss: true`。覆盖最少 3 处：`buildIndex` / `searchCode` / `service/api.js:331` 第三处 `faiss: true`。后续若新增 fm/fm_long.post 调用也按此约定 | smoke grep + 代码 review |
| AC3 | engine 字段来源 = `useEngineConfig` store（首屏 getFmConfig 缓存，updateFmConfig 后刷新） | unit 测试 + 代码 grep |
| AC4 | ModelConfig.vue 新增「向量引擎」段，折叠态显当前 engine/dimension/metric，展开后 6 字段表单 | 手测 |
| AC5 | 表单当前 engine 值 ≠ 已保存 engine 值时，红横幅"需重建索引"出现（保存后红横幅消失） | 手测 |
| AC6 | 保存按钮触发完整重启编排：updateFmConfig → stopFmHttp → 等 `RESTART_DRAIN_MS=1500ms` → startFmHttp → poll checkFmHttpHealth（间隔 1s，超时 `RESTART_HEALTH_TIMEOUT_MS=30000ms`）。两个时间常量定义在 plan.md 的 `engineConfigDefaults.js` 中 | unit 测试编排函数 + 手测 |
| AC7 | 重启失败 / 超时：snackbar 红色提示 + 按钮恢复可点 | 手测 |
| AC8 | 表单校验：dimension > 0、query_threads 1-16、python_path 非空 | unit 测试纯函数 |
| AC9 | `npm test` 全绿；`npm run lint` 0 新增 errors | CI |
| AC10 | App.vue mounted 时调 useEngineConfig.load() 预热缓存（与 restoreTokenAtStartup 同位置） | 代码 grep |

## 非功能要求

- **零依赖测试**：继续用 Node 18+ 内置 `node:test`
- **TDD**：纯函数（engineDefaults / 表单校验 / 重启编排）先写测试再写实现
- **向后兼容**：旧索引文件不删；旧 `faiss: true` 字段从 renderer 彻底移除（服务端早已忽略，没人在乎）
- **与 spec-005 共存**：fm_http 重启时 apiTokenStore 注入 API_TOKEN 的链路保持不变（spec-005 C1）
- **不引入新依赖**：UI 组件用 Vuetify 3 现有控件（v-radio-group / v-text-field / v-switch / v-select / v-alert）

## 4 个关键决策（brainstorming 阶段确认）

| # | 决策 | 选项 |
|---|---|---|
| D1 | 切换生效时机 | **保存后自动重启 fm_http** |
| D2 | UI 暴露字段 | **6 字段全暴露**（engine + dimension + metric_type + python_path + query_threads + optimize_on_build） |
| D3 | 旧索引文件处理 | **保留不动 + UI 红横幅警告** |
| D4 | renderer engine 来源 | **从 fm.yaml 单一真相读** |

## 边界 / 不在本 spec 范围

- 不动 flashmemory 二进制（约定）
- 不实现"按仓库覆盖引擎"——全局一份配置即可
- 不实现"切换时自动重建所有仓库索引"——用户手动触发
- 不实现"自动清理旧引擎索引文件"——保留不动
- 不修改 spec-005 的 token 同步链路（仅复用其 stopFmHttp/startFmHttp + apiTokenStore）

## 已知风险

- **R1**：updateFmConfig 是整对象 PUT；spec-005 的 `mergeAuthFieldsBeforePut` 白名单只覆盖 `api_token / api_url / api_model / api_url_simple` 4 个鉴权字段（见 `src/renderer/src/utils/configAuthMerge.js`）。本 spec 的 `zvec_config` 是嵌套对象，不在白名单上，应按普通字段透传。验证步骤：(a) 写一条 unit 测试 mock `mergeAuthFields(local, server)`，断言 `local.zvec_config` 字段被原样保留；(b) 实施后跑一次 dev，DevTools Network 抓 PUT /c/config 请求 body 确认 zvec_config 完整出现
- **R2**：重启 fm_http 期间 ≈ 10s 索引服务不可用 → UI 显式 disable + spinner，避免用户误触发"构建索引"
- **R3**：dimension 与 embedding 模型不匹配（如 dim=384 配 BGE-1024）会导致 cosine 相似度 ≈ 0.6 全场 → tooltip 给推荐值提示，但不强制校验（用户自由度优先）
- **R4**：切换后 renderer 缓存未刷新会导致请求带旧 engine → 强约束 updateFmConfig 成功 + 重启完成后才刷新 store
- **R5**：fm_http 启动失败时（如 5533 端口被占）poll 永远拿不到 200 → 30s 超时保护

## 引用

- spec-005 `RESULTS.md` § "已知遗留" 末段：启动期 / 运行期决策不一致
- flashmemory `cmd/app/fm_http.go:148-164`：useZvec 判断 + Faiss spawn
- flashmemory `cmd/app/fm_http.go:2034-2074`：buildIndexHandler 请求 schema + Engine fallback
- flashmemory `config/config.go:199-208`：ZvecConfig struct 6 字段定义
- flashmemory `config/config.go:450-456`：GetEngine 默认 `"zvec"` 兜底
- githave `bin/fm.yaml:224`：当前 `zvec_config: {}`（空，触发 zvec 默认）
- githave `src/renderer/src/service/api.js:212,239,331`：当前裸送 `faiss: true`
