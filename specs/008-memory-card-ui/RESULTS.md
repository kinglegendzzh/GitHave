# spec-008 上下文索引（MemoryCard /scan）UIUX 现代化 — 验收报告

> 完成日期：2026-06-06
> 策略：路由级双轨 + 用户流分片（C1-C8），复用 spec-002 v2 验证有效的打法
> 提交：SDD + C1-C8 共 8 个原子 commit

## TL;DR

✅ **C1-C8 全部 ship**，`/scan` 默认上线 MemoryCardV2，v1 保留在 `/scan-legacy`。
14 处 Material 硬编码色全清零，5 个 Vuetify 弹窗收敛为统一右侧 sheet 系统，
登录态 spec-005 token 同步链路逐字保留。

## Cut 落地清单

| Cut | gate | 内容 | Commit |
|---|---|---|---|
| Spec | — | spec/plan/tasks 三层文档 | `8fcdd4c` |
| **C1** | dev | /scan-v2 + useMemoryCard 契约冻结 + McEmptyState/McAlphaBanner 逃生门 | `7e2d11b` |
| **C2** | alpha | McRepoTable 自写 token 表 + fetchRepositories | `1f6e4e2` |
| **C3** | alpha | McToolbar（跳仓库/搜索/刷新）+ 5s 自动刷新轮询 | `65c87bc` |
| **C4** ⭐ | beta | McLoginCard + spec-005 token 同步逐字搬运 | `0c16c36` |
| **C5** | beta | McActionSheet + 构建确认 sheet（清 purple×4+pink×1） | `26a062f` |
| **C6** | rc | 导入 sheet + 上传 3 步向导（清 orange×9） | `9434d48` |
| **C7** | rc | 行操作全接入（导出/排除/重置/删除）+ McToast | `7cd7247` |
| **C8** | ga | cutover：/scan→v2，/scan-legacy→v1 | （本提交） |

## 自动化验收矩阵

| 指标 | 目标 | 实测 | 状态 |
|---|---:|---:|:---:|
| `npm test` 总用例 | ≥ 250 | **264** | ✅ |
| 非 bin 失败 | 0 | **0** | ✅ |
| 新建代码 ESLint errors | 0 | **0** | ✅ |
| Material 色名（v2 全套） | 0 | **0**（14 处全清） | ✅ |
| Mc* 子组件 Vuetify v-* | 0 | **0** | ✅ |
| 5 弹窗 → sheet | build/import/upload 统一 | **3 kind + ExcludeFileModal 复用 + snackbar→McToast** | ✅ |
| v1 MemoryCard.vue 改动 | 0 行 | **0**（git log 空） | ✅ |
| MemoryCardV2.vue 行数 | < 450 | **~120**（编排为主） | ✅ |
| spec-005 链路 | 不破 | **逐字保留**（C4 断言通过） | ✅ |

## 三铁律达成

1. **v1 `MemoryCard.vue` 整轮零改动** ✅
   - `git log 8fcdd4c..HEAD -- views/MemoryCard.vue` 为空
   - cutover 仅改 router 一处

2. **`useMemoryCard.js` 单例契约 C1 前冻结** ✅
   - 所有 Mc* 子组件只从 `useMemoryCard()` 读写
   - C1 后 cut 只扩展行为（接 IPC），不破 schema
   - 单例 + `__resetMemoryCardForTest` 便于单测

3. **永远无假按钮** ✅
   - C1-C4 未接入的操作用 McEmptyState/"在 v1 操作"逃生门占位
   - C5-C7 逐步替换为真实操作；C7 后逃生门全撤
   - 每个按钮都有明确动作或反馈

## 14 处 Material 色清除映射（全清零）

| 色 | 处数 | v1 位置 | v2 替换 | cut |
|---|---:|---|---|---|
| purple | 4 | 登录时间 tag / 激励 icon / 全量索引 chip / 更新按钮 | `--gh-brand`/`--gh-brand-subtle` | C4/C5 |
| pink | 1 | 开始构建按钮 | `--gh-brand` 主按钮 | C5 |
| orange | 9 | 上传流程全套（卡图标/chip/radio/loading/按钮） | `--gh-warning`/`--gh-brand` token | C6 |

