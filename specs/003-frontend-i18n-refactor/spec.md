# 规范：v2 前端 i18n 全面重构（首批 zh-CN + en-US）

> WHAT / WHY：把 v2 渲染层的硬编码中文文案抽取为可切换的多语言资源，建立后续扩展第 N 种语言的工程基线。

## 一句话描述

为 v2（views3）所有页面与共享组件引入 vue-i18n 多语言体系，首批支持简体中文与英文，用户可在设置面板一键切换且偏好持久化，UI 库（Vuetify / Ant Design Vue）的内置文案与日期/数字格式同步切换。

## 背景与动机

- **当前现状**：v2 渲染层 ~41,100 个 CJK 字符全部硬编码在 .vue 模板、属性、JS 弹窗中；零 i18n 基础设施。海外/双语用户无法使用产品。
- **业务驱动**：v2 是当前主战场（views3 由 v1 迁移而来已完成 Phase 4 Batch 3），趁迁移收尾窗口期统一引入 i18n，避免后续每个新页面继续欠下国际化债。
- **范围**：
  - ✅ 包含：`src/renderer/src/views3/` 全部 12 个页面 + 被 v2 引用的 `src/renderer/src/components/` 下共享组件文案
  - ✅ 包含：Vuetify / Ant Design Vue 内置组件 locale 适配（按钮、日期选择器、表格分页等）
  - ✅ 包含：用户语言偏好持久化（localStorage）+ 设置面板切换器
  - ✅ 包含：日期 / 数字 / 文件大小等本地化格式化工具
  - ❌ 不包含：v1 (`views/`) 页面文案抽取（v1 处于维护态，仅修 bug）
  - ❌ 不包含：主进程 / 预加载层文案（`src/main/`、`src/preload/`）— 列入后续单独 spec
  - ❌ 不包含：Go 后端服务返回值（错误码、AI 回复内容） — 由后端 spec 处理
  - ❌ 不包含：RTL（从右到左）布局支持

## 用户故事

### 故事 1：英文用户首次启动

**作为** 海外开发者
**我想** 第一次启动 GitHave 时看到与系统语言匹配的 UI
**以便** 我无需学习中文即可上手

**步骤**：
1. 在英文 macOS 系统启动 GitHave
2. 首屏 OnboardingGuide 自动以英文呈现
3. 设置面板「Language」字段显示为 "English"
4. 切换到「中文」后 UI 立即重渲染为中文，无需重启

### 故事 2：现有用户切换语言

**作为** 双语用户
**我想** 随时在 zh-CN / en-US 之间切换
**以便** 我可以截图给海外同事看，或对照学习术语翻译

**步骤**：
1. 进入「设置」或顶部菜单的语言切换器
2. 选择目标语言
3. 整个应用（包括已打开的对话框、虚拟终端 banner、Monaco 编辑器右键菜单）**实时切换**
4. 重启应用后语言偏好保留

### 故事 3：日期与数字本地化

**作为** 英文用户
**我想** CommitHistory、FileBrowser 看到的时间戳是英文格式
**以便** 信息一致，不会出现「2026年1月3日 周三」混在英文界面里

**步骤**：
1. 切换到 en-US
2. CommitHistory 的提交时间显示 "Jan 3, 2026, 14:32"
3. FileBrowser 的文件大小显示 "1.2 MB"（非「1.2 兆字节」）
4. ModelConfig 的过期时间用英文相对时间："3 days ago"

### 故事 4：开发者扩展新页面

**作为** 后续接手新页面的开发者
**我想** 有清晰的 i18n key 命名规则与本地化工具链
**以便** 新页面零成本接入两种语言

**步骤**：
1. 复制现有页面的 `<script setup>` 模板，包含 `const { t } = useI18n()`
2. 在 `locales/zh-CN/<page>.json` 和 `locales/en-US/<page>.json` 同步加 key
3. CI / lint 校验：禁止在 v2 .vue 模板内出现中文字面量

## 验收标准

### 工程基线

- [ ] `npm install` 后 `vue-i18n` 出现在 dependencies
- [ ] `src/renderer/src/i18n/` 目录建立，导出 `i18n` 实例
- [ ] `main.js` 注册 `i18n` 插件且早于 router
- [ ] `useI18n()` 在任意 v2 组件 `<script setup>` 中可用
- [ ] `npm run lint` 全绿；`npm run dev` 启动正常

