# 技术方案：v2 前端 i18n 全面重构

> HOW：基于 spec.md 的技术实现方案。

**输入**：@spec.md
**技术栈约束**：Electron 35 + Vue 3 + Vuetify 3 + Ant Design Vue 4 + Vuex 4 + electron-vite

## 整体方案

### 思路

三层结构：
1. **基础设施层**：安装 vue-i18n@10，建立 `src/renderer/src/i18n/` 目录，提供单实例 + composable + locale 切换 action（写入 Vuex + localStorage）；在 `main.js` 注册 i18n 并早于 router；在 MainLayout 顶层包裹 `<a-config-provider :locale>` 和 Vuetify locale 同步逻辑。

2. **资源层**：建立 `locales/<lang>/<namespace>.json` 文件结构，按 **页面 / 组件** 划分命名空间（namespace），key 用 dot-path（如 `fileBrowser.toolbar.upload`）；统一管理通用文案（按钮、状态、错误）放 `common.json`。

3. **抽取层**：按页面优先级（LOC 与曝光度）依次抽取硬编码字面量到资源文件；模板用 `$t()`、`<i18n-t>`；脚本用 `useI18n().t()`；属性绑定 `:placeholder="$t('...')"`。配套工具：`useFormat`（封装 Intl 日期 / 数字 / 文件大小）。

### 受影响的层

- [ ] 主进程（`src/main/`）：**本期不动**（含中文对话框文案 — 后续单独 spec）
- [ ] 预加载（`src/preload/`）：**不动**
- [x] 渲染层（`src/renderer/src/`）：
  - 新增 `i18n/` 目录（i18n 实例、composable、locale 工具）
  - 新增 `locales/zh-CN/` 与 `locales/en-US/`
  - 新增 `utils/format.js`（封装 Intl）
  - 新增 `store/modules/locale.js`（Vuex 持久化）
  - 修改 `main.js`（注册 i18n、初始化 locale）
  - 修改 `components/MainLayout.vue`（语言切换器、a-config-provider 包裹）
  - 修改 `router/index.js`（meta.title 改用 i18n key）
  - 修改 `views3/` 全部 12 个 .vue 文件
  - 修改 `components/` 被 v2 引用的 ~20 个 .vue 文件
- [ ] Go 后端（`bin/`）：**不动**
- [x] 工程配置：
  - `package.json` 新增 `vue-i18n` 依赖
  - `eslint.config.mjs` 新增 v2 路径下禁中文字面量规则
  - `.claude/rules/vue-conventions.md` 追加 i18n 约定章节

## 目录结构

```
src/renderer/src/
├── i18n/
│   ├── index.js                  # createI18n 实例
│   ├── messages.js               # zh-CN/en-US 合并入口（import.meta.glob）
│   ├── detect.js                 # 默认 locale 检测（localStorage > navigator）
│   └── ui-libs.js                # Vuetify + Ant Design Vue locale 同步
├── locales/
│   ├── zh-CN/
│   │   ├── common.json           # 通用按钮 / 状态 / 错误
│   │   ├── layout.json           # MainLayout / 导航 / 顶栏
│   │   ├── onboarding.json
│   │   ├── fileBrowser.json
│   │   ├── modelConfig.json
│   │   ├── spaceLens.json
│   │   ├── ide.json
│   │   ├── moduleGraphs.json
│   │   ├── commitHistory.json
│   │   ├── codeRepoMgmt.json
│   │   ├── agentConfig.json
│   │   ├── quickStart.json
│   │   ├── diffViewer.json
│   │   ├── monacoDemo.json
│   │   └── components.json       # 共享组件汇总
│   └── en-US/                    # 同上对称结构
├── utils/
│   └── format.js                 # formatDateTime / formatBytes / formatNumber
├── store/modules/
│   └── locale.js                 # state.locale + setLocale action + 持久化
├── main.js                       # 注册 i18n（早于 router）
└── components/MainLayout.vue     # 增加 LanguageSwitcher + 包 a-config-provider
```

## 核心数据模型

```typescript
// src/renderer/src/i18n/index.js 暴露
interface I18nConfig {
  locale: 'zh-CN' | 'en-US';
  fallbackLocale: 'zh-CN';
  legacy: false;                  // 启用 Composition API 模式
  messages: Record<Locale, MessageSchema>;
}

interface MessageSchema {
  common: Record<string, string>;
  layout: Record<string, string>;
  fileBrowser: Record<string, string>;
  // ... 每个 namespace 一个 key
}

// Vuex store module
interface LocaleState {
  current: 'zh-CN' | 'en-US';
}

// utils/format.js
function formatDateTime(date: Date | number, opts?: Intl.DateTimeFormatOptions): string;
function formatBytes(bytes: number): string;
function formatNumber(n: number, opts?: Intl.NumberFormatOptions): string;
```

## 接口设计

### Composable API

| API | 来源 | 用法 |
|---|---|---|
| `useI18n()` | vue-i18n | `const { t, locale } = useI18n()` |
| `$t('key')` | vue-i18n 全局 | 模板 `{{ $t('common.save') }}` |
| `<i18n-t keypath="..." />` | vue-i18n 组件 | 含 HTML / 嵌套 |
| `useFormat()` | 自建 | `const { formatDateTime } = useFormat()` |
| `useLocaleStore()` | Vuex | 切换语言 + 持久化 |

### IPC 通道

本期**不引入新 IPC 通道**（locale 状态不需要主进程感知；若未来主进程要弹原生菜单，由后续 spec 解决）。

## Key 命名规范

