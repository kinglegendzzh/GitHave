# 020 本地代码服务接入方案

状态 complete

## §0 复用与偏差

改动前 GitHave 本地基线 5b7e1dae8 加已有工作区改动。主进程 src/main/index.js:3794、4696、4762、4895、5014 维护子进程和 IPC，3997、5855、6290 异步扫端口并会结束无关进程。

```js
const fmHttpProc = childProcesses.find((proc) => proc.tag === 'fm_http')
if (fmHttpProc && !fmHttpProc.killed) {
  return { state: '已启动', pid: fmHttpProc.pid }
}
```

src/renderer/src/composables/useEngineConfig.js:56 读取 healthy 或 ok。src/renderer/src/App.vue:64 在 initializeApp 后立即启动登录恢复和配置读取。utils/app-initializer.js:12–25 未检查启动结果。

| 决策 | 依据与边界 | 验证 |
| --- | --- | --- |
| ZERO CHANGE | 复用 spawnAndTrack、全局进程日志、getTrustedWorkspaceWindow、getUserResourcePath、apiTokenStore 与原 IPC 名称 | 已有 smoke 与接线检查 |
| INCREMENT | 复用 Node 内置 HTTP、TCP、子进程与定时器。主进程统一管理每项服务的进行中请求、退出与故障。沿用 js-yaml 4.1.0（MIT，锁定依赖）读取 BotGo 端口，不增加配置写入 | 并发、取消、重试、端口冲突 |
| DEVIATION | 替代按名称猜测进程归属和 kill-port。受管进程彼此独立，停止仅经 ChildProcess 对象发送信号。发送凭据前使用系统只读连接信息核对 PID 和已连接的回环端口对，无法核实则拒绝 | 隔离 HTTP 服务、错误 PID、凭据与错误检查 |

本地 BotGo f81fb33 的 cmd/app/app.go:236、369 提供 GET /health 和 status=OK，cmd/bot/bot.go:209 提供 GET / 和固定运行提示。FlashMemory 24e3e34 的 cmd/app/fm_http.go:199、248、283、376 将 GET /api/health 放在鉴权下，正常响应 code=0 且 message=OK。使用固定只读路径，保留本机 IPv4 与索引 IPv6 回环，限制响应体和单次等待。无需访问任何模型接口。

App.vue 保持引导判断和组合入口，utils/app-initializer.js 只负责既有客户端启动顺序。预热通过回调复用 useEngineConfig，避免重复状态。故障保留中文短句和错误码，用户可停止受管进程再启动。若外部程序占用端口，由用户处理冲突。回滚范围只含本次行为改动，不回滚共享文件。

静态检查与定向测试在本地执行。真实服务、账号、开发宿主、构建、安装包、跨平台和发布留作独立证据。


## 运行限制

BotGo 的 app 客户端和仓库 API 固定访问本机 19151。若配置值不同则报配置错误，避免把无法访问的端口标成可用。bot 读取配置中的 listen_port，fm_http 沿用原有 FM_PORT 5566，不改写用户配置。系统必须能核实子进程的 TCP 对端，macOS 使用 /usr/sbin/lsof，Linux 使用 /usr/bin/lsof，Windows 使用系统 netstat.exe。工具不可用或无权限时返回 UNVERIFIED_OWNER，不发送 HTTP 请求。每项服务只在新连接时核实归属，后续健康检查复用同一条 HTTP 连接。首次就绪轮询窗口 30 秒，单次探测限 1.8 秒，等待退出上限 32 秒。超时保留子进程句柄，允许后续健康检查恢复或用户主动停止。
