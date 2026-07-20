# spec-008 技术方案

> HOW：把 MemoryCard.vue（v1 Vuetify 单体）按"路由双轨 + 用户流分片"重建为
> token 驱动的 MemoryCardV2。复用 spec-002 v2 验证有效的全部机制。

## 受影响的层

- 主进程 / 预加载：**无变更**
- service/api.js：**无变更**（只调用现有接口）
- spec-005 githaveTokenSync.js：**无变更**（只 import 调用）
- 渲染层：
  - `views/MemoryCard.vue` (v1)：**整轮不动**
  - `views3/MemoryCardV2.vue` (v2)：**新建**，编排骨架 < 450 行
  - `components/MemoryCard/*.vue`：**新建** 7 个子组件
  - `composables/useMemoryCard.js`：**新建**，单例状态契约
  - `router/index.js`：C1 加 `/scan-v2`，C8 cutover

## 目录结构

```
src/renderer/src/
├── views/MemoryCard.vue              ← v1，零改动
├── views3/MemoryCardV2.vue            ← C1 新建
├── components/MemoryCard/
│   ├── McEmptyState.vue               ← C1（占位 + 逃生门）
│   ├── McAlphaBanner.vue              ← C1（alpha/beta banner + 切回）
│   ├── McRepoTable.vue                ← C2（自写 token 表）
│   ├── McToolbar.vue                  ← C3（跳仓库/搜索/刷新）
│   ├── McLoginCard.vue                ← C4（登录卡，spec-005 耦合）
│   ├── McActionSheet.vue              ← C5（统一 sheet 容器）
│   │   └── sheets/
│   │       ├── McSheetBuild.vue       ← C5（构建确认）
│   │       ├── McSheetImport.vue      ← C6（导入索引）
│   │       └── McSheetUpload.vue      ← C6（上传3步向导）
│   └── McToast.vue                    ← C7（Toast 通知）
├── composables/useMemoryCard.js       ← C1（契约冻结）
└── styles/tokens.css                  ← 已就位
```

## 状态契约 useMemoryCard.js（C1 冻结）

模块级单例（同 useSpaceLens 模式）：

```js
let _instance = null
function createStore() {
  // —— 数据 ——
  const repoPath = ref('')
  const repos = ref([])                  // [{ id, name, localPath, hasMemoryFlash, ... }]
  const loading = ref(false)
  const refreshing = ref(false)
  const searchQuery = ref('')
  const filteredRepos = computed(...)    // 按 searchQuery 过滤

  // —— 索引状态缓存（v1 hoverApiCache + 状态 map 合并）——
  const indexStatusCache = ref(new Map()) // path → { hasIndex, functions[], progress, loading }

  // —— 登录态（spec-005 耦合，逐字搬运）——
  const isLoggedIn = ref(false)
  const loginExpired = ref(false)
  const githaveUser = reactive({ user_id, username, email, token, expires, loginTime, verified })
  const showToken = ref(false)

  // —— sheet 控制 ——
  const activeSheet = ref(null)          // 'build'|'import'|'upload'|null
  const sheetData = ref(null)

  // —— 上传向导 ——
  const uploadStep = ref(1)              // 1/2/3
  const selectedUploadRepo = ref(null)
  const uploadingIndex = ref(false)

  // —— Toast ——
  const toasts = ref([])
  function showToast(msg, tone, ttl) { ... }

  // —— 方法（C1 签名定型，实现逐 cut 接上）——
  async function fetchRepositories() { ... }      // C2
  function startAutoRefresh() / stopAutoRefresh() // C3
  async function buildIndex(repo) { ... }         // C5
  async function importIndex(...) { ... }         // C6
  async function uploadIndex(...) { ... }         // C6
  async function exportIndex / deleteIndex / resetIndex  // C7
  // 登录态（C4，调 spec-005）：
  async function login() / logout() / handleProtocolCallback(evt)
  function openSheet(kind, data) / closeSheet()
}
export function useMemoryCard() {
  if (!_instance) _instance = createStore()
  return _instance
}
```