## 弹窗 → sheet 映射

| v1 弹窗 | v2 去处 |
|---|---|
| 构建确认 dialogVisible | McActionSheet kind=build（McSheetBuild） |
| 导入 importDialogVisible | McActionSheet kind=import（McSheetImport） |
| 上传 uploadIndexDialogVisible | McActionSheet kind=upload（McSheetUpload 3 步向导） |
| 排除规则 excludeShow | 复用 v1 ExcludeFileModal（plan 允许） |
| vuex snackbar | McToast |

## 产出物清单

```
新建（views3 + components + composables + utils）:
  views3/MemoryCardV2.vue                       编排骨架 ~120 行
  components/MemoryCard/
    McAlphaBanner.vue / McEmptyState.vue          C1
    McRepoTable.vue                               C2（自写 token 表）
    McToolbar.vue                                 C3
    McLoginCard.vue                               C4（spec-005 耦合）
    McActionSheet.vue                             C5（sheet 容器）
    sheets/McSheetBuild.vue                       C5
    sheets/McSheetImport.vue                      C6
    sheets/McSheetUpload.vue                      C6（3 步向导）
    McToast.vue                                   C7
  composables/useMemoryCard.js                    单例契约（~870 行，含 19 方法）
  utils/memoryCardStatus.js                       C2（状态/进度纯函数）
  utils/buildEstimate.js                          C5（规模/估时纯函数）

测试（node:test）:
  unit/useMemoryCard.test.mjs                     单例/过滤/sheet/上传步进/toast/
                                                  登录态/契约完整性 等
  unit/memoryCardStatus.test.mjs                  5 用例
  unit/buildEstimate.test.mjs                     6 用例
  smoke/mcRouteAndShell / mcRepoTable / mcToolbar /
        mcLoginCard / mcActionSheet /
        mcSheetsImportUpload / mcToast / mcCutover

修改:
  router/index.js                                 +/scan-v2 +/scan-legacy，/scan→v2
  views/MemoryCard.vue                            0 改动（铁律）
```

## spec-005 协作验证（C4 ★）

- ✅ `handleProtocolCallback` 调 `syncTokenToMain`（spec-005 T16）
- ✅ `logout` 调 `clearTokenInMain`（spec-005 T18）+ 清 config api + stop/startApp/FmHttp 完整重启
- ✅ `isProcessingLogin` 重复触发守卫 + nextTick 状态翻转
- ✅ 登录态三态（已登录/过期/无）判断逐字保留

## 待人工验收（npm run dev）

1. 进 `/scan` → 默认 v2，无 banner
2. 看仓库列表 + 状态徽章 + 进度条（自写 token 表）
3. 点「构建/更新」→ 右侧 sheet 滑入确认 → 构建
4. 登录 GitHave → 看 token 同步 main 日志；登出 → 看 clear；过期态
5. 导入索引 → 看公共索引徽章 → 前往导入
6. 上传索引 → 3 步向导（选仓库→导出→确认）→ 上传
7. 行操作：导出/排除规则/重置/删除 各自二次确认 + toast
8. 进 `/scan-v2` → 看到 GA banner + 切回 v1 链接
9. 进 `/scan-legacy` → v1 原样可用

## 已知遗留 / 后续

- 自动刷新轮询精简为"仅在途仓库静默重拉"（v1 是逐仓库粒度），行为等价但实现更简
- ExcludeFileModal 仍是 v1 Vuetify 组件（plan 明确允许复用，未重写）
- 待人工跑 `npm run dev` 完成视觉 + 登录链路验收

## 关联

- spec-002 v2 strategy：路由双轨 + C 切片 + 三铁律模板
- spec-005：githaveTokenSync（C4 复用，不改）
- spec-001：`--gh-*` token 系统
