# 020 启动与恢复任务

状态 complete

风险 R3，涉及并发与子进程。冻结后由主智能体统一验收。独立审查预算 1 次，只有证据不足时允许 1 次定向复审，硬上限 2。本分支不另行委派。任务明确授权新增 tests/unit/localGoServices.test.mjs 验证下列合同，既有测试只读。

| 行为 | AC | 文件所有权 | 基线与定向验证 | 状态 |
| --- | --- | --- | --- | --- |
| T1 限定回环探测及身份 | AC1、AC3 | src/main/lib/localGoProbe.js，新增测试 | 原先只看 pid。模拟 HTTP 正常、401、异常正文、超时、错误归属与端口占用 | complete |
| T2 进程生命周期与 IPC | AC1–3 | src/main/lib/localGoService.js、src/main/index.js 的服务分区，新增测试 | 原先先报成功再监听退出。事件夹具覆盖重复启动、停止、失败和恢复。跑 token、日志和引擎重启 smoke | complete |
| T3 恢复登录与引擎配置 | AC4 | src/renderer/src/App.vue 初始化部分与 utils/app-initializer.js，新增测试 | 原先并发读取。隔离客户端验证顺序、降级与服务互不阻塞 | complete |

初始静态基线为 index.js 0 错误 4 警告，App.vue 和 app-initializer.js 无错误或警告。原 restartFmHttp、fmHttpSpawnEnv、tokenLifecycle、appLoadsEngineConfig 合计 20 项通过，未覆盖真实 IPC 回执间的字段差异。每项可单独回滚所属改动，T2 依赖 T1，T3 复用 T2 回执。暂停点为需要真实数据、外部写入或权限变化的验证。不提交或发布。


## 证据与未验证项

2026-12-13 本地定向验收完成。共享文件只改目标片段，索引由主任务统一维护。

- AC1–3 覆盖示例配置、受信窗口接线、拒绝其他配置路径、双窗口、重复启动、停止取消、停止超时、异常退出、迟到回调、重试与旧版重启 helper。临时回环 HTTP 及隔离 Node 子进程验证了错误 PID 拒发请求、401、凭据更新、错误正文、重定向、超限、慢响应和外部监听者保留。进程事件故障使用夹具。
- AC4 在注入的 Electron 客户端中验证恢复登录、并行启服、索引先就绪时预热、索引故障不预热。Vue SFC 编译通过。
- Node 20.15.0 x86_64 下，以下定向测试 121 项全部通过。原生 arm64 Node 18.20.8 单独运行新增文件中的 13 项也全部通过。
- npm run lint 按 6 个修改文件限定范围，0 错误，src/main/index.js 中原有 4 条格式警告未增加。git diff --check 检查已有文件通过。默认 Node 与已安装的 esbuild 本地包架构不同，改用仓库现有 arm64 esbuild 0.25.3 转换 4 个 JS 文件通过。
- 宿主 Electron、真实 Go 二进制与实际用户配置、模型、完整构建、打包和发布未在本任务执行。Windows 只有 netstat 记录解析夹具，未做 Windows 或 Linux 真机验证。

```sh
node --test --test-reporter=spec tests/unit/{localGoServices,restartFmHttp,apiTokenStore,engineStore,logLevel}.test.mjs tests/smoke/{fmHttpSpawnEnv,tokenLifecycle,appLoadsEngineConfig,logLevelWiring,ipcRegistration,startupExperienceWiring}.test.mjs tests/security/workspaceTabWindows.test.mjs
```
