# 027 复用现有阅读器和图编辑器

状态 complete

src/renderer/src/views3/FileBrowser.vue 第 1967 行

```js
function openReadingPlan() {
  if (!readingRepo.value) return
  return desk.open('/paperclip', readingRepo.value)
}
```

src/renderer/src/views3/AgentFlowWorkspace.vue 第 1023 行与第 1198 行

```js
function openCreateNode(draft) {
  if (!canEdit.value) return
  if (nodes.value.length >= 256) {
    errorCode.value = 'AGENT_GRAPH_NODE_LIMIT'
    return
  }
```

- ZERO CHANGE 复用 Monaco 选区、workspaceKey 与 MainLayout 的单例标签导航、parsePlanGoal、Vue Flow 节点及连线、Main 校验、保存、独立确认和回执。不改工具链、受管文件、仓库根权限、索引与 Paperclip 运行时。
- INCREMENT 阅读器把已验证的当前位置交给当前布局，仅保留显示名和行号，不保存文件路径。仓库 ID 由现有路由及快照核对。候选在对应计划组件一次性消费，用户选择后才转成可编辑文字。文件名与行号不作为读取能力。
- INCREMENT 仅当图为空时按现有节点类型组装研究、实现、复核的本地预览，复用已有 runtime 权限结果。主操作保留逐条预览。使用原图和已有脏标志，避免引入另一套任务模型。
- 风险为异步导航带错仓库、引用越界、计划持久化超限与误派工。由输入限制、提交前复验、编辑器与既有确认入口控制。撤回本切片只需还原渲染层改动，已保存的图继续兼容。

## 验证中发现的主题问题

原 AgentFlowWorkspace.vue 第 1407 行附近

```css
.agent-graph-page {
  --plan-heading: #142858;
  --plan-action: #2451c6;
  --panel: rgb(var(--v-theme-surface, 255, 255, 255));
}
```

INCREMENT 多个展示层使用不同的主题入口。系统深色和宿主样式类需要同时支持，传送到 body 的任务编辑和确认框也需覆盖。在已有 tokens.css 背景与文字基础上，工作台、编辑器和确认框按同一明暗模式选择语义色，不影响其他应用页面。用真实 vue 页面测量四种组合的文字样本，覆盖预览、计划、确认、回执及编辑。前后截图来自隔离环境。
