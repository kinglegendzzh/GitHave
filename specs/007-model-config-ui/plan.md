# spec-007 · plan · 模型配置中心 v2 重构方案

> 输入：`spec.md`
> 决策：并行 v2 文件策略 + 组件化拆分 + composable 状态托管
> 风格基准：spec-002 SpaceLensV2 + spec-003 FilePreview

---

## 1. 架构决策

### 1.1 双轨并行（关键）

- 保留 `views3/ModelConfig.vue`（v1, 5410 行）作 fallback
- 新增 `views3/ModelConfigV2.vue` + 路由 alias：
  - `/model-config` → V2 默认
  - `/model-config-legacy` → V1 兜底
- 切到 V2 后用户可一键回 V1（侧栏入口），便于 P0-P2 期间灰度

### 1.2 文件树

```
src/renderer/src/
├── views3/
│   ├── ModelConfig.vue          ← v1 不动
│   └── ModelConfigV2.vue        ← 新（≤ 200 行壳）
├── views3/sections/             ← 已有目录
│   ├── McAssemblyHeader.vue     ← US-1 顶部步骤条 + 进度
│   ├── McEnvSection.vue         ← US-2 基础环境
│   ├── McLocalModelsSection.vue ← US-3 本地模型
│   ├── McRemoteModelsSection.vue ← US-3 云端
│   └── McAdvancedSection.vue    ← 高级配置
├── components/ModelConfig/
│   ├── ModelCard.vue            ← US-3 共用模型卡
│   ├── DependencyCard.vue       ← US-2 依赖卡
│   ├── McErrorBar.vue           ← US-5 错误条 + 重试
│   ├── McStepBadge.vue          ← 步骤状态徽章
│   └── McProgressDial.vue       ← 圆环进度
├── composables/
│   ├── useModelConfig.js        ← 状态契约（仿 useSpaceLens）
│   ├── useDependencyStatus.js   ← 依赖检测/安装
│   └── useModelOperations.js    ← 模型 CRUD/测试
└── styles/
    └── (复用 tokens.css，不新增)
```

### 1.3 状态契约（useModelConfig）

仿照 `useSpaceLens`：模块级单例，所有子组件共享。

```js
{
  // 进度
  assembly: {
    steps: [
      { id: 'env', label: '基础环境', status: 'done|active|todo|error' },
      { id: 'local', label: '本地模型', status: ... },
      { id: 'remote', label: '云端模型', status: ... },
      { id: 'advanced', label: '高级配置', status: ... }
    ],
    activeStep: 'env'
  },
  // 环境
  dependencies: [{ id, name, version, status, error }],
  installingDep: null,
  installProgress: 0,
  networkSpeed: { download, upload, interfaceName },
  // 模型
  localModels: [],
  remoteModels: [],
  selectedModel: null,
  // 高级配置 (fm_config)
  fmConfig: {},
  fmConfigDirty: false,
  // 通用
  errors: [], // McErrorBar 用
  showSheet: (kind) => void,
  retry: (errorId) => void
}
```

## 2. 实施分期

| Phase | 范围 | LOC 增量 | 风险 |
|---|---|---|---|
| **P0** spec/plan/tasks | 三件套定稿 | 0 | 低 |
| **P1** 骨架 | `ModelConfigV2.vue` + 路由 alias + Header + 4 section 空壳 | ~400 | 低 |
| **P2** 基础环境 | McEnvSection + DependencyCard + composable | ~600 | 中 |
| **P3** 模型卡共用 | ModelCard 一致化（本地 + 云端） | ~500 | 中 |
| **P4** 高级配置 | McAdvancedSection + 表单 schema | ~400 | 中 |
| **P5** Polish | 暗色 / 动效 / 错误条 / 重试 | ~200 | 低 |
| **P6** Cutover | 默认路由切到 V2，V1 转 legacy | ~50 | 低 |

## 3. 组件接口草案

### 3.1 `<DependencyCard>`
```ts
defineProps<{
  dep: { id, name, version, status, error, action }
}>()
defineEmits<{
  install: [id: string]
  upgrade: [id: string]
  retry: [id: string]
}>()
```

### 3.2 `<ModelCard>`
```ts
defineProps<{
  model: { id, name, type, status, icon, meta }
  kind: 'local' | 'remote'
}>()
defineEmits<{
  toggle: [id: string]         // 仅 local
  test: [id: string]           // 仅 remote
  edit: [id: string]
  delete: [id: string]
}>()
```

### 3.3 `<McErrorBar>`
```ts
defineProps<{
  error: { id, message, timestamp, detail?, retryable }
}>()
defineEmits<{
  retry: [id: string]
  dismiss: [id: string]
  expand: [id: string]
}>()
```

## 4. 样式约束

- 颜色：仅 `--gh-*` token，禁用硬编码
- 间距：`--gh-space-*`
- 圆角：`--gh-radius-*`
- 动效：`--gh-duration-* + --gh-ease-*`
- 暗色：依赖 tokens.css 的 `@media (prefers-color-scheme: dark)` 自动适配
- Ant Design 组件：复用 spec-002 已建立的 `:deep(.ant-*)` 暗色覆盖模式

## 5. 验证清单

- [ ] `npm run lint` 通过
- [ ] `/model-config` 路由切到 V2 后所有原功能仍工作
- [ ] `/model-config-legacy` 兜底可用
- [ ] OS 暗色切换 < 50ms 跟随
- [ ] 4 个 tab 全部展开后控制台无 error
- [ ] 视觉与 SpaceLensV2 / FileBrowser 一致（截图对照）

## 6. 不在本 spec 内的事项

- 国际化（i18n）— spec-003 范围
- 业务字段重构（fm_config 改 schema）— 后续 spec
- Onboarding 引导动画 — onboarding-cro 单独
