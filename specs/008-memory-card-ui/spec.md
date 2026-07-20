# spec-008 上下文索引（MemoryCard /scan）UIUX 现代化

> 编号：008
> 编写日期：2026-05-23
> 策略：路由级双轨 + 用户流分片（C1-C8），完全复用 spec-002 v2 验证有效的打法
> 触发：全局 UIUX 盘点发现 `/scan`（上下文索引）仍是 v1 Vuetify 单体，14 处
> Material 硬编码色（全场最高）、5 个 Vuetify 弹窗、163 个 v-组件、几乎无 token。

## 用户故事

**作为** GitHave 用户
**当** 我打开「上下文索引」页管理仓库索引
**期望** 界面与 v2 其它页（脉络感知 / 空间透镜 / 模型配置）视觉一致：token
驱动配色、统一右侧 sheet、自写表格，而不是一堆刺眼的紫/橙/粉色按钮和割裂的弹窗

**附带场景**：

1. 看仓库列表 + 各仓库索引状态/构建进度（页面主体，自写 token 表）
2. 对某仓库构建索引 → 右侧 sheet 弹出确认（替换原 dialogVisible）
3. 登录 / 登出 GitHave AI（登录卡，token 同步逻辑零改，仅重塑外观）
4. 从 GitHave 导入开源项目索引 → 右侧 sheet（替换原 importDialogVisible）
5. 上传本地索引到 GitHave → 右侧 sheet 3 步向导（替换原 uploadIndexDialogVisible）
6. 行内操作：导出 / 删除 / 重置 / 编辑排除规则
7. 5 秒自动刷新构建进度（轮询，行为不变）

## 验收标准

| # | 验收点 | 验证 |
|---|---|---|
| AC1 | `/scan` 默认渲染 MemoryCardV2；v1 可在 `/scan-legacy` 访问（cutover 后）| 路由 + 手测 |
| AC2 | v1 `MemoryCard.vue` 整轮零改动（git diff 为空）| `git diff` |
| AC3 | 所有 Mc* 子组件 0 个 Vuetify v-* 组件、0 个 Material 色名 | grep |
| AC4 | 14 处 Material 色（purple×4 / pink×1 / orange×9）在 v2 中全部消除 | grep |
| AC5 | 3 个弹窗（build/import/upload）统一为 McActionSheet kind 分发 | 代码 review |
| AC6 | 登录卡 token 同步：handleProtocolCallback 调 syncTokenToMain、logout 调 clearTokenInMain（spec-005 链路不破）| 代码 grep + 手测 |
| AC7 | 所有 Mc* 只从 useMemoryCard 读写状态（不互相 props 直传业务 state）| 代码 review |
| AC8 | 永远无假按钮：未实现 kind 用 McEmptyState 占位 + 逃生门 | 手测 |
| AC9 | 自动刷新轮询行为与 v1 一致（5s，仅当前页可见仓库）| 手测 |
| AC10 | `npm run lint` 在所有新建文件上 0 error | CI |
| AC11 | MemoryCardV2.vue 主文件 < 450 行（编排为主，业务在 composable/子组件）| wc -l |

## 非功能要求

- **向后兼容**：v1 永远可切回（C8 前 /scan-v2，C8 后 /scan-legacy）
- **spec-005 不破**：token 同步链路逐字搬运，不碰 service/api.js、不碰 main 进程
- **零新依赖**：复用 Vue 3 + 现有 token 系统；测试用 node:test
- **状态契约铁律**：useMemoryCard C1 前定型，后续 cut 只扩展行为不破 schema

## 边界 / 不在范围

- 不改 v1 MemoryCard.vue 业务逻辑（仅 cutover 时改路由）
- 不改 service/api.js / 不改 main 进程 / 不改 preload
- 不改 ExcludeFileModal 组件（已是独立组件，直接复用）
- 不实现新业务功能（纯 UIUX 重构，行为等价）
- 不动 spec-005 的 githaveTokenSync.js（只调用，不改）

## 已知风险

- **R1**：登录卡 token 逻辑复杂（过期判断 / 显示切换 / 复制 / 协议回调），搬运
  时易漏分支 → C4 单独成 cut，逐行对照 v1，手测登录/登出/过期三态
- **R2**：上传 3 步向导状态机（uploadStep 1→2→3 + 导出 + 上传）→ C6 单独 section，
  状态进 useMemoryCard 统一管
- **R3**：5s 自动刷新轮询若在 v2 重复挂载会双倍请求 → useMemoryCard 单例保证只一份
- **R4**：仓库列表表格信息密度高（状态/进度/操作多列）→ 自写 token 表需保证可读性
  不输 v-data-table
- **R5**：spec-005 链路回归 → C4/C8 必测登录后构建索引不丢 token

## 引用

- spec-002 v2 strategy（RESULTS.md / plan.md）：路由双轨 + C1-C8 + 三铁律模板
- spec-005 githaveTokenSync.js：syncTokenToMain / clearTokenInMain（C4 复用）
- v1 源：src/renderer/src/views/MemoryCard.vue（19 业务函数 / 24 ref / 5 弹窗）
