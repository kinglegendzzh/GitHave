# 026 切换方案

状态 complete

## 复用依据

原 src/main/paperclip/PaperclipNativeViewController.js 第 236 行起。

```js
async function ensureInitialized() {
  if (view) return
  if (!initialization) {
    initialization = initialize().finally(() => {
      initialization = null
    })
  }
  await initialization
}
```

原 src/renderer/src/views3/PaperclipWorkspaceHost.vue 第 230 行起。

```js
if (previousMode === 'professional' && mode === 'simple') {
  navigateWorkspace(props.location)
}
```

- ZERO CHANGE 保留现有 WebContentsView、受控会话、闭合集合、裁剪、Vue 生命周期队列、Arco 模式切换与 019 的导航。专业模式按 012 第 16 节保留原始页面。复用 ProjectScout 和计划页治理词条。无新增依赖。
- INCREMENT 视图指针早于加载结束赋值，必须优先等待正在进行的初始化，仅最新有效展示请求可设可见性和尺寸。Main 入口 src/main/index.js 第 1200 行在等待服务期间也会过期，校验输入后用当前请求及窗口身份作废迟到的加载，隐藏不等启动。销毁时作废在途请求。
- INCREMENT 原生模式的等待及错误仅在 Vue 宿主展示，不写入简易模式的生命周期状态。隐藏时令过期的结果失效。底栏只发已有枚举，不读取上游 DOM 或维护业务镜像。指定目的地取代默认刷新，避免双跳。
- 可独立回退对应 Main 入口与控制器、宿主及词典的增量。没有数据迁移、构建锁变更或新网络接口。

## 导航纠偏

1017 补丁定义的简易路由仅含任务、项目、Agent 和审批等。1002 虽然能将 activity 和 costs 转为地址，现行简易路由不提供两页。固定上游 ui/src/App.tsx 第 265–266、616–617 行提供两条带组织前缀的专业路由。

INCREMENT 仍走现有 shell.navigate。PaperclipWorldController 在实例、版本、枚举校验后，按挂载时的公司编号转到 Main 内部已有管理器，拒绝外带实体。只在原生视图已显示后使用同一会话，用 GET /companies 核实公司编号及唯一前缀，跳转至两个固定目标。切换前后的异步响应失效不显示错误或覆盖其他视图。不得把主机地址、组织前缀、令牌或路径交给 Vue。保留简易模式的其他路由和只含 active、bounds 的展示契约。上游页面不改动。
