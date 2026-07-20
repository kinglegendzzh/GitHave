# 技术方案：<功能名称>

> **HOW**：基于 spec.md 的技术实现方案。Claude 主导生成，人工审核决策点。

**输入**：@spec.md
**技术栈约束**：Electron 35 + Vue 3 + Vuetify 3 / Ant Design Vue + Vuex 4 + electron-vite

## 整体方案

### 思路
<两三段话讲清整体设计>

### 受影响的层
- [ ] 主进程（`src/main/`）：……
- [ ] 预加载（`src/preload/`）：……
- [ ] 渲染层（`src/renderer/src/views3/`、`store/`、`service/`）：……
- [ ] Go 后端（`bin/`）：……（如需变更，记录所需接口，单独协调）
- [ ] 配置文件：……

## 目录结构

```
src/
├── main/
│   └── handlers/<新文件>.js
├── preload/
│   └── (在 index.js 暴露新 API)
└── renderer/src/
    ├── views3/
    │   └── <NewPage>.vue
    ├── store/
    │   └── modules/<module>.js
    └── service/
        └── <feature>.js
```

## 核心数据模型

```typescript
interface FooRequest {
  id: string;
  ...
}

interface FooResponse {
  status: 'ok' | 'fail';
  data: ...;
}
```

## 接口设计

### IPC 通道

| 通道名 | 方向 | 参数 | 返回 | 说明 |
|---|---|---|---|---|
| `foo:start` | 渲染 → 主 | `{ id }` | `{ jobId }` | 启动任务 |
| `foo:progress` | 主 → 渲染 | `{ jobId, percent }` | - | 推进度 |

### Go 服务调用（如有）

| Endpoint | Method | 说明 |
|---|---|---|
| `/api/foo` | POST | …… |

## 关键流程图

```
用户点击 → views3/FooPage.vue
       → service/foo.js (IPC 包装)
       → preload (window.electron.foo.start)
       → main/handlers/foo.js
       → bin/fm_http (HTTP) 或本地处理
       → 主进程回推进度事件
       → store 更新状态
       → UI 重渲染
```

## 实施阶段

1. **Phase A**：主进程 handler + preload API（可单测）
2. **Phase B**：渲染层 service + store
3. **Phase C**：UI 页面 + 路由接入
4. **Phase D**：联调 + 验证 + 文档

## 风险与权衡

| 风险 | 影响 | 缓解 |
|---|---|---|
| Go 服务超时 | 用户长时间无反馈 | 进度推送 + 取消按钮 |
| ... | ... | ... |

## 待决策项

> **需要人工拍板**的设计选项，列出来等用户决定后再 tasks.md：

- [ ] 选 Vuetify 的 v-dialog 还是 Ant Design 的 a-modal？
- [ ] 数据持久化用 IndexedDB 还是文件落盘？
