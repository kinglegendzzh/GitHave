# spec-005 fm_http 新版鉴权适配

> 编号：005
> 编写日期：2026-05-23
> 触发：flashmemory 在 commit `1097242`（2026-05-06）重构了 fm_http 的鉴权机制，
> 旧的"yaml 嵌套 `*.api` 字段"通路被废弃；GitHave 端三处（renderer axios / main
> spawn env / config.yaml 顶层 api_token）没跟上，导致登录后构建索引时所有走
> `api.githave.com` 的 LLM 调用都返回 401 `authorization header is required`。

## 用户故事

**作为** GitHave 用户
**当** 我用 GitHave 账号登录后点"构建索引"
**期望** 构建过程能正常完成 LLM 增强环节，不要因为鉴权丢失被打断

**附带场景**：

1. 登录态尚未建立 → 索引服务应该能继续启动，不携带 token 时调用本地/Ollama 模型仍正常
2. 已登录 → renderer 调 fm_http 时必须带 `Authorization: Bearer <token>`，且 fm_http 启动时也持有 `API_TOKEN` env 作为冗余
3. 登出 → 内存 token / config.yaml 顶层 api_token / fm.yaml 多处 `*.api` 字段（兼容旧版）三处同时清空
4. token 过期（30 天）→ axios 拿到 401 时清 token + 弹出"重新登录"
5. 应用启动 → 若 localStorage 还有未过期 token，启动后立刻把 token 推回 main 进程内存与 config.yaml 顶层字段（防止 token 漂移）

## 验收标准（必须满足）

| # | 验收点 | 验证方式 |
|---|---|---|
| AC1 | renderer 调 fm_http (`fm` / `fm_long` / `fm_config` axios) 时若 localStorage 有 token，自动注入 `Authorization: Bearer <token>` header | curl / DevTools Network 抓包；或运行 unit test |
| AC2 | main 进程在 spawn fm_http 时把当前 token 透传到 env `API_TOKEN` | smoke 脚本：mock IPC + 断言 spawn options.env.API_TOKEN |
| AC3 | 登录成功 / 协议回调 / 应用启动三个路径都会调 `setApiToken` 把 token 推回 main 进程 | 代码 grep + 浏览器手测 |
| AC4 | 登出会清 main 内存 token + `config.yaml::api_token` + 兼容地清 `fm.yaml` 嵌套字段 | 代码 review + dev 跑通登出流程 |
| AC5 | `bin/config.yaml` 顶层包含 `api_token` / `api_url` / `api_model` / `api_url_simple` 四个字段 | 文件 diff |
| AC6 | renderer `updateConfig` / `updateFmConfig` PUT 整对象时，本地 state 显式声明 `api_token` 等字段，不会把后端已写入的 token 抹平 | unit test：mock fetch + 断言 PUT body 不缺字段 |
| AC7 | token 不会泄露进 winston 日志 / DevTools console（启动日志、spawn 调试日志要打码）| grep `winston.log`/`console.log` 相关行确认无 process.env 整 dump |
| AC8 | `npm run lint` 0 errors，预先存在的 warning 不增加 | CI |
| AC9 | `npm test` 全绿 | CI |

## 非功能要求

- **向后兼容**：仍然写 `fm.yaml` 的 `*.api` 嵌套字段（旧版 fm_http 或回滚场景能继续工作）
- **多渠道容灾**：header（最高优先级，热更新）+ env（启动时绑定）+ config.yaml（持久化）三层，按 flashmemory 新版优先级 header > env > config
- **零依赖测试**：使用 Node 18+ 内置 `node:test`，不引入 vitest/jest
- **TDD**：所有纯函数模块（apiTokenStore / axios interceptor helper）先写测试再实现

## 边界 / 不在本 spec 范围

- 不改 flashmemory 的二进制（约定 `bin/*` 由独立仓库生成）
- 不改 `bot` / `app` 子进程的鉴权（新版 fm_http.go 中间件只挂在 fm_http 上）
- 不实现 token 自动刷新（30 天过期靠手动重新登录）
- 不改 `service/api.js` 中 19151 端口的 `app` 服务（不走 fm_http 中间件）

## 已知风险（来自 plan）

- **R1**：`updateConfig` / `updateFmConfig` 是整对象 PUT，本地 state 若没声明顶层字段会回写空 → 必须 D3 加固
- **R2**：fm_http 启动时绑死 `os.Getenv("API_TOKEN")`，登录后的 token 漂移只能靠 inbound header → B1 与 C1 必须配套
- **R3**：双通道写 token（config + header）有冗余 → 视作容灾，保留
- **R4**：token 出现在日志风险 → C1 实施时做日志脱敏

## 引用

- flashmemory commit `1097242`：fm_http 鉴权中间件重写
- flashmemory `cmd/app/fm_http.go:58,113-143,190-238`：bearerToken 读取 + 中间件
- flashmemory `cmd/common/token.go:1-93`：TokenManager
- flashmemory `internal/cloud/fast_function.go:156-166,397-422`：LLM 客户端从 TokenManager 取 token
- flashmemory `config/config.go:188-192`：顶层 `ApiToken` / `ApiUrl` / `ApiModel` / `ApiUrlSimple`
