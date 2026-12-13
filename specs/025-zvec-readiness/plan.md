# 025 判定依据与方案

状态 complete

## 复用与偏差

`src/main/agentWorkflows/RepositoryIndexInspector.js:22–30` 是 014 和 015 快照与派工的共同入口。旧逻辑如下。

```js
const hasVectors = regularFile(path.join(indexRoot, 'code_index.faiss'))
const indexing = regularFile(path.join(indexRoot, 'indexing.temp'))
const fullIndexing = regularFile(path.join(indexRoot, 'full_index.temp'))
const moduleAnalyzing = regularFile(path.join(indexRoot, 'module_analyzer.temp'))
let status = 'missing'
if (indexing || fullIndexing || moduleAnalyzing) status = 'indexing'
```

`src/main/index.js:6143–6176` 在 check-memory-flash 中重复检查 FAISS，`src/renderer/src/views3/workspace/workspace.js:59–70` 使用 IPC 状态。共同入口保持同步、有界、只读。

| 决策 | 依据和范围 |
|---|---|
| ZERO CHANGE | 保留 `AgentWorkflowService.js:89,125` 和 `AgentGraphService.js:99` 的原有调用与门槛，复用 Node 内置 fs、path 和现有四态。 |
| INCREMENT | FlashMemory `internal/back/backwork.go:149–164,905–909,1582–1592` 持有活动锁，先清理旧完成标记，成功结束才创建完整标记。`cmd/app/fm_http.go:1690–1701` 与 `internal/back/faiss.go:72` 使用 `.gitgo/zvec_collections/functions`。将两处入口合并到同一判定，工作区保留已有 IPC。 |
| DEVIATION | CLI `cmd/main/fm.go:44–49` 只检查目录存在。空仓实测同样生成 functions 与 modules、LOCK、manifest 和空段，目录存在不能证明可用。检查已持久化的非空函数数据和稠密向量，并拒绝链接与超限遍历。无新增运行时依赖。 |

## 状态契约

`inspectRepositoryIndexDetails` 仅检查非空常规文件和目录项。数据库使用 `.gitgo/code_index.db`。向量证据可来自 `code_index.faiss`，也可来自 `zvec_collections/functions` 下的数字版本 `manifest.N` 和同一个数字段目录中的 `scalar.N.ipc`、`dense_embedding.index.N.proxima`。三个文件的编号互相独立，均须非空。遇到链接不把它当作文件或目录使用，累计最多检查 512 个目录项，不解析 `info.json` 或加载向量库。

任一活动锁存在时返回 indexing。无活动锁时，数据库与向量俱全返回 ready，仅一项返回 partial，两项都没有或目录不可读返回 missing。仅 ready 且存在常规文件 `full_index.temp` 时 `hasFullIndex` 为真。保留 `inspectRepositoryIndex` 的 status、hasDatabase、hasVectors、indexing、moduleAnalyzing 五个字段。

`src/main/index.js` 的 `check-memory-flash` 复用详情判断，以 ready 映射 exists，保留原有 IPC 字段。`src/renderer/src/views3/workspace/workspace.js` 的 `readIndexStatus` 优先显示索引中，仅对存在完整标记的可用库显示已索引。无完整标记的可用库在工作区显示部分索引，受管计划可使用已有索引，其他运行时和派工检查照常执行。

## 风险与验证

判定仅反映可见产物。Zvec 内部布局变化可能使未知格式退回未就绪，需按新版本的真实输出校准。保持活动锁优先，不用构建耗时判断锁是否过期，不读取仓库正文或发送索引内容。使用既有 014/015 测试、临时正反例与真实受管 Go 服务验证。正式应用端口被占用时，保留原监听者，以隔离回环端口单独验证。
