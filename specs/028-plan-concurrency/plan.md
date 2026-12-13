# 028 协作编辑实施方案

状态 complete

## 复用锚点

src/main/agentGraphs/AgentGraphStore.js 原第 95–100 行

```js
  async function write(graph, expectedRevision) {
    await assertSafeDirectory(rootDirectory)
    const validated = validateAgentGraph(graph)
    const target = filePath(validated.graphId)
    const existing = await read(validated.graphId, { optional: true })
    const actualRevision = existing?.revision ?? 0
```

src/renderer/src/views3/AgentFlowWorkspace.vue 原第 1357–1361 行

```js
    const saved = dirty.value || graph.value.revision === 0 ? await saveGraph() : graph.value
    if (!saved) return
    const receipt = await runAgentGraph(saved.graphId, saved.revision)
    if (!matchesGraphReceipt(saved, receipt)) {
      errorCode.value = 'AGENT_GRAPH_RESPONSE_INVALID'
```

- ZERO CHANGE 沿用 src/main/index.js 第 1148、3391 行的唯一主进程和图服务，现有六个 IPC、Graph v2、PlanWeave 导出、Vue Flow 图及 Paperclip 的幂等键、阻塞关系与任务页。不改锁定运行时和 CLI 权限。
- INCREMENT 在现有图存储按文件排队提交并重新读版本。图服务在准备时合并同版本请求，准备结束后保留提交席位、再从磁盘核对版本。保护最终核对到网关返回的区间。单个请求设有时间上限。
- INCREMENT 在 PaperclipGraphGateway.js 原第 195 行起校验响应，在 agentPlanReview.js 原第 54 行再次核对前端收到的图身份、每个工具及依赖。失败保留计划，并向用户说明如何核对任务。
- INCREMENT 在 AgentGraphIpc.js 原第 35 行附近将已授权操作的异常限制为已知分类。正常返回形状不变，失败由现有 renderer service 转成带 code 的异常。避免 Electron 丢失自定义异常属性，无需解析英文错误或增加传输接口。
- INCREMENT 在 AgentFlowWorkspace.vue 使用原 getAgentGraph、domainGraph、hydrateGraph 和 openExport。按节点、边、执行策略比较原始保存、本地草稿和最新版。仅单方变化可以直接保留，双方不同须明确选择。由用户应用后继续作为本地草稿，服务端写入仍需最新版本。组件内比较数据随关闭销毁。
- 风险包括慢请求误派工、手工选择使图无效和无效回包误导。使用延迟依赖、临时目录、真实 IPC 及断连样例验证。回退本轮相关提交即可，无需迁移图文件。
