# 023 方案

状态 complete

## 现有接入点

src/main/index.js 第 1117 行，src/main/paperclip/ProductionPaperclipServices.js 第 115 行

```js
agentWorkflowIpcCleanup = registerAgentWorkflowIpc({
  ipcMain,
  authorizeSender: authorizeAgentToolchainSender,
  service: Object.freeze({
    snapshot: () => resolveAgentWorkflowMainService().snapshot(),
```

src/renderer/src/views3/AgentFlowWorkspace.vue 第 273 行和 AgentPlanReview.vue 第 78 行复用计划目标，canRun 在草稿未处理时关闭。

- ZERO CHANGE 保留工作流 snapshot/createTask、图权限、工具权限、FlashMemory、Paperclip、DeepMemory 存储与召回事件。上游 DeepMemory v2.2.0-rc1 e3de78375192，按 core/schema.py、storage/jsonl_store.py、mcp_server.py 已发布数据合同读取。无新依赖，无上游源码复制。
- INCREMENT Main 新增专属单操作项目记忆桥，沿用生产仓库查询和主窗口校验。先后核实仓库指纹与根目录，文件仅来自显式原生选择框，限制格式、字节数、记录数，拒绝链接、特殊文件、敏感路径与变化中的文件。只返回必要字段，异常只转成已知状态。面板只保留会话预览。
- DEVIATION 用户现有 MCP 列表只有名字和应用，无法证明命令的可信性，直接调用还会写入召回事件。此处以本地 JSONL 只读快照和 MCP 召回结果接入，不任意执行命令。按 ID 折叠后再筛选，防止旧内容复活。独立名称空间使既有任务桥不获得读取文件的能力。无迁移，可单独撤回。
