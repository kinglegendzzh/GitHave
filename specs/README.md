# SDD 规范目录

业务功能的"需求—方案—任务"三层文档，作为 AI 协作开发的事实源。

详细工作流见 [SDD 指南](../docs/ai-workflow/sdd-guide.md) 与 [`.claude/rules/sdd-workflow.md`](../.claude/rules/sdd-workflow.md)。

## 目录结构

```
specs/
├── README.md            ← 本文件
├── 000-template/        ← 模板，新功能拷贝起步
│   ├── spec.md
│   ├── plan.md
│   └── tasks.md
└── <NNN>-<name>/        ← 实际功能（编号递增）
```

## 快速开始

```bash
# 先查本索引的下一个可用编号，再复制模板
cp -r specs/000-template specs/026-my-feature
```

然后按顺序填写：

1. **spec.md**（你主导，让 Claude 用 `AskUserQuestion` 采访式辅助）
2. **plan.md**（Claude 基于 spec 生成，你审核拍板）
3. **tasks.md**（按可验证行为切片，绑定 AC、风险、证据和暂停点）

## 何时用 SDD

| 场景                       | 做法                                           |
| -------------------------- | ---------------------------------------------- |
| 改一行 / 修拼写            | 直接编码                                       |
| 1-3 文件的小功能           | Plan Mode → 编码                               |
| 完整功能、新模块、跨多文件 | **SDD 三层文档**                               |
| v1 → v2 页面迁移           | SDD 简化版（plan + tasks）并保留旧路由回归证据 |

## 状态与编号

- 新 SDD 使用 `draft → approved → in_progress → complete`。
- `SDD approved` 只表示规范获批，不表示代码已开始或完成。
- 历史目录保留原编号和原文，不为了整齐重命名。当前存在两个 `003`；这是显式登记的历史冲突。
- 当前下一个可用编号为 **026**。

## 当前目录索引

| 目录                                   | 主题                                                  | 当前元数据口径                                                                                                            |
| -------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `001-module-graphs-ui`                 | 脉络感知 UIUX                                         | 历史文档，状态未规范化                                                                                                    |
| `002-space-lens-ui`                    | 空间透镜 UIUX                                         | 历史文档，状态未规范化                                                                                                    |
| `003-file-preview-reader`              | 文件枢纽 Reader                                       | 历史文档，状态未规范化                                                                                                    |
| `003-frontend-i18n-refactor`           | v2 i18n                                               | 历史重复编号，状态未规范化                                                                                                |
| `004-console-panel-ui`                 | 控制台 Panel                                          | 历史文档，状态未规范化                                                                                                    |
| `005-fm-http-auth-migration`           | fm_http 鉴权适配                                      | 历史文档，状态未规范化                                                                                                    |
| `006-vector-engine-toggle`             | 向量引擎显式化                                        | 历史文档，状态未规范化                                                                                                    |
| `007-model-config-ui`                  | 模型配置 UI                                           | draft（原文：spec 草案）                                                                                                  |
| `008-memory-card-ui`                   | 上下文索引 UI                                         | 历史文档，状态未规范化                                                                                                    |
| `009-renderer-capability-boundary`     | Renderer isolated-world 边界                          | implemented and verified（见原文证据）                                                                                    |
| `010-paperclip-agent-workspace`        | Paperclip Agent Workspace                             | in progress（见原文任务状态）                                                                                             |
| `011-paperclip-local-mac-completion`   | Paperclip 本机 macOS 收口                             | 见该 SDD 当前任务状态                                                                                                     |
| `012-paperclip-product-parity`         | Paperclip 上游复用优先                                | approved；实现进度见 source-lock/任务证据                                                                                 |
| `013-managed-agent-toolchains`         | 托管 Agent 工具链 + CC Switch Core + DeepSeek Harness | implemented；84/84 focused tests + scoped lint + external-output build Pass；real account/Windows host/package 分层未执行 |
| `014-repository-governed-agent-flow`   | 仓库/索引/运行环境/Paperclip 受治理闭环               | implemented；23/23 graph/workflow tests + build Pass；real authenticated run Unknown                                      |
| `015-harness-session-graph-canvas`     | 隔离 Harness Session 无限画布与 DAG                   | implemented；closed graph/store/Paperclip blockers/UI 已交付；real multi-Agent run Unknown                                |
| `016-planweave-agent-workspace-canvas` | PlanWeave/Wayfinder 兼容的 Agent 工作台无限画布       | approved；reuse-first 最小纵切实施中                                                                                      |
| `017-detachable-workspace-tabs`        | 可分离工作区标签与艺术版浅色代码视窗                | implemented；37/37 focused tests + build Pass；live DOM/CDP detach + merge Pass；physical mouse move Unknown |
| `018-workspace-start-guide` | 工作区、引导与代码阅读 | 真实 Electron 通过引导、工作区及离线禁派工，待安装包验证 |
| `019-agent-plan-review` | 工作台计划审查与草稿交接 | 隔离宿主与受控派工测试通过，待真实执行 |
| `020-local-go-services` | 本机服务就绪与生命周期 | 本地定向测试通过，待宿主验证 |
| `021-portal-transfer` | 门户交接与凭据边界 | 线上匿名流程和本地导入回归通过，待安装版联调 |
| `022-agent-provider-coverage` | 供应商与工具接入 | 配置、登录识别与就绪展示通过，见 coverage.md |
| `023-project-memory` | DeepMemory 项目记忆 | complete，按仓库预览与显式引用 |
| `024-mac-release` | macOS 发布校验 | complete，分发校验已实现，正式签名与安装待验 |
| `025-zvec-readiness` | FlashMemory 索引就绪 | complete，统一工作区与计划页判断 |
| `026-workspace-mode-continuity` | 专业模式与治理导航 | complete，隔离窗口与本机临时组织验证通过 |
| `027-reader-reuse-plan` | 阅读位置与三步复用计划 | complete，隔离阅读与本机手动认领验证通过 |
| `028-plan-concurrency` | 同一计划的协作编辑与派工 | complete，版本恢复、并发派工与本机断连重试验证通过 |

## 后续 SDD 纪律

- `plan.md` 必须先做当前代码锚点与 reuse-first 映射，记录 ZERO CHANGE 和偏差理由。
- `tasks.md` 以行为切片组织，可包含最小必要的多文件接线；禁止一文件一任务和奇偶测试/实现编舞。
- 实现前声明 R0–R3、reviewer budget 与 AC → 验证矩阵。
- Static、test、dev runtime、build、package、packaged-host E2E、release 分开报告；未执行项保持 Unknown。
- 需求变化只增量传播到受影响 plan/tasks；历史已完成且仍有效的证据不重跑。
