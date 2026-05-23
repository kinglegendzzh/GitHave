# spec-006 tasks（TDD 顺序）

每条任务 = 一个原子 commit。带 [TEST] 的为先行测试（必须先失败，再实现转绿）。

## Phase 1 — 默认值 + 校验纯函数

- [ ] **T01** [TEST] `tests/unit/engineDefaults.test.mjs`：
  - DEFAULTS 常量包含 6 个字段 + engine=faiss
  - validateDimension / validateThreads / validatePythonPath / validateMetricType / validateEngine 5 个纯函数语义
  - 时间常量 RESTART_DRAIN_MS / RESTART_HEALTH_TIMEOUT_MS 存在
- [ ] **T02** 实现 `src/renderer/src/utils/engineDefaults.js` → T01 转绿

## Phase 2 — 重启编排（纯函数，依赖注入）

- [ ] **T03** [TEST] `tests/unit/restartFmHttp.test.mjs`：
  - 成功路径：stop → drain → start → 第 1 次 poll 即 healthy → ok=true, phase='poll', attempts=1
  - 启动失败：startFn 返回 ok=false → ok=false, phase='start', error 非空
  - 健康检查超时：healthFn 一直返回 healthy=false 直到 now() 超过 timeoutMs → ok=false, phase='poll'
  - 边界：drainMs=0 / timeoutMs=0 / pollIntervalMs 与 timeoutMs 比例
- [ ] **T04** 实现 `src/renderer/src/composables/restartFmHttp.js` → T03 转绿

## Phase 3 — useEngineConfig store（composable）

- [ ] **T05** [TEST] `tests/unit/useEngineConfig.test.mjs`：
  - load() 后 current = server 返回值，draft = current 副本
  - 改 draft.engine 后 isDirty=true
  - saveAndRestart() 成功路径：current = draft, isDirty=false, isRestarting 全程 true→false
  - saveAndRestart() 失败：current 不变（仍指向旧值），isRestarting 落回 false
  - rollback() 后 draft = current
- [ ] **T06** 实现 `src/renderer/src/composables/useEngineConfig.js` → T05 转绿

## Phase 4 — bin/fm.yaml zvec_config 显式化

- [ ] **T07** [TEST] `tests/smoke/fmYamlEngineExplicit.test.mjs`：
  - 解析 bin/fm.yaml 找到 `zvec_config:` 块（不再是空对象 `{}`）
  - 6 个子键齐全：engine / dimension / metric_type / python_path / query_threads / optimize_on_build
  - engine 值 = "faiss"
- [ ] **T08** 改 `bin/fm.yaml::zvec_config`（需用户授权 protect-files hook）→ T07 转绿

## Phase 5 — service/api.js 注入 engine、移除 faiss:true

- [ ] **T09** [TEST] `tests/smoke/engineFieldInRequest.test.mjs`：
  - api.js 找不到 `faiss: true` 字面量
  - buildIndex / searchCode 函数体内含 `engine:` 字样
  - 函数从 useEngineConfig 或等价 store 读 engine（grep `useEngineConfig|getCurrentEngine`）
- [ ] **T10** 修改 `src/renderer/src/service/api.js`：
  - 引入 `useEngineConfig` 或一个轻量 `getCurrentEngine()` helper（避免组合式 API 在非 setup 里调用）
  - buildIndex / searchCode / 第三处 都注入 engine
  - 删除 3 处 `faiss: true` 字段
  - → T09 转绿

## Phase 6 — App.vue 启动期预热

- [ ] **T11** [TEST] `tests/smoke/appLoadsEngineConfig.test.mjs`：grep App.vue 含 `useEngineConfig` 或 `loadEngineConfig`
- [ ] **T12** 修改 `src/renderer/src/App.vue` mounted 调 useEngineConfig().load() → T11 转绿

## Phase 7 — EngineConfigSection.vue

- [ ] **T13** [TEST] `tests/smoke/engineSectionWired.test.mjs`：
  - 文件存在且 export default 是组件
  - 含 v-radio-group + v-text-field × 3 + v-select + v-switch 关键控件标识
  - 含红横幅条件渲染：`v-if=.*engine.*!==.*engine|isDirty`
  - 含保存按钮 + 调 saveAndRestart
- [ ] **T14** 实现 `src/renderer/src/views3/sections/EngineConfigSection.vue` → T13 转绿

## Phase 8 — 挂载到 ModelConfig.vue

- [ ] **T15** [TEST] `tests/smoke/modelConfigMountsEngineSection.test.mjs`：grep ModelConfig.vue 含 `EngineConfigSection`
- [ ] **T16** 修改 `src/renderer/src/views3/ModelConfig.vue`：import + 渲染段；段号顺延（"1. 基础环境 / 2. 向量引擎 / 3. AI 模型配置 / ..."）→ T15 转绿

## Phase 9 — 验收 + 文档

- [ ] **T17** 全量自动化：`npm test` 全绿 / `npm run lint` 0 新增 errors
- [ ] **T18** 手测 4 场景：
  - 默认 faiss → 看 fm_http 日志确认 spawn Faiss + 请求带 engine=faiss
  - 改 zvec 保存 → 看日志确认 skipping FAISS spawn + 请求带 engine=zvec
  - 改回 faiss → 看 Faiss 又起 + 请求 engine 回退
  - 模拟启动失败（如把 fm_http 二进制临时改名）→ 看 30s 超时红 snackbar + 按钮恢复
- [ ] **T19** 撰写 `RESULTS.md` 验收报告

## Phase 10 — 文档收尾（P2，可选）

- [ ] **T20** docs/ 或 DEVELOP.md 加"向量引擎切换"指引
- [ ] **T21** .claude/rules/vue-conventions.md 加"composable 单例 + 依赖注入便于测试"约定（若必要）