### 覆盖度

- [ ] `src/renderer/src/views3/**/*.vue` 模板与属性中 CJK 字面量数 == 0（通过 grep `[一-龥]` 校验）
- [ ] 被 v2 引用的 `components/` 共享组件中 CJK 字面量数 == 0
- [ ] `locales/zh-CN/` 与 `locales/en-US/` 文件结构对称；缺 key 由 fallback 兜底但开发台输出 warning
- [ ] `tooltip / placeholder / label / title / rules` 等属性全部走 `$t()`

### 交互

- [ ] 进入「设置」或 MainLayout 顶部存在语言切换器，含至少 2 个语种 option
- [ ] 切换后 UI 立即重渲染（无需刷新），含已挂载的对话框、抽屉
- [ ] 偏好写入 `localStorage` key 为 `githave.locale`
- [ ] 默认语言策略：localStorage > navigator.language（zh-* 落 zh-CN，其它 en-US）> zh-CN

### UI 库 locale 适配

- [ ] Vuetify 内置文案（datepicker 月份、 pagination「下一页」）随切换变化
- [ ] Ant Design Vue 内置文案（empty「暂无数据」、popconfirm 确认按钮）随切换变化

### 格式化

- [ ] 时间显示使用统一的 `formatDateTime(date, locale)` 工具（基于 `Intl.DateTimeFormat`）
- [ ] 文件大小使用 `formatBytes(size, locale)` 工具
- [ ] 现有 6 处 `toLocaleString()` 调用替换为统一工具

## 边界情况

- **缺 key**：en-US 暂未翻译的 key 自动回退 zh-CN 并 console.warn（不阻塞渲染）
- **嵌入 HTML 的文案**：含 `<v-icon>` 内联或链接的文案使用 `<i18n-t keypath="...">` + slot 而非字符串拼接
- **复数与变量插值**：commit 数量 "{count} commit / {count} commits" 用 vue-i18n 内置 plural rule
- **动态枚举**：仓库状态 / 文件类型等映射后端字符串（如 `"已索引"`）— 在前端建立 enum 映射表翻译，不依赖后端改字段
- **Monaco / Mermaid / D3**：第三方画布内的文字（节点 label、tooltip）— Monaco 自带 locale；Mermaid / D3 通过传入翻译过的字符串解决
- **xterm 终端 banner**：VirtualTerminal 启动提示需国际化
- **Snackbar / window.alert**：所有 `$message`、`notification.warning`、`alert()` 调用迁到 `$t()` 输出
- **路由 title**：`router/index.js` 中 `meta.title` 改为 i18n key，由 router beforeEach 翻译

## 非目标

- 不做 v1 (`views/`) 的 i18n 抽取
- 不做主进程 / 预加载层的 i18n（含系统托盘菜单、原生对话框）— 后续单独 spec
- 不做 Go 后端 API 错误信息的国际化
- 不做 RTL 布局
- 不做超过 2 种语言（首批仅 zh-CN + en-US，但 key 命名预留扩展）
- 不做 SEO / SSR（Electron 应用不需要）

## 度量

- **成功指标**：
  - v2 渲染层 CJK 硬编码字面量数 41,100 → 0
  - en-US locale 覆盖率 >= 95%（剩余 5% 用 zh-CN 兜底并标记 TODO）
  - 切换语言操作耗时 < 200ms（无白屏）
  - 新页面接入 i18n 的 cookbook < 10 行示范代码

- **失败信号**：
  - 切换后部分对话框 / 抽屉文案残留旧语言
  - 日期格式仍输出 "2026年1月3日"
  - 任一 v2 页面在 en-US 下出现中文字面量

## 相关材料

- vue-i18n 官方文档：https://vue-i18n.intlify.dev/
- Vuetify 3 i18n：https://vuetifyjs.com/en/features/internationalization/
- Ant Design Vue locale：https://www.antdv.com/components/config-provider#i18n
- 参考标杆：001-module-graphs-ui（同样涉及多页面重构，但聚焦视觉而非 i18n）