## spec-005 耦合点（硬约束，逐字搬运）

| v1 函数 | 调用 | v2 去处 |
|---|---|---|
| `handleProtocolCallback` | `syncTokenToMain(token)` | useMemoryCard.handleProtocolCallback，调用不变 |
| `logoutGithave` | `clearTokenInMain()` + 清 config.api_token + stop/startApp | useMemoryCard.logout，逻辑搬运不改 |
| 登录卡 | token 显示/复制/过期判断 | McLoginCard，UI 重塑、逻辑搬运 |

## 弹窗 → sheet 映射

| v1 弹窗 | ref | kind | section |
|---|---|---|---|
| 构建确认 | dialogVisible | `build` | McSheetBuild（C5）|
| 导入索引 | importDialogVisible | `import` | McSheetImport（C6）|
| 上传3步 | uploadIndexDialogVisible | `upload` | McSheetUpload（C6）|
| 排除规则 | excludeShow | —（保留 ExcludeFileModal）| 直接复用 |
| snackbar | store dispatch | — | 换 McToast（C7）|

McActionSheet 容器复用 SpaceLensV2 的 SlActionSheet 模式（Teleport + 280ms slide
+ ESC + backdrop）。

## Material 色清除映射

| 色 | 处数 | v1 位置 | v2 替换 |
|---|---:|---|---|
| purple | 4 | 登录时间 tag / 激励 icon / 全量索引 chip / 更新按钮 | `--gh-brand` / `--gh-brand-subtle` |
| pink | 1 | 开始构建按钮 | `--gh-brand`（主按钮 fill）|
| orange | 9 | 上传流程全套（图标/chip/radio/loading/按钮）| `--gh-warning` 或 `--gh-brand`（按语义）|

清除时机：C5 清 purple/pink，C6 清 orange。

## Cut 计划（用户流纵切）

| Cut | ship 内容 | gate | 可独立验证 |
|---|---|---|---|
| C1 | /scan-v2 路由 + MemoryCardV2 骨架 + useMemoryCard 契约 + McEmptyState + McAlphaBanner | dev | 页面能开，显示逃生门 |
| C2 | McRepoTable 自写 token 表 + fetchRepositories | alpha | 能看仓库列表 + 状态 |
| C3 | McToolbar（跳仓库/搜索/刷新）+ 搜索过滤 + 自动刷新轮询 | alpha | 搜索/刷新可用 |
| C4 | McLoginCard（spec-005 token 同步逐字搬运）| beta | 登录/登出/过期三态 |
| C5 | McActionSheet + McSheetBuild（构建确认）| beta | 构建索引走 sheet |
| C6 | McSheetImport + McSheetUpload（3步向导）| rc | 导入/上传可用，orange 清零 |
| C7 | 行操作（导出/删除/重置/排除规则）+ McToast | rc | 全行操作可用 |
| C8 | cutover：/scan→v2，/scan-legacy→v1 | ga | 默认进 v2 |

## 测试策略

复用 spec-005/006 的 node:test 模式：
- **Unit**：useMemoryCard 纯逻辑（filteredRepos 过滤 / 上传步进 / toast FIFO / sheet 状态机）
- **Smoke**：静态扫描断言（路由含 /scan-v2、Mc* 0 个 v-*、0 个 Material 色、
  handleProtocolCallback 调 syncTokenToMain、logout 调 clearTokenInMain）

## 风险与回滚

- 每 cut 一个原子 commit，可单独 revert
- C8 cutover 是 1 行路由改动，回退即恢复 v1
- 状态契约 C1 冻结后只扩展不破坏，避免散架（上次回退根因）

## 与已有 spec 协作

- spec-002：复用路由双轨 + C 切片 + SlActionSheet/SlToast 模式
- spec-005：复用 githaveTokenSync（只调用）
- spec-001：复用 `--gh-*` token 系统