- **结构**：`<namespace>.<region>.<element>` — 全部 camelCase
- **范例**：
  - `common.save` / `common.cancel` / `common.error.networkUnreachable`
  - `fileBrowser.toolbar.upload` / `fileBrowser.contextMenu.openInIDE`
  - `modelConfig.form.apiKey.placeholder`
- **禁止**：中文 key（`保存`）、纯英文长句作 key（`pleaseClickHereToContinue`）
- **复数**：`commitHistory.summary | no commits | one commit | {count} commits`

## 关键流程图

```
应用启动
   └─ main.js
       ├─ detect.js: localStorage > navigator.language > zh-CN
       ├─ createI18n({ locale, messages })
       ├─ app.use(i18n)
       ├─ app.use(store)       ← locale module 从同一 detect 初始化
       ├─ app.use(router)
       └─ app.mount

用户点击切换语言
   └─ LanguageSwitcher.vue
       ├─ store.dispatch('locale/set', 'en-US')
       │     ├─ commit mutation 改 state
       │     ├─ localStorage.setItem('githave.locale', 'en-US')
       │     ├─ i18n.global.locale.value = 'en-US'
       │     ├─ Vuetify locale.current.value = 'en'
       │     └─ AntdConfigProvider locale = enUS  (响应式 ref 切换)
       └─ 整个应用 reactive 重渲染
```

## ASCII 布局（MainLayout 集成点）

```
┌──────────────────────────────────────────────────┐
│  GitHave   [Repo▾]  ........  [🌐 Lang▾] [🌙]  │  ← LanguageSwitcher 在右上
├──────────────────────────────────────────────────┤
│ NavRail │                                        │
│ • Home  │       <router-view />                  │
│ • Repo  │   (全部 v2 页面在 <a-config-provider   │
│ • IDE   │     :locale="antdLocale">  包裹下)     │
│ • Cfg   │                                        │
└──────────────────────────────────────────────────┘
```

## 实施阶段

| 阶段 | 内容 | 产物 |
|---|---|---|
| **Phase A：基建** | 安装依赖、i18n 实例、Vuex module、MainLayout 切换器、Vuetify/AntD 联动、format 工具、一个 pilot 页面（DiffViewer 最小） | 1 PR：基建 + DiffViewer + 走通所有验证 |
| **Phase B：核心页面** | FileBrowser / ModelConfig / SpaceLens / IDE / ModuleGraphs / OnboardingGuide | 6 PR（每页 1 PR，可并行） |
| **Phase C：辅助页面** | CommitHistory / CodeRepoManagement / AgentConfig / QuickStartTimeline / MonacoDemo | 5 PR（每页 1 PR，可并行） |
| **Phase D：共享组件** | components/ 下 v2 引用的所有 .vue（按目录拆 2-3 PR） | 2-3 PR |
| **Phase E：收口** | router meta.title 完善、ESLint 禁中文规则升级、cookbook 文档、CI 校验 | 1 PR |

## 风险与权衡

| 风险 | 影响 | 缓解 |
|---|---|---|
| 切换语言后已挂载的对话框文案不更新 | UX 差 | 全部用 reactive `$t()`，不在 setup 顶层求值；Composition API 模式（`legacy: false`） |
| 翻译质量低（机翻不通） | 海外用户感知差 | 首版用机翻+开发审校；后续接入人工 review；保留 fallback 到 zh-CN |
| 巨型页面（FileBrowser 8.3k LOC）抽取耗时 | 单 PR 太大不可审 | 拆 toolbar / table / contextMenu / dialogs 子区段，每子区段一个 commit |
| Vuetify locale 与 Ant Design Vue locale 不同步 | 部分组件文案残留 | 统一在 store.locale/set 内集中切换全部库 |
| ESLint 中文字面量规则误伤代码注释 | lint 噪音 | 规则只检查 `<template>` + 字符串字面量，跳过注释；初期 warning 不 error |
| i18n key 重命名后散落引用难追 | 维护成本 | 命名空间隔离 + key 必须以 namespace 开头；提供 grep 命令模板 |
| Monaco / Mermaid / D3 内嵌文字 | 第三方控制力弱 | Monaco 使用自带 locale；Mermaid / D3 输入字符串前先 `t()` |
| 现有 `toLocaleString()` 行为变更 | 时间显示样式变 | 用 `formatDateTime` 统一封装；保留默认参数与旧行为一致 |

## 待决策项

> 需用户拍板：

- [ ] **vue-i18n 版本**：推荐 `^10`（最新稳定，Composition API 首选）；备选 `^9.14`（更兼容旧 setup 写法）— **推荐 10**
- [ ] **资源文件格式**：JSON（推荐，工具支持好）/ YAML（更易写但需要 loader）/ JS 文件（最灵活但难做翻译外包）— **推荐 JSON**
- [ ] **是否懒加载 namespace**：全量打包（简单，初始体积大 ~80 KB / 语言） vs 按路由动态 import — **推荐全量，体积可忽略**
- [ ] **语言切换器放哪里**：MainLayout 顶部 vs 仅在 ModelConfig 设置页 vs 两处都有 — **推荐 MainLayout 顶部 + ModelConfig 联动**
- [ ] **en-US 翻译来源**：机翻打底 + 人工修订 vs 一次性人工 vs 等翻译团队 — 建议 **机翻打底 + 主流程人工校对**
- [ ] **ESLint 禁中文规则上线时机**：Phase A 就开（强约束新代码）vs Phase E 收口才开 — **推荐 Phase A 开 warning，Phase E 转 error**
- [ ] **route meta.title 是否参与 i18n**：是（统一）vs 否（路由层不动）— **推荐参与**
