# 任务分解：<功能名称>

> **DO**：原子化任务列表。每个任务只改一个文件。奇偶交替：奇数写测试 / 实现验证脚本，偶数写实现。

**输入**：@spec.md @plan.md

## 约定

- 每个任务粒度：1 个文件、1 个明确产出
- TDD 顺序：先验证手段，再实现
- 任务编号 `T<编号>`，按依赖顺序
- 完成后勾选 `[x]`

## 任务列表

### 阶段 A：主进程与 preload

- [ ] **T001**：[测试] 在 `<test 文件>` 写主进程 handler 的契约测试（输入 / 输出形态），运行应失败
- [ ] **T002**：[实现] 在 `src/main/handlers/<file>.js` 实现 handler，使 T001 通过
- [ ] **T003**：[测试] 给 preload API 写最小冒烟（手动验证脚本也可），明确预期
- [ ] **T004**：[实现] 在 `src/preload/index.js` 通过 `contextBridge` 暴露 API
- [ ] **T005**：[验证] `npm run dev` 启动，在 DevTools Console 调用 `window.electron.foo.start()` 验证打通

### 阶段 B：渲染层 service 与 store

- [ ] **T006**：[实现] 在 `src/renderer/src/service/<feature>.js` 包装 IPC 调用
- [ ] **T007**：[实现] 在 `src/renderer/src/store/modules/<module>.js` 添加状态、mutation、action
- [ ] **T008**：[验证] 在临时调试组件里调 service 方法，确认状态正确更新

### 阶段 C：UI 页面

- [ ] **T009**：[实现] 创建 `src/renderer/src/views3/<NewPage>.vue` —— 仅骨架与数据展示
- [ ] **T010**：[实现] 接入交互（按钮、表单），调用 service
- [ ] **T011**：[实现] 在 `router/index.js` 注册路由
- [ ] **T012**：[验证] 浏览器访问该路由，跑过验收标准 1、2、3

### 阶段 D：边界与文档

- [ ] **T013**：[实现] 处理边界情况：网络断开 / Go 服务未启 / 极大输入
- [ ] **T014**：[实现] 错误提示与用户引导
- [ ] **T015**：[验证] `npm run lint` 通过；过完 spec.md 所有验收标准
- [ ] **T016**：[文档] 必要时更新 `docs/` 下相关文档

## 执行指令模板

> 用法：复制下面这段贴给 Claude

```
@specs/<NNN>-<name>/spec.md
@specs/<NNN>-<name>/plan.md
@specs/<NNN>-<name>/tasks.md

执行 T001-T002。严格按 TDD 顺序：先写测试（确认失败），再写实现（使测试通过）。
不要修改测试文件（settings.json 已配置 deny 兜底）。
完成后报告：哪些任务完成、测试是否通过、有无超出 plan.md 的改动。
```
