# spec-005 tasks（TDD 顺序）

每条任务 = 一个原子 commit。带 [TEST] 的为先行测试。

## Phase 0 - 测试基建

- [x] **T00** 新增 `tests/` + `npm test` 脚本（node:test）+ sanity 用例

## Phase 1 - schema 对齐

- [ ] **T01** [TEST] `tests/smoke/configYamlShape.test.mjs`：断言 bin/config.yaml 顶层有 `api_token / api_url / api_model / api_url_simple`，必先失败
- [ ] **T02** 实现：编辑 `bin/config.yaml` 补 `api_url_simple` 字段 → T01 转绿

## Phase 2 - main 进程 token 状态机

- [ ] **T03** [TEST] `tests/unit/apiTokenStore.test.mjs`：测 set/clear/get/persistToYaml 的纯函数语义；先失败
- [ ] **T04** 实现：`src/main/lib/apiTokenStore.js`，T03 转绿
- [ ] **T05** [TEST] `tests/smoke/ipcRegistration.test.mjs`：扫 main/index.js 断言 `api-token:set / :clear / :get` 已 ipcMain.handle
- [ ] **T06** 实现：main/index.js 引入 apiTokenStore + 注册三个 IPC handler，T05 转绿

## Phase 3 - preload 桥

- [ ] **T07** [TEST] `tests/smoke/preloadBridge.test.mjs`：扫 preload/index.js 断言三个方法已暴露
- [ ] **T08** 实现：preload/index.js 暴露 setApiToken/clearApiToken/getApiToken，T07 转绿

## Phase 4 - fm_http spawn env 注入

- [ ] **T09** [TEST] `tests/smoke/fmHttpSpawnEnv.test.mjs`：grep main/index.js 的 spawn fm_http 处确认 `API_TOKEN` env 已加
- [ ] **T10** 实现：main/index.js start-fm_http 拼装 env 时注入 API_TOKEN（值从 apiTokenStore 读），同步日志脱敏

## Phase 5 - renderer axios 拦截器

- [ ] **T11** [TEST] `tests/unit/authHeader.test.mjs`：测 bearerOrEmpty / isTokenValid 纯函数
- [ ] **T12** 实现：`src/renderer/src/utils/authHeader.js`
- [ ] **T13** [TEST] `tests/smoke/axiosInterceptor.test.mjs`：grep service/api.js 断言 fm/fm_long/fm_config 三实例都 attach 了 request interceptor
- [ ] **T14** 实现：service/api.js 装拦截器（request 注入 Authorization；response 401 清 token + emit 过期事件）

## Phase 6 - 登录 / 登出 / 启动同步

- [ ] **T15** [TEST] `tests/smoke/loginCallsSetApiToken.test.mjs`：grep OnboardingGuide / ModelConfig / MemoryCard / MainLayout 断言登录回调路径都调了 `setApiToken`
- [ ] **T16** 实现：在 4 处登录成功 / 协议回调写完 localStorage 后立刻 `setApiToken`
- [ ] **T17** [TEST] `tests/smoke/logoutClearsTokens.test.mjs`：grep ModelConfig 和 MemoryCard 的 logout 路径断言调了 `clearApiToken`
- [ ] **T18** 实现：登出路径调 `clearApiToken` + 同步清 config.yaml::api_token 字段
- [ ] **T19** [TEST] `tests/smoke/startupRestoresToken.test.mjs`：grep App.vue 或入口断言 mounted 时调 setApiToken（如 localStorage 有未过期 token）
- [ ] **T20** 实现：App.vue（或路由 guard）启动时还原

## Phase 7 - D3 PUT 字段白名单

- [ ] **T21** [TEST] `tests/smoke/configPutWhitelist.test.mjs`：grep OnboardingGuide / ModelConfig / AgentConfig 的 config 本地 state 初始化处，断言含 `api_token` 字段透传
- [ ] **T22** 实现：三处本地 schema 显式声明 `api_token / api_url / api_model / api_url_simple`

## Phase 8 - 验收 + 文档

- [ ] **T23** `npm test` 全绿、`npm run lint` 0 errors
- [ ] **T24** 手测：登录 → 构建索引 → 登出 → 再登录构建 索引（每一步看 fm_http 日志确认 Authorization 注入正常）
- [ ] **T25** 撰写 `RESULTS.md` 记录验收结果

## Phase 9 - 文档收尾（P1/P2）

- [ ] **T26** docs/ai.txt 或 DEVELOP.md 加一节"鉴权机制"
- [ ] **T27** .claude/rules/security.md 加"禁止把 token 写回 fm.yaml 多 *.api 字段"
- [ ] **T28** .claude/rules/electron-architecture.md 加 API_TOKEN 传递路径
