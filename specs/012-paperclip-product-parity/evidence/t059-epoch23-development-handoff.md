# T059 epoch23 development handoff

日期：2026-08-24

## 已验证边界

| Gate | Result |
| --- | --- |
| epoch23 source lock release validation | Pass；state `complete`；37 patches；canonical source-lock digest `f37557ddfe077b3fa24e77dfff7bbdd8898b0e1cef5ed04db583b54e8ff602e0` |
| immutable predecessor | Pass；epoch22 raw SHA-256 `8d31ba9bd25b61db746fc39ddfe54d46001a353b213636946c0e403181c99ca0` |
| UX patch | Pass；仅追加 `1029-embedded-core-ux-polish.patch`，SHA-256 `5c244b642fd3845646aa058b0ffa9d032efba52e282c9f7bdaa38ef32fc88038` |
| Core authority | Pass；`core-authority.json` SHA-256 `0c4870be67e3c4e7e0eece51500da47ee82dfb85597d9cfdd26ee4851f5ba2b6` |
| operation exact coverage | Pass；23 callsites / 23 handlers / 23 operations；coverage digest `59884ec189ade806c4c2f3b7d9f65931273cd5da0440a2a1c05c0a4a31fcca71`；没有扩大 operation/profile |
| epoch23 runtime assembly | Pass；31,528 files；assembly manifest digest `05666f3340d4dbb4139127942bc04df748e614582a1f831e7f874db1ac820143` |
| static runtime verification | Pass；Darwin arm64；runtime manifest digest `6517a1c8133a9132bd0374f0b6461e4d9be39af855478fb08f6af2852073b6d2`；files digest `ac523854f30ac4c6f822f235868808764d68e220c1e735bbcaa8930a6542ac52` |
| isolated Core IIFE identity | Pass；SHA-256 `b94bb4848be20ebe1425c76897d42cc2cb2a563045a96c584291e4219474ee1b`；11,628,305 bytes |
| focused UX/source-lock/active-wiring tests | Pass；10/10 |
| active runtime identity RED/GREEN | RED 精确观察 epoch22 `aeec…` 与 epoch23 `f375…` 不一致；只更新 `config/paperclip-world-capabilities.json` 后同一命令 Pass 2/2 |
| lint-delta | Pass；changed applicable files 0 errors；full repository 169 errors <= Gate 0 baseline 189；9,267 warnings |
| `npm run build` | Pass；Main、preload、renderer 全部构建成功 |
| `git diff --check` scoped epoch23 paths | Pass |
| cleanup | Pass；删除无引用的失败 replay 中间树 `epoch23-patched`，回收约 746MB；保留 verified/candidate/release、active epoch23 runtime 与 epoch22 rollback |

构建期间仅出现已有的 Vite 动态/静态 import 分块提示、Vue `>>>`/`/deep/` 弃用提示和 npm config future warning；均不改变 exit 0 结论。

## 未验证边界

- 本轮按用户要求没有运行 Electron GUI 自动化、packaged-host E2E、DMG 打包、签名或 release。
- epoch23 的真实 light/dark 视觉、中文可见文案、留白层级、首个任务动线和正常退出保持 `Pending manual acceptance`，不得标为 Verified。
- packaged development proof、签名 artifact、升级证据和其他平台继续分别报告为 Unknown/Unsupported；本 development build 不替代它们。

## 人工验收

1. 当前机器先确认外置卷 `/Volumes/Lenovo` 已挂载；当前开发依赖与 runtime 通过本机软链接放在该卷。仓库代码没有写死该路径，其他机器可正常在仓库本地安装依赖。
2. 在仓库根目录执行 `npm run dev`。renderer 应使用固定端口 `45173`；若端口已占用会立即失败，不应静默切换到别的服务。
3. 打开左侧“Agent 工作台”。加载层应跟随 GitHave 当前明/暗主题，不出现固定黑底，也不应冻结其他标签页。
4. 首次进入应自动落到任务页，不出现 `Unknown workspace view`，不要求先手动点击 Companies。
5. 空任务页只保留一套“创建第一个任务”主引导；不再同时出现右下角重复 onboarding toast。
6. 依次查看任务、项目、智能体、审批。中文模式下标题、按钮、空状态和受限说明不应中英混杂；页面应有可辨识的外边距、内容卡片和工具栏层级。
7. 点击“新建任务”，填写交付目标并创建；确认任务出现在列表，打开详情后可继续更新状态/评论。受限动作应说明“为什么暂不可用”和可做的下一步，而不是只显示“高级能力暂不可用”。
8. 切换 GitHave 明/暗主题与中/英文，确认工作台同步更新且无需重新启动；英文模式允许显示对应英文产品文案。
9. 关闭 GitHave，确认窗口和进程可以正常退出，无 `Object has been destroyed` 或 mutation-drain 未配置异常。

若第 3–9 项任一失败，保留 renderer 控制台的 `[PaperclipWorkspaceDiagnostics]`、Main 终端从 mount 开始的日志、稳定错误码和截图；不要手工修改 complete source lock 或 runtime bundle。
