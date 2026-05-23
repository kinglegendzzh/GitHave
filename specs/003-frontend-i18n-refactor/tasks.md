# 任务分解：v2 前端 i18n 全面重构

> DO：原子任务，TDD 顺序。每任务粒度 1 个文件 / 1 个明确产出。

**输入**：@spec.md @plan.md

## 约定

- 任务编号 `T<NNN>`，按依赖顺序
- 完成勾选 `[x]`
- 奇偶交替：奇 [测试/验证]，偶 [实现]（基建阶段严格遵守，抽取阶段以页面为单位放宽）
- 每页面抽取作为一个独立任务簇，便于并行 PR

---

## 阶段 A：基础设施（必须串行先行，1 个 PR）

- [ ] **T001**：[决策] 在 `plan.md` 待决策项处确认所有 ☐ 选项（特别是 vue-i18n 版本、资源格式、切换器位置）
- [ ] **T002**：[实现] `package.json` 添加 `vue-i18n@^10`；运行 `npm install`
- [ ] **T003**：[测试] 写最小 smoke：在 `src/renderer/src/i18n/__tests__/index.test.js`（或临时调试组件）验证 `i18n.global.t('common.save')` 返回值
- [ ] **T004**：[实现] 创建 `src/renderer/src/i18n/index.js`：导出 `createI18n` 实例，legacy: false，fallback zh-CN
- [ ] **T005**：[实现] 创建 `src/renderer/src/i18n/detect.js`：localStorage > navigator.language > zh-CN
- [ ] **T006**：[实现] 创建 `src/renderer/src/locales/zh-CN/common.json` 与 `en-US/common.json`：至少含 save / cancel / confirm / delete / loading / error 等通用 key
- [ ] **T007**：[实现] 创建 `src/renderer/src/i18n/messages.js`：聚合所有 namespace（用 import.meta.glob）
- [ ] **T008**：[实现] 创建 `src/renderer/src/i18n/ui-libs.js`：导出 `syncVuetifyLocale(locale)` 与 `useAntdLocale()` ref
- [ ] **T009**：[实现] 创建 `src/renderer/src/store/modules/locale.js`：state.current、setLocale action（写 localStorage + 调 i18n + 调 ui-libs）
- [ ] **T010**：[实现] 修改 `src/renderer/src/store/index.js`：注册 locale module
- [ ] **T011**：[实现] 修改 `src/renderer/src/main.js`：app.use(i18n) 位置在 router 之前
- [ ] **T012**：[实现] 创建 `src/renderer/src/utils/format.js`：formatDateTime / formatBytes / formatNumber，读 i18n.global.locale
- [ ] **T013**：[实现] 在 `src/renderer/src/locales/{zh-CN,en-US}/layout.json` 写 MainLayout 文案
- [ ] **T014**：[实现] 修改 `src/renderer/src/components/MainLayout.vue`：增加 LanguageSwitcher（下拉），导航条文案改 `$t()`，外层包 `<a-config-provider :locale>`
- [ ] **T015**：[实现] 修改 `src/renderer/src/router/index.js`：meta.title 改为 i18n key（暂留 zh-CN 默认值兜底）
- [ ] **T016**：[实现 — pilot] 抽取 `src/renderer/src/views3/DiffViewer.vue`（最小页，147 CJK 字符）+ 配套 `locales/{zh,en}/diffViewer.json`
- [ ] **T017**：[验证] `npm run dev` 启动；切换语言；MainLayout 文案、DiffViewer 文案、路由 title 全部切换；刷新后偏好保留
- [ ] **T018**：[验证] `npm run lint` 通过

**Phase A 出口**：一个集成 PR；后续阶段在此基础上并行。

---

## 阶段 B：核心页面抽取（6 个 PR，并行）

> 每页一个 PR，独立分支。命名 `i18n/page-<name>`。

