# 项目：GitHave

AI 驱动的代码仓库助手。技术栈：Electron 35 + Vue 3 + electron-vite + Vuetify 3 + Ant Design Vue。
后端通过 `bin/` 下的 Go 二进制（fm、fm_http、bot、app）提供服务。

## 构建与开发命令

- 安装：`npm install`
- 开发（启动 Electron）：`npm run dev`
- Lint：`npm run lint`
- 格式化：`npm run format`
- 构建（不打包）：`npm run build`
- 打包 mac（当前架构）：`npm run build:mac`
- 打包 mac arm：`npm run build:mac:arm`
- 打包 mac x64：`npm run build:mac:x64`
- 打包 win：`npm run build:win`

> 完整打包流程见 [DEVELOP.md](DEVELOP.md)。

## 项目结构速览

- `src/main/`：Electron 主进程入口
- `src/preload/`：预加载脚本（contextBridge 暴露 API）
- `src/renderer/src/views/`：**v1 旧版页面（维护态，不新增功能）**
- `src/renderer/src/views3/`：**v2 新版页面（当前主战场）**
- `src/renderer/src/service/`：渲染进程业务服务
- `src/renderer/src/store/`：Vuex 状态管理
- `bin/`：Go 后端二进制 + 配置 + 数据库（**不要直接编辑，由独立仓库生成**）
- `docs/`：项目内部文档（API 协议、UI 指南等）
- `specs/`：业务需求规范（SDD 工作流，见 `.claude/rules/sdd-workflow.md`）

## 模块化规则

详细规范以模块化方式组织在 `.claude/rules/`，会按路径自动加载：

- 通用代码风格：[`.claude/rules/code-style.md`](.claude/rules/code-style.md)
- Vue 组件约定：[`.claude/rules/vue-conventions.md`](.claude/rules/vue-conventions.md)
- Electron 架构边界：[`.claude/rules/electron-architecture.md`](.claude/rules/electron-architecture.md)
- 安全要求：[`.claude/rules/security.md`](.claude/rules/security.md)
- SDD 规范驱动开发流程：[`.claude/rules/sdd-workflow.md`](.claude/rules/sdd-workflow.md)

## 关键工作流

- **IMPORTANT**：修改 `.vue` / `.js` 后运行 `npm run lint` 验证，必要时 `npm run format`
- **IMPORTANT**：UI 改动必须在 v2（`views3/`）下做；v1（`views/`）只接受 bug 修复
- **NEVER**：不要修改 `bin/` 下的二进制和数据库文件（`*.db`、`*.exe`、`fm`、`fm_http` 等）
- **NEVER**：不要提交 `.env*`、密钥、证书；安全规则见 `.claude/rules/security.md`
- 业务功能开发使用 SDD 三层文档：`specs/<编号>-<名称>/{spec,plan,tasks}.md`

## 压缩指令

When compacting, preserve:
- 当前任务正在修改的文件完整列表
- 进行中的迁移阶段（v1 → v2 哪些页面已迁移、哪些待迁移）
- 用户给出的具体验证命令和测试结果
- 未完成的 TODO 列表
