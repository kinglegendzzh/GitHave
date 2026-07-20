# spec-006 实施 plan

## 技术方案

### 数据流（目标）

```
[App.vue mounted]
       │
       ├─► restoreTokenAtStartup()       ← spec-005 已落地
       └─► useEngineConfig().load()       ← 本 spec：首屏 getFmConfig → cache
              │
              ▼
       [reactive store: { engine, dimension, metric_type, python_path,
                          query_threads, optimize_on_build }]
              │
   ┌──────────┴──────────┐
   │                     │
   ▼                     ▼
[api.js 各接口]    [ModelConfig.vue 表单]
buildIndex({engine}) 读 store    v-model 双向绑 store.draft
searchCode({engine}) 读 store          │
...                                    ▼
                              [用户点保存]
                                    │
                                    ▼
                         useEngineConfig().saveAndRestart()
                              │
                              ├─ updateFmConfig(merged with draft)
                              ├─ stopFmHttp()
                              ├─ sleep(RESTART_DRAIN_MS=1500)
                              ├─ startFmHttp(configPath)
                              ├─ pollHealth(every 1s, timeout 30s)
                              └─ store.commit(draft) + snackbar 成功 / 失败
```

### 文件清单

#### 新建（5 个源文件 + 4 个测试）

| 文件 | 行数估计 | 职责 |
|---|---:|---|
| `src/renderer/src/utils/engineDefaults.js` | ~60 | 默认值常量 + 校验纯函数（dimension/threads/python_path）+ 时间常量 RESTART_DRAIN_MS / RESTART_HEALTH_TIMEOUT_MS |
| `src/renderer/src/composables/useEngineConfig.js` | ~120 | reactive store + load/saveAndRestart 编排（接受依赖注入便于测试）|
| `src/renderer/src/composables/restartFmHttp.js` | ~70 | 纯函数化的重启编排（接 stop/start/poll 三个依赖）|
| `src/renderer/src/views3/sections/EngineConfigSection.vue` | ~260 | 折叠卡片 UI：折叠态 1 行摘要 + 展开 6 字段表单 + 红横幅 + 保存按钮 |
| `tests/unit/engineDefaults.test.mjs` | ~80 | validate / clamp 纯函数 |
| `tests/unit/restartFmHttp.test.mjs` | ~110 | 编排 mock：成功 / 启动失败 / 健康检查超时 三场景 |
| `tests/unit/useEngineConfig.test.mjs` | ~90 | load / draft / commit / rollback 语义 |
| `tests/smoke/engineFieldInRequest.test.mjs` | ~40 | grep api.js：buildIndex/searchCode 等含 `engine:` 不含 `faiss: true` |
| `tests/smoke/fmYamlEngineExplicit.test.mjs` | ~30 | grep bin/fm.yaml::zvec_config 6 字段齐全 + engine=faiss |

#### 修改（4 个文件）

| 文件 | 改动量 | 内容 |
|---|---:|---|
| `bin/fm.yaml::zvec_config` | 1 块 | `{}` → `{ engine: faiss, dimension: 384, metric_type: cosine, python_path: python3, query_threads: 4, optimize_on_build: false }` |
| `src/renderer/src/service/api.js` | ~10 行 | buildIndex / searchCode / 第三处 改为读 useEngineConfig().current.engine 注入；移除 `faiss: true` 字段 |
| `src/renderer/src/views3/ModelConfig.vue` | ~20 行 | 引入 EngineConfigSection，挂在 1.基础环境 之后；段号顺延 |
| `src/renderer/src/App.vue` | ~3 行 | mounted 调 `useEngineConfig().load()`（与 restoreTokenAtStartup 同位置）|

### 模块边界

**纯函数层**（无 Vue 依赖，可直接 node:test）：
- `engineDefaults.js` — 常量 + validators
- `restartFmHttp.js` — 接受 `{ stopFn, startFn, healthFn, sleepFn, now, drainMs, timeoutMs }` 依赖注入，返回 `Promise<{ ok, error?, attempts }>`

**组合层**（renderer 专用，依赖 vue / window.electron）：
- `useEngineConfig.js` — 包装 reactive ref + 适配 axios + window.electron 桥；导出单例

**UI 层**（Vue 组件）：
- `EngineConfigSection.vue` — 引入 useEngineConfig，绑表单，调 saveAndRestart

测试时只对纯函数 + 组合层（mock electron / axios）写 unit；UI 走 smoke + 手测。

### useEngineConfig 接口约定

```js
const { current, draft, isDirty, isRestarting, restartProgress,
        load, saveAndRestart, rollback } = useEngineConfig()
```

- `current`: reactive Readonly — 当前已保存值（与服务端 yaml 对齐）
- `draft`: reactive 可写 — 表单双向绑定
- `isDirty`: computed — `draft.engine !== current.engine` 等任一字段差异
- `isRestarting`: ref boolean — 保存按钮按下后 true，重启完成后 false
- `restartProgress`: ref string — 'stopping' / 'draining' / 'starting' / 'polling' / 'idle'
- `load()`: 从 getFmConfig 读 → 写入 current 与 draft
- `saveAndRestart()`: PUT → restartFmHttp → 成功后 current = draft
- `rollback()`: draft = current（用户取消用）

### restartFmHttp 接口约定（纯函数）

```js
async function restartFmHttp({
  stopFn,       // () => Promise<{ ok }>
  startFn,      // () => Promise<{ ok }>
  healthFn,     // () => Promise<{ healthy: boolean }>
  sleepFn,      // (ms) => Promise<void>
  now,          // () => number
  drainMs,      // default RESTART_DRAIN_MS
  timeoutMs,    // default RESTART_HEALTH_TIMEOUT_MS
  pollIntervalMs // default 1000
})
=> Promise<{ ok: boolean, phase: 'stop'|'drain'|'start'|'poll', attempts: number, error?: string }>
```

