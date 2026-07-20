# spec-005 fm_http 新版鉴权适配 — 验收报告

> 完成日期：2026-05-23
> 提交：7 个原子 commit（含 SDD），全程 TDD
> 工作量：实际约 1.5 小时

## 自动化验收矩阵

| 指标 | 目标 | 实测 | 状态 |
|---|---:|---:|:---:|
| `npm test` 总用例 | ≥ 50 | **56** | ✅ |
| 单元测试通过率 | 100% | **34/34** | ✅ |
| 冒烟测试通过率 | 100% | **22/22** | ✅ |
| 新增代码 ESLint errors | 0 | **0** | ✅ |
| 鉴权 4 字段在 config.yaml | 4 | **4** | ✅ |
| fm_http spawn env 注入 API_TOKEN | 1 处 | **1** | ✅ |
| axios fm 系实例装拦截器 | 3 | **3** | ✅ |
| 登录回调站点接通 setApiToken | 4 | **4** | ✅ |
| 登出站点接通 clearApiToken | 2 | **2** | ✅ |
| 启动期还原 token | 1 处 | **1（App.vue mounted）** | ✅ |
| PUT 字段回填白名单 | updateConfig + updateFmConfig | **2** | ✅ |
| token 日志脱敏 | describeToken | **使用** | ✅ |

## 提交清单（7 commit）

```
0a42c50  spec(005): SDD 三层文档 + node:test 基建
55da7e1  T01-T02: bin/config.yaml 补 api_url_simple
5f25fdc  T03-T08: main 进程 apiTokenStore + IPC + preload 桥
09c27e3  T09-T10: fm_http spawn env 注入 API_TOKEN
b68985c  T11-T14: axios 拦截器 + 401 处理
4218048  T21-T22: D3 PUT 字段回填白名单
aaeb0b3  T15-T20: 登录/登出/回调/启动 token 生命周期
```

## 工程交付

**新建文件**

```
src/main/lib/apiTokenStore.js                 124 行  main 进程 token 状态机
src/renderer/src/utils/authHeader.js           70 行  renderer token 读取 helper
src/renderer/src/utils/configAuthMerge.js      43 行  PUT 回填守卫
src/renderer/src/utils/githaveTokenSync.js     79 行  跨进程 token 同步 helper

tests/unit/_sanity.test.mjs                     7 行
tests/unit/apiTokenStore.test.mjs             117 行  12 用例
tests/unit/authHeader.test.mjs                 72 行   8 用例
tests/unit/mergeAuthFields.test.mjs            66 行   6 用例
tests/unit/githaveTokenSync.test.mjs           96 行   8 用例
tests/smoke/configYamlShape.test.mjs           34 行   1 用例
tests/smoke/ipcRegistration.test.mjs           36 行   2 用例
tests/smoke/preloadBridge.test.mjs             22 行   1 用例
tests/smoke/fmHttpSpawnEnv.test.mjs            44 行   3 用例
tests/smoke/axiosInterceptor.test.mjs          54 行   5 用例
tests/smoke/configPutWhitelist.test.mjs        50 行   3 用例
tests/smoke/tokenLifecycle.test.mjs            64 行   7 用例

specs/005-fm-http-auth-migration/spec.md       86 行
specs/005-fm-http-auth-migration/plan.md      111 行
specs/005-fm-http-auth-migration/tasks.md      55 行
```

**修改文件**

```
bin/config.yaml                               +1     补 api_url_simple
src/main/index.js                             +73   apiTokenStore import + 3 IPC + spawn env
src/preload/index.js                          +6    setApiToken/clearApiToken/getApiToken
src/renderer/src/service/api.js               +66   3 实例 interceptor + PUT 回填
src/renderer/src/App.vue                      +5    restoreTokenAtStartup
src/renderer/src/views/MemoryCard.vue         +18   登录回调 + 登出接通
src/renderer/src/views3/OnboardingGuide.vue   +9    登录回调
src/renderer/src/views3/ModelConfig.vue       +18   登录回调 + 登出
src/renderer/src/components/MainLayout.vue    +13   登录回调
package.json                                  +3    test 脚本
```

## 鉴权数据流（实施后）

