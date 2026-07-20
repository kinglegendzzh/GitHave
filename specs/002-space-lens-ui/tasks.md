# 任务分解：空间透镜 UIUX 重构（v2 strategy）

> **DO**：路由级双轨 + 用户流分片，C1-C8 八刀 ship。每刀都是一个独立 commit，
> 落地后 v2 路由可演示该刀涵盖的完整用户流；v1 全程不动可一行代码切回。

**输入**：[spec.md](spec.md) + [plan.md](plan.md)（v2 修订）+ spec 001 已落地产物

## 编号规约

- 原 T21-T46 已废弃。新编号 **C1-C8**，每 cut 一个 commit
- 每 cut 完成后勾选 + 写下 commit hash + 一句话验证结果
- 任何 cut 失败 → 单独 revert 该 commit，不影响其他 cut

## 三个铁律（再贴一遍）

1. **`SpaceLens.vue` (v1) 整轮不动** — 永远是 legacy 兜底
2. **`useSpaceLens.js` 单例状态契约 C1 前冻结** — Sl* 子组件只读它，禁止互传业务 state
3. **永远不出现"假按钮"** — 未实现入口一律渲染 `SlEmptyState`，提供 "在 v1 中打开" 逃生门

---

## C1 — 路由 + 空骨架 + 状态契约 + EmptyState 基础设施

**目标**：v2 路由可访问（dev flag 才显示），空骨架渲染，`useSpaceLens` 全套字段就位，
`SlEmptyState` 组件可用。

**Ship 内容**

- [ ] 新建 `src/renderer/src/composables/useSpaceLens.js`
  - 全部 ref/computed 字段就位（按 plan.md 状态契约定稿）
  - 方法签名定型；实现暂时 `console.warn('not yet')` 占位
- [ ] 新建 `src/renderer/src/components/SpaceLens/SlEmptyState.vue`
  - Props: `{ title, hint, deepLink?, deepLinkLabel? }`
- [ ] 新建 `src/renderer/src/views3/SpaceLensV2.vue`
  - 仅 `<v-app>` + 居中 `SlEmptyState`，"🔧 SpaceLens V2 Dev Preview"
- [ ] 改 `src/renderer/src/router/index.js` 新增路由 `/space-v2/:localPath?`

**验证**：lint 过、`#/space-v2` 能看到 SpaceLensV2 渲染、v1 不受影响

**Commit hash**：_待填_

---

## C2 — SlToolbar + IPC + loading + 扫描按钮

**Ship 内容**

- [ ] 新建 `SlToolbar.vue`：仓库下拉 + 全量扫描 toggle + 主操作 + 4 ghost 次按钮
- [ ] `useSpaceLens.loadRepos()` / `triggerScan()` 接 IPC 实现
- [ ] SpaceLensV2 装上 SlToolbar，主舞台保留占位

**验证**：选仓库 → 扫描 → 进度条递进

**Commit hash**：_待填_

---

## C3 ⭐ — 旭日图 + 面包屑 + hover + 文件类型 bar + Alpha banner + v1 chip

**Aha milestone**。首次让用户看见 v2 真正的样子，**首次对外开放**。

**Ship 内容**

- [ ] 新建 `utils/sunburstRender.js`：从 v1 抽 D3 渲染纯函数
- [ ] 新建 `SlSunburst.vue` / `SlHoverBubble.vue` / `SlBreadcrumb.vue` / `SlFileTypeBar.vue` / `SlAlphaBanner.vue`
- [ ] 改 v1 `SpaceLens.vue` 工具条加 chip `✨ Try V2 →`（v1 唯一改动）
- [ ] SpaceLensV2 装齐所有 C3 组件；4 个次按钮渲染 SlEmptyState 占位卡 + 逃生门

**验证**：完整 aha 体验跑通——扫描 → 旭日图 → hover → 面包屑 → 切回 v1

**Commit hash**：_待填_

---

## C4 — zoom 钻取 + 面包屑同步 + ESC 退栈

**Ship 内容**

- [ ] `useSpaceLens.drillInto/drillUp` 实现
- [ ] 全局 ESC 监听（drillUp / closeSheet）
- [ ] SlBreadcrumb 点击中间项 → drillUp

**验证**：点扇区钻入、点面包屑回退、ESC 一层层退

**Commit hash**：_待填_

---

## C5 — SlNodeSheet（节点详情）

**升 beta**。

**Ship 内容**

- [ ] 新建 `SlNodeSheet.vue`（路径/大小/类型/AI 摘要/跳代码视窗/跳 IDE）
- [ ] 单击扇区（vs zoom）→ openNodeSheet
- [ ] SlAlphaBanner stage = `beta`

**验证**：单击扇区右侧 sheet 滑入 ≤ 250ms、ESC 关闭

**Commit hash**：_待填_

---

## C6 — SlActionSheet（palette + weight）

**Ship 内容**

- [ ] 新建 `SlActionSheet.vue` 通用容器（dynamic content by kind）
- [ ] 新建 `utils/spaceLensPalette.js`（色卡数据 + localStorage 读写）
- [ ] palette / weight 两种 kind 内容
- [ ] SlSunburst 浮动 🎨 / ⚙ icon

**验证**：🎨 → 色卡立即应用，⚙ → 权重表单生效

**Commit hash**：_待填_

---

## C7 — SlActionSheet (report / architecture / index / finder) 全接通

**升 RC**，feature parity 达成。

**Ship 内容**

- [ ] SlActionSheet 加四种 kind 内容并接 v1 同款 IPC
- [ ] 工具条 4 个次按钮 → openSheet(kind)，移除占位
- [ ] SlAlphaBanner stage = `rc`，"Full feature parity"
- [ ] 进度 / 状态推送回 toolbar 进度条

**验证**：4 个次按钮都能开 sheet 触发后台任务，完成后顶部 toast

**Commit hash**：_待填_

---

## C8 — Cutover：/space 默认 v2、v1 → /space-legacy

**Ship 内容**

- [ ] `router/index.js`：`/space` → SpaceLensV2，新增 `/space-legacy`
- [ ] v2 SlAlphaBanner 撤除
- [ ] v1 顶部加 "legacy mode" 提示条，链接回 `/space`
- [ ] 写 `RESULTS.md`

**验证**：`/space` 默认 v2、`/space-legacy` 仍可用 v1、menu / 深链接走 v2、lint 过

**Commit hash**：_待填_

---

## 完成定义

- [ ] C1-C8 全部 ship 并打勾
- [ ] `RESULTS.md` 含截图（亮 / 暗）
- [ ] `npm run lint` 通过
- [ ] v1 在 `/space-legacy` 仍能运行（一个版本周期后再删）