### IPC / 事件

不新增 IPC。复用 spec-005 已有：
- `window.electron.stopFmHttp()`
- `window.electron.startFmHttp(configPath)`
- `window.electron.checkFmHttpHealth()`

可选事件总线（用户取消重启场景，本期 YAGNI 跳过；超时即提示，不支持中途取消）。

### UI 细节

折叠态（默认）：
```
2. 向量引擎          [当前: Faiss · 384 维 · cosine]  [⚙ 配置]
```

点击「配置」展开：
```
2. 向量引擎
   ──────────────────────────────────────────────
   引擎类型     ◉ Faiss (传统 Python HTTP 服务, 5533 端口)
                ◯ Zvec (新版进程内向量库, 更轻量)

   向量维度     [ 384  ⬍ ]    常见: 384=MiniLM / 768=BERT / 1024=BGE / 1536=OpenAI
   距离度量     [ cosine ▼ ]  cosine / l2 / ip
   Python 路径  [ python3       ]  [检测]
   查询线程     [ 4    ⬍ ]    范围 1-16
   构建后优化   [ ◯ off ]     长耗时；适合一次构建多次查询的场景

   ⚠ 红横幅条件性显示：当 draft.engine ≠ current.engine 时
      "切换引擎后，已有 .gitgo/zvec_collections 或 faiss 索引将失效。
       保存后需要对每个仓库重新执行『构建索引』。"

   ──────────────────────────────────────────────
                              [ 取消 ]  [ 保存并重启索引服务 ]
```

保存中：按钮文字变 `重启中... (stopping/draining/starting/polling)`，按钮 disabled + spinner。

### 安全 / 边界

- python_path 允许为空 → 走 PATH 查找；非空时只做"非空 + 长度 < 1024"校验，**不**做 shell 注入校验（值最终走 yaml，不拼 shell 命令；flashmemory 子进程 spawn 用 execFile 模式）
- engine 选项限定 `'faiss' | 'zvec'`（白名单），不接受 `'memory'`（防误填，简化）
- dimension 校验 `>= 1 && <= 8192`
- query_threads 校验 `>= 1 && <= 32`
- metric_type 限定 `cosine | l2 | ip`

### 测试策略

| 层 | 覆盖 | 数量 |
|---|---|---|
| Unit | engineDefaults (validators + clamp + constants) | ~12 用例 |
| Unit | restartFmHttp (3 场景 × 边界) | ~8 用例 |
| Unit | useEngineConfig (mock electron + mock axios) | ~6 用例 |
| Smoke | api.js 注入 engine 字段、移除 faiss:true | 3 用例 |
| Smoke | bin/fm.yaml zvec_config 6 字段齐全 + engine=faiss | 2 用例 |
| Smoke | App.vue 调 useEngineConfig().load() | 1 用例 |
| Smoke | EngineConfigSection 已挂在 ModelConfig 内 | 1 用例 |
| 手测 | 端到端：默认 faiss / 切 zvec / 切回 / 重启超时模拟 | 4 场景 |

### 与 spec-005 协作

- spec-005 `apiTokenStore` 在 fm_http 重启时仍把 API_TOKEN 注入新 spawn env → 切换引擎不会损失登录态（C1 已保证）
- spec-005 `configAuthMerge` 白名单是 4 个 `api_*` 顶层字段，与 `zvec_config` 嵌套对象**完全正交**：updateFmConfig PUT 时 zvec_config 整块走普通透传，不会被吞（R1 已设测试覆盖）

## 风险与回滚

- **R1 → P0 验证**：第一条 unit 测试就要验证 mergeAuthFields 不动 zvec_config
- **R2 → UI**：重启期间按钮 disabled，避免用户重复触发
- **R3 → tooltip**：dimension 字段下方静态文案给推荐值；不强制
- **R4 → 编排顺序**：current 只在 saveAndRestart 全链路成功后才 = draft；失败时 current 不变，红横幅仍亮提示用户重试
- **R5 → 30s 硬超时**：超时即认为重启失败，弹红 snackbar，按钮恢复可点
- **回滚**：所有改动可按 tasks 顺序逐 commit revert；最差情况只需把 bin/fm.yaml::zvec_config 改回 `{}` 即可回到本 spec 之前的行为

## 模块依赖图

```
       ┌──────────────────────┐
       │  engineDefaults.js   │ ← 纯常量 + validators
       └──────────┬───────────┘
                  │
       ┌──────────▼───────────┐         ┌─────────────────┐
       │  restartFmHttp.js    │◀────────│ window.electron │
       │  （依赖注入）         │         │  stop/start/    │
       └──────────┬───────────┘         │  health         │
                  │                     └─────────────────┘
       ┌──────────▼───────────┐         ┌─────────────────┐
       │ useEngineConfig.js   │◀────────│ axios fm_config │
       │  (composable 单例)   │         │  get/updateFm   │
       └──────────┬───────────┘         └─────────────────┘
                  │
        ┌─────────┴─────────────────┐
        ▼                           ▼
┌──────────────────┐    ┌────────────────────────┐
│ api.js 接口      │    │ EngineConfigSection.vue│
│ buildIndex/      │    │ （ModelConfig 内部段） │
│ searchCode 等    │    └────────────────────────┘
│ 读 store.engine  │
└──────────────────┘
        ▲
        │ App.vue mounted: load()
```