- [ ] **T101**：[实现] FileBrowser — 拆 4 commit：toolbar / file-table / context-menu / dialogs。`locales/{zh,en}/fileBrowser.json`。验证：手工点过 5 个主路径。
- [ ] **T102**：[实现] ModelConfig — 拆 3 commit：login-session / form / advanced。`locales/{zh,en}/modelConfig.json`。
- [ ] **T103**：[实现] SpaceLens — D3 内文字（tooltip / legend）也需 `t()`。`locales/{zh,en}/spaceLens.json`。
- [ ] **T104**：[实现] IDE — Monaco 右键菜单借助 Monaco 自带 locale + 自写部分 `t()`。
- [ ] **T105**：[实现] ModuleGraphs — Mermaid 渲染前先 `t()` 节点 label。
- [ ] **T106**：[实现] OnboardingGuide — 步骤标题 / 表单 / 按钮全抽。

每页任务收口验证：

- 该页面在 zh-CN 与 en-US 下分别截图
- grep `[一-龥]` 在该文件 == 0（注释除外）
- `npm run lint` 通过

---

## 阶段 C：辅助页面抽取（5 个 PR，并行）

- [ ] **T201**：CommitHistory + `commitHistory.json`（注意复数：`{count} commits`）
- [ ] **T202**：CodeRepoManagement + `codeRepoMgmt.json`
- [ ] **T203**：AgentConfig + `agentConfig.json`
- [ ] **T204**：QuickStartTimeline + `quickStart.json`
- [ ] **T205**：MonacoDemo + `monacoDemo.json`

---

## 阶段 D：共享组件抽取（2-3 个 PR）

- [ ] **T301**：components/ 根目录组件 — MarkdownViewer / VirtualTerminal / ExcludeFileModal / FileContextMenu / TipBanner / LogConsole / ProxyStatus / TonePieChart / ModePieChart / LoadingSpinner / ClipboardRepoImporter，归 `locales/{zh,en}/components.json`
- [ ] **T302**：components/ai/* — AnalysisReportModal / DemoMermaid
- [ ] **T303**：components/flow/* — EnterpriseAgent / SubmitAnalysisAgent

---

## 阶段 E：收口与防护（1 个 PR）

- [ ] **T401**：[实现] `eslint.config.mjs` 添加规则：`src/renderer/src/views3/**` 与 v2 引用的 components 内禁止中文字面量（参考 `eslint-plugin-vue-i18n` 或自写正则规则）
- [ ] **T402**：[实现] 写 `docs/i18n-cookbook.md`：如何加 key / 如何用 `<i18n-t>` / 如何处理复数与变量
- [ ] **T403**：[实现] 更新 `.claude/rules/vue-conventions.md` 追加 i18n 章节
- [ ] **T404**：[验证] CI / 本地双语全量回归 — 关键路径手工跑一遍，输出走查清单
- [ ] **T405**：[验证] 全仓 grep `[一-龥]` 在 views3 + 被 v2 引用的 components == 0（注释除外）

---

## 执行指令模板（基建阶段）

```
@specs/003-frontend-i18n-refactor/spec.md
@specs/003-frontend-i18n-refactor/plan.md
@specs/003-frontend-i18n-refactor/tasks.md

执行 T001-T018（阶段 A 基建），单 PR 提交。严格按 TDD：先 T003 写测试，再 T004 起步实现。
不要超出 plan.md 范围；遇到 plan 未覆盖的决策点停下来询问。
完成后报告：实际改动文件清单、npm run lint / npm run dev 输出、双语切换截图。
```

## 执行指令模板（页面抽取并行）

```
@specs/003-frontend-i18n-refactor/spec.md
@specs/003-frontend-i18n-refactor/plan.md
@specs/003-frontend-i18n-refactor/tasks.md

执行 T1xx（单页面）。要求：
- 仅修改对应页面 .vue + 对应 locales/{zh,en}/<ns>.json
- 抽取后 grep '[一-龥]' 该 .vue 模板与脚本部分应为 0（注释除外）
- 跑过该页面 zh-CN / en-US 两种 locale 主流程截图
- 不要触碰 i18n/、main.js、store 等基建文件
```
