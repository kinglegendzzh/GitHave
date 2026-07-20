# spec-008 tasks（用户流分片 C1-C8）

每个 Cut = 一个原子 commit，ship 一个能跑的用户流。带 [TEST] 的先写测试。

## C1 — 路由 + 骨架 + 状态契约冻结（dev gate）

- [ ] **T01** [TEST] tests/smoke/mcRouteAndShell.test.mjs：断言 router 含 `/scan-v2`、
  MemoryCardV2.vue 存在、引入 useMemoryCard
- [ ] **T02** 新建 `composables/useMemoryCard.js`：模块级单例，全字段 + 方法签名定型
  （实现占位/TODO）。冻结契约。
- [ ] **T03** [TEST] tests/unit/useMemoryCard.test.mjs：filteredRepos 过滤 / openSheet·closeSheet
  状态机 / showToast FIFO / uploadStep 步进 纯逻辑
- [ ] **T04** 新建 `MemoryCardV2.vue` 骨架 + `McEmptyState.vue`（逃生门"在 v1 打开"）
  + `McAlphaBanner.vue` + 路由 /scan-v2 → T01 转绿

## C2 — 仓库表格（alpha gate）

- [ ] **T05** [TEST] tests/smoke/mcRepoTable.test.mjs：McRepoTable 0 个 v-*、0 Material 色、
  含状态/进度/操作列
- [ ] **T06** 新建 `McRepoTable.vue`：自写 token 表（表头 + 行 + 状态 chip + 进度条 +
  操作按钮组）+ useMemoryCard.fetchRepositories 接实现 → T05 转绿

## C3 — 工具条 + 搜索 + 轮询（alpha gate）

- [ ] **T07** [TEST] tests/smoke/mcToolbar.test.mjs：McToolbar 0 v-*、含搜索/刷新/跳仓库
- [ ] **T08** 新建 `McToolbar.vue` + useMemoryCard.startAutoRefresh/stopAutoRefresh（5s）
  + 搜索过滤接通 → T07 转绿

## C4 — 登录卡（beta gate，spec-005 耦合）

- [ ] **T09** [TEST] tests/smoke/mcLoginCard.test.mjs：McLoginCard 0 v-*、0 Material 色；
  useMemoryCard.handleProtocolCallback 调 syncTokenToMain、logout 调 clearTokenInMain
- [ ] **T10** 新建 `McLoginCard.vue`：登录/未登录两态 + token 显示/复制/过期；
  useMemoryCard 搬运 login/logout/handleProtocolCallback（spec-005 链路逐字保留）→ T09 转绿
- [ ] **T11** 手测：登录 → 看 token 同步 main 日志；登出 → 看 clear；过期态正确

## C5 — Action Sheet + 构建确认（beta gate）

- [ ] **T12** [TEST] tests/smoke/mcActionSheet.test.mjs：McActionSheet Teleport + ESC +
  kind 分发；McSheetBuild 0 Material 色（purple/pink 清零）
- [ ] **T13** 新建 `McActionSheet.vue`（复用 SlActionSheet 模式）+ `sheets/McSheetBuild.vue`
  + useMemoryCard.buildIndex 接通 → T12 转绿
- [ ] **T14** 清除 purple×4 + pink×1（登录时间/激励/全量chip/更新按钮/开始构建）

## C6 — 导入 + 上传向导（rc gate）

- [ ] **T15** [TEST] tests/smoke/mcSheetsImportUpload.test.mjs：McSheetImport / McSheetUpload
  0 Material 色（9 处 orange 清零）；upload 3 步状态机
- [ ] **T16** 新建 `sheets/McSheetImport.vue` + useMemoryCard.importIndex 接通
- [ ] **T17** 新建 `sheets/McSheetUpload.vue`（3步向导：选仓库→导出→确认上传）+
  useMemoryCard.uploadIndex/uploadStep 接通 → 清除 9 处 orange → T15 转绿

## C7 — 行操作 + Toast（rc gate）

- [ ] **T18** [TEST] tests/smoke/mcToast.test.mjs：McToast 渲染；行操作齐全
- [ ] **T19** 新建 `McToast.vue` + useMemoryCard 接 exportIndex/deleteIndex/resetIndex +
  排除规则复用 ExcludeFileModal → T18 转绿

## C8 — Cutover（ga gate）

- [ ] **T20** [TEST] tests/smoke/mcCutover.test.mjs：/scan → MemoryCardV2、/scan-legacy → v1
- [ ] **T21** router cutover：/scan 指 MemoryCardV2，新增 /scan-legacy 指 v1 → T20 转绿
- [ ] **T22** 手测全流程：列表/构建/登录/导入/上传/行操作 端到端 + spec-005 链路回归
- [ ] **T23** 撰写 RESULTS.md

## 验收门禁（每 cut）

- `npm test` 全绿
- `npm run lint` 新文件 0 error
- v1 MemoryCard.vue `git diff` 为空（C8 前）
