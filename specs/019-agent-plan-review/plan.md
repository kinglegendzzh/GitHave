# 019 实施方案

状态 complete（限定 renderer 交付）

## 复用锚点

原始文件 src/renderer/src/views3/AgentFlowWorkspace.vue 第 1074–1078 行

```js
runReceipt.value = null
try {
  const saved = dirty.value || graph.value.revision === 0 ? await saveGraph() : graph.value
  if (saved) runReceipt.value = await runAgentGraph(saved.graphId, saved.revision)
} catch (error) {
```

- ZERO CHANGE 保留 014 快照、015 GraphStore 和 PaperclipGraphGateway、016 工作包、Vue Flow、简易隔离 UI、专业 NativeView 及权限边界。Main 校验和 Paperclip 调度保持唯一权威。
- INCREMENT AgentFlowWorkspace 管理仓库、图及确认动作。AgentPlanReview 接受草稿、依赖、选中节点、回执的只读投影，发出添加、选择、编辑和治理导航。agentPlanReview.js 只派生显示顺序、就绪条件和粘贴建议。中英文同键。
- INCREMENT PaperclipWorkspaceHost.vue 第 229、657 行的模式切换、闭集 navigate 支持从计划或回执进入原生治理页。MainLayout.vue 第 1486 行以 fullPath 作 key，内部切换不改路由，避免重建宿主丢失编辑和回执。外部深链仍生效。
- 边界 /paperclip?mode=canvas&step=plan&repoId=... 只接受已知仓库 ID。手工输入与导入内容不决定图身份。失败保留草稿和错误，确认时只传已保存的图 ID 和版本。依赖排序仅为审查，审批和成本查看组织范围，不把查看当成批准。
- 回退只移除本次界面接线，无数据迁移或新依赖。

## 跨仓库打开计划的回归

独立审查指出 018 AC4 与 019 AC1 的交叉路径遗漏。FileBrowser.vue 第 1970 行与工作区都提供目标仓库，MainLayout.vue 第 2429 行却在复用标签时读取旧历史。保留单实例和原有路由守卫。只有完整目标导航成功后才更新活动标签、历史及仓库选择，明确目标优先于旧历史。拒绝、异常和已过期导航不更改原页面，裸工作台入口仍可恢复当前记录。
