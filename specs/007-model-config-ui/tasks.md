# spec-007 · tasks · 模型配置中心 v2 实施任务

> 输入：`spec.md` + `plan.md`
> 原则：TDD 顺序 · 每任务一文件 · 原子可回退
> 依赖：spec-002 完成的 token 体系 + `:deep(.ant-*)` 暗色覆盖经验

---

## P0 · 三件套（本批已完成）

- [x] T00 编写 `spec.md` / `plan.md` / `tasks.md`

## P1 · 骨架与路由

- [ ] T01 创建 `views3/ModelConfigV2.vue` 空壳 + 4 section 占位
- [ ] T02 路由表新增 `/model-config-v2` alias + 侧栏 menu 添加
- [ ] T03 提取 `composables/useModelConfig.js`（状态契约骨架，不接业务）

## P2 · 基础环境（McEnvSection）

- [ ] T04 抽 `composables/useDependencyStatus.js`：检测 / 安装 / 升级（绑定原 fm 主进程事件）
- [ ] T05 实现 `components/ModelConfig/DependencyCard.vue`（含 status 色块 / 一键安装按钮）
- [ ] T06 实现 `components/ModelConfig/McProgressDial.vue`（圆环进度，安装总进度用）
- [ ] T07 实现 `views3/sections/McEnvSection.vue`（依赖网格 + 总进度 + 网络速度 chips）
- [ ] T08 接入 SSE 事件流（继承 v1 的 ipcRenderer.on / eventBus）

## P3 · 模型卡共用化

- [ ] T09 抽 `composables/useModelOperations.js`：本地 + 云端 CRUD 统一接口
- [ ] T10 实现 `components/ModelConfig/ModelCard.vue`（kind: local | remote 两态）
- [ ] T11 实现 `views3/sections/McLocalModelsSection.vue`（用 ModelCard 渲染列表）
- [ ] T12 实现 `views3/sections/McRemoteModelsSection.vue`（同上）
- [ ] T13 右键菜单 + dots-vertical 收纳次操作（复用 SpaceLens SlContextMenu 套路）

## P4 · 高级配置 + Header

- [ ] T14 实现 `components/ModelConfig/McStepBadge.vue` + Header 步骤条
- [ ] T15 实现 `views3/sections/McAdvancedSection.vue`（fm_config 编辑表单 + diff）
- [ ] T16 接入 fmConfigDirty 提示 + 保存 / 回退按钮

## P5 · 错误处理 + Polish

- [ ] T17 实现 `components/ModelConfig/McErrorBar.vue`（错误条 + 重试 + 详情折叠）
- [ ] T18 全页过一遍硬编码颜色 → token
- [ ] T19 OS 暗色截图对照（亮/暗两套），fix 残缺
- [ ] T20 动效统一（hover / focus / dialog transition 走 gh-duration-*）

## P6 · Cutover

- [ ] T21 路由表 `/model-config` 默认指 V2，V1 改 `/model-config-legacy`
- [ ] T22 侧栏 menu 主入口指 V2，添加"回退到经典"二级菜单
- [ ] T23 RESULTS.md 写最终对照截图 + 性能对照

## TDD 防幻觉

- 每任务实现前先写 vitest 单测验证 composable 行为（T03 / T04 / T09 必须）
- UI 任务（T05 / T10 等）走视觉 snapshot：在 `tests/visual/` 留 PNG 对照
- 禁止 AI 同时改测试和实现（settings.json deny 双重防护）

## 估时

| Phase | 工时 |
|---|---|
| P0 | 0.5d（已完成）|
| P1 | 0.5d |
| P2 | 1.5d |
| P3 | 1.5d |
| P4 | 1d |
| P5 | 0.5d |
| P6 | 0.5d |
| **合计** | **6d** |

## 风险跟踪

- 大表单的字段映射（fm_config）→ T15 时确认 schema 不变
- 模型卡两态差异是否能在一个组件内吸收 → T10 验证；若太复杂拆 `ModelCardLocal` / `ModelCardRemote`
- v1/v2 路由共存期间 Vuex 状态污染 → T03 用 composable singleton 隔离
