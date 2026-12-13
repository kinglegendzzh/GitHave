# 022 方案

状态 complete（限工具链与模型清单）

原始锚点 src/main/agentToolchains/AgentAssignmentReadiness.js 第 1–4 行

```js
const ADAPTER_TO_TOOL = Object.freeze({
  claude_local: 'claude',
  codex_local: 'codex'
})
```

- ZERO CHANGE 013 锁清单、工具执行 authority、认证调用参数、CC Switch 读写资源与 preload。014 与 015 的派工白名单不变。Paperclip 源码锁仅为参考。
- INCREMENT 在工具链现有投影中标记已接入受控派工的适配器。AgentCliAuthenticationProbe.js 第 40 行收紧状态文本匹配。AgentRuntimeManager.vue 第 494 行按所选资源单独读取、绑定应用、丢弃过期结果。
- INCREMENT 运行环境子组件只读展示工具就绪状态与模型来源。Ollama 使用 src/preload/index.js 第 268 行 listModels，不自动探测。模型预设只复用配置页现有事实。
- 回退仅移除本次接线和独立显示组件。无迁移或新依赖。

## 实施补充

- 预设表原位于 ModelConfigV2.vue 第 4122–4261 行。为让运行环境和模型配置保持一致，整体移到 `src/renderer/src/service/modelProviderPresets.js`，原页只替换为 import。去掉导出声明后对比 HEAD 的预设段落，名称、模型、类型和地址逐字一致。
- 读取 CC Switch 时只加载当前资源，按读取顺序和应用隔离结果。缺少 ID、重复 ID 或资源类型不符时停止展示操作。Electron 侧的动作、凭证、快照和确认规则保持不变。
- [覆盖矩阵](./coverage.md) 记录各供应商、受控工具、已有适配器和待补条件。