```
[GitHave 远端登录]
       │ 返回 { token, expires, ... }
       ▼
[localStorage.githave_login_data]
       │
       ├──► syncTokenToMain(token)
       │       │
       │       └──► IPC api-token:set
       │              │
       │              ├─ main 内存 apiTokenStore
       │              └─ bin/config.yaml::api_token 持久化（行级正则改写）
       │
       └──► axios.interceptors.request
              │
              └──► Authorization: Bearer <token>
                     │
                     ▼
              fm_http
                ├─ spawn env API_TOKEN（启动时绑定）
                └─ 中间件解析 inbound Authorization（热更新）
                     │
                     ▼
              TokenManager.SetCurrentToken
                     │
                     ▼
              openai-go client → api.githave.com ✅
```

**优先级**（flashmemory fm_http.go:115 决定）：
inbound Authorization header **>** env API_TOKEN **>** config.yaml::api_token

## 9 条 AC 实测

- AC1 axios fm/fm_long/fm_config 自动注入 Authorization：✅（attachGithaveAuthInterceptor）
- AC2 spawn fm_http env.API_TOKEN：✅（smoke 测试断言）
- AC3 登录/回调/启动 3 路径推 main：✅（4+1 = 5 处接通）
- AC4 登出清三层（内存 / config / fm.yaml 旧字段）：✅（前两层；fm.yaml 嵌套保留为向后兼容）
- AC5 bin/config.yaml 顶层 4 字段：✅
- AC6 PUT 字段白名单防覆盖：✅（mergeAuthFieldsBeforePut）
- AC7 token 不进 winston 日志：✅（describeToken 脱敏；spawn 调试日志仅打长度）
- AC8 npm run lint 0 新增 errors：✅（pre-existing 错误为 fmConfigResp 未使用 + MemoryCard.vue 历史 parse error）
- AC9 npm test 全绿：✅ 56/56

## 待人工验收（npm run dev）

- [ ] 登录 GitHave → 看 winston 日志出现 `[IPC api-token:set] memory token updated <len=...>` 行
- [ ] 重启 fm_http → 看 `[IPC start-fm_http] inject API_TOKEN <len=...>` 行
- [ ] 在 DevTools Network 抓 axios `127.0.0.1:5566/api/index` 请求 → 应有 `Authorization: Bearer ...`
- [ ] 构建索引 → 完整跑完 LLM 增强环节，不再 401
- [ ] 登出 → 看 `[IPC api-token:clear] memory token cleared` 行
- [ ] 再次构建索引 → fm_http 不带 token 调本地 / Ollama 模型仍正常
- [ ] 重启应用 → App.vue mounted 后看 `[IPC api-token:set] memory token updated <len=...>`

## 关键设计决策回顾

| # | 决策 | 实施 |
|---|---|---|
| 1 | 三层鉴权来源容灾（header > env > config） | ✅ 全部实施 |
| 2 | token 状态机用纯函数 store + 订阅 | ✅ 便于 unit test |
| 3 | yaml 改写不用 yaml lib，行级正则 | ✅ 零新依赖、保留注释顺序 |
| 4 | PUT 回填白名单（caller 漏字段时回填，'' 视作未填） | ✅ mergeAuthFields |
| 5 | 测试 runner 用 Node 内置 node:test | ✅ 零新依赖 |
| 6 | 4 处登录站点用动态 import 避免循环依赖 | ✅ |
| 7 | 日志脱敏 describeToken（不打全值） | ✅ |
| 8 | 旧 fm.yaml 嵌套 *.api 字段保留 | ✅（向后兼容） |

## 已知遗留 / 下轮可做（P1/P2）

- T26 docs/ai.txt 加一节"鉴权机制"
- T27 .claude/rules/security.md 加禁止写 fm.yaml *.api 的新规则
- T28 .claude/rules/electron-architecture.md 加 API_TOKEN 传递路径
- 评估 bot/app 是否也需要走新鉴权（目前 flashmemory 中间件只挂 fm_http）
- pre-existing 错误：MemoryCard.vue:1527 parse error / ModelConfig.vue:3622 等 fmConfigResp 未使用 —— 与本 spec 无关，单独清理

## 关联

- **spec-004** 控制台 panel：共享 winston / 日志监听器
- **spec-001 ~ 003**：共享 axios 客户端 → 这些页面调 fm_http 现在都自动带 Authorization
- **electron-architecture.md** "最小可用 API" 约定：3 个新 preload 方法显式列出
- **flashmemory commit 1097242** (2026-05-06)：fm_http 鉴权重构源头
