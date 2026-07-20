# spec-005 实施 plan

## 技术方案

### 鉴权数据流（目标）

```
[GitHave 远端登录]
       │ 返回 { token, expires, ... }
       ▼
[localStorage.githave_login_data]
       │
       ├──► window.electron.setApiToken(token)  ──► main 进程
       │                                              │
       │                                              ├─ 内存 currentApiToken
       │                                              └─ 持久化到 bin/config.yaml::api_token
       │
       └──► axios.interceptors.request   ──► Authorization: Bearer <token>
                                              │
                                              ▼
                               fm_http(进程，env API_TOKEN 兜底)
                                              │
                                              ├─ 中间件：解析 Authorization → TokenManager
                                              └─ LLM 调用：TokenManager.Get → 远端 api.githave.com
```

优先级：**Authorization header（热更新）> env API_TOKEN（启动时） > config.yaml::api_token（持久化兜底）**

### 关键文件 / 模块

| 新建 | 用途 |
|---|---|
| `src/main/lib/apiTokenStore.js` | main 进程内 token 状态机：set/clear/get + persist to config.yaml + 纯函数便于 unit test |
| `src/renderer/src/utils/authHeader.js` | renderer 端 token 读取 helper（从 localStorage 取 + Bearer 拼接 + 过期判断） |
| `tests/unit/apiTokenStore.test.mjs` | apiTokenStore 纯函数测试 |
| `tests/unit/authHeader.test.mjs` | renderer authHeader 测试 |
| `tests/smoke/preloadBridge.test.mjs` | 静态扫 preload/index.js 断言 setApiToken/clearApiToken/getApiToken 已暴露 |
| `tests/smoke/ipcRegistration.test.mjs` | 静态扫 main/index.js 断言 IPC handler 已注册 |
| `tests/smoke/axiosInterceptor.test.mjs` | 静态扫 service/api.js 断言 interceptor 已挂载 |
| `tests/smoke/configYamlShape.test.mjs` | 解析 bin/config.yaml 断言 4 个顶层字段存在 |

| 改动 | 改什么 |
|---|---|
| `bin/config.yaml` | 顶层补 `api_url_simple` 字段 |
| `src/main/index.js` | 引入 apiTokenStore；注册 IPC handlers；start-fm_http spawn env 注入 API_TOKEN |
| `src/preload/index.js` | 显式列 `setApiToken` / `clearApiToken` / `getApiToken` |
| `src/renderer/src/service/api.js` | fm/fm_long/fm_config 三实例加 request/response interceptor |
| `src/renderer/src/views/MemoryCard.vue` | 登录写 token / 登出清 token / 协议回调 |
| `src/renderer/src/views3/OnboardingGuide.vue` | 登录写 token / 协议回调 |
| `src/renderer/src/views3/ModelConfig.vue` | v2 登出清 token + PUT 字段白名单 |
| `src/renderer/src/views3/AgentConfig.vue` | PUT 字段白名单 |
| `src/renderer/src/App.vue` 或 启动入口 | mounted 时从 localStorage 还原 token → setApiToken |

### IPC 通道

| 通道 | 方向 | 入参 | 返回 |
|---|---|---|---|
| `api-token:set` | renderer → main | `{ token: string }` | `{ ok: boolean, error?: string }` |
| `api-token:clear` | renderer → main | `{}` | `{ ok: boolean }` |
| `api-token:get` | renderer → main | `{}` | `{ token: string }`（用于启动期诊断；不写入 winston）|

命名遵循 `.claude/rules/electron-architecture.md` 的 `<domain>:<action>` 约定。

### 安全 / 日志

- token 不进 winston `log()`、不进 console.log 整 env dump
- spawn 调试日志（`main/index.js:2536-2541`）只打长度（`API_TOKEN length=NNN`）不打值
- preload `setApiToken` 不在 console 打 token

### 测试策略

| 类型 | 范围 |
|---|---|
| **Unit** | 纯函数：apiTokenStore.set/clear/get、authHeader.bearerOrEmpty、authHeader.isTokenValid |
| **Smoke** | 静态文件扫描：grep + 断言关键字符串存在（IPC handler 已注册、interceptor 已挂、preload 已暴露、config.yaml 字段齐全） |
| **手测** | `npm run dev` 跑通：登录 → 构建索引 → 登出三个核心路径 |

不写 Vue 组件渲染测试（避免引入 @vue/test-utils + happy-dom 重依赖）。

## 风险与回滚

- **R1**：本地表单 PUT 缺字段抹平 → D3 任务专门处理；smoke 测试断言字段在
- **R2**：fm_http 启动时 env 绑定 → renderer 侧装 interceptor 保证热更新；spawn 也注入兜底
- **R3**：双通道冗余 → 视作容灾，保留
- **R4**：token 日志泄漏 → 实施时 grep `winston.log` / `console.log` 周围确认未打全值
- **回滚**：所有改动可分原子 commit；如需回滚单步，按 commit 顺序 revert
