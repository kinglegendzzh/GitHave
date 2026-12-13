# 025 行为与验证记录

状态 complete

R2，主控统筹一次独立审查，证据不足时仅追加一次定向复查。用户明确授权仅新增 `tests/agent-workflows/unit/zvecReadiness.test.mjs`，验证非空、空集合、临时标记与符号链接。保留全部已有测试与原有用户改动。

| 行为 | AC | 所有权与依赖 | 验证 |
|---|---|---|---|
| 识别已完成的 Zvec 并拒绝空目录、链接和活跃锁 | 1、2 | 工作台负责人，`src/main/agentWorkflows/RepositoryIndexInspector.js` 及专属 helper | 现有 014/015 测试，隔离临时正反例，读取合成 QA 产物 |
| 工作区与计划门槛一致 | 3 | 主控，`src/main/index.js`、`src/renderer/src/views3/workspace/workspace.js`，依赖共享状态 | check-memory-flash、工作区和计划的状态对照 |
| 用隔离仓库联调 | 4 | 工作台负责人，临时项目和测试脚本在系统临时目录 | 服务归属、真实仓库注册、索引、状态快照、计划保存回读、退出 |

基线为 3 个已有合成样本检索成功，均被旧版误判为 indexing，空项目产生数据库及空 Zvec 目录但没有可用向量。遇到用户项目、真实模型、账户、外部访问或权限变更时停止相关路径。回滚仅涉及本切片新增识别及两个接线片段。

## 2026-12-13 本地验收

- AC1、AC2、AC3。在 arm64 Node 22.22.1 执行 `node --test --test-concurrency=2 tests/agent-workflows/unit/*.test.mjs tests/agent-graphs/unit/*.test.mjs tests/unit/{memoryCardStatus,useMemoryCard}.test.mjs tests/smoke/mcRepoTable.test.mjs`，57 项全部通过，零跳过，含 7 项新增回归。独立检查判定器与本轮新增测试，ESLint 零错误、零警告。
- AC3。只读对照 FlashMemory QA 的 run-klxwgbm8、run-nw3j110f、run-zq132mj7 三个合成仓库。每个仓库原有记录均为 2 文件、2 函数、6 次检索首位命中。本次以 Node 直接执行工作区状态函数与 IPC 处理逻辑，使用内存桥。三份样本均由 indexing 恢复为 ready，exists 和 hasFullIndex 同时为真，工作区显示 indexed，手动计划解除索引阻断。空仓保持 partial，手动索引计划仍被 index 拦截。未重跑历史检索。
- AC4。在系统临时目录创建空仓、临时登记库和独立服务配置。原端口 19151 和 5566 已被占用，未复用或停止原监听者。用既有开发版 BotGo 和 QA 版 fm_http 在 127.0.0.1 的临时端口启动，由 App 的本机服务管理器校验 PID 和健康。登记时关闭拉取，POST 返回 id 0，随后真实查询得到仓库 1。空仓由 missing 转为 partial。加入两个自造 Go 函数后，索引接口成功时模块分析仍持锁，快照为 indexing，锁释放后为 ready。查询返回 2 文件、2 函数。
- AC4。手动 indexed 审查计划保存为 schemaVersion 2、revision 1，回读与原对象一致，导出 2 份文件。无工具时协调执行仍被 runtime 拦截。结束后两服务均已停止。模型请求使用进程内固定应答，5 次分析、4 次嵌入，无外部模型。工具清单固定为空，派工入口若被调用则直接报错，实际调用 0 次。

隔离验证保留了 tests025.log、lint025.json、025-matrix.json 和两次运行的 proof.json。本次覆盖未打包 App 的服务和计划逻辑，未使用安装包、正式模型或用户账户。状态基于文件存在性和大小，无法保证内容完整性、索引新鲜度或检索相关性。
