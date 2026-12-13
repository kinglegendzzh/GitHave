# 024 行为切片

状态 complete。R3，由主控统筹独立审查。同一冻结节点最多两个正交审查轴，必要时仅一次定向复审，合计上限三次。

| 切片 | 范围 | 验证 |
| --- | --- | --- |
| T1，AC1、AC3 | scripts/paperclip/package-artifact.mjs、release-platform-production.mjs 及 Mac 预检 | 两架构本机只读预检，原有包与平台测试，正式入口缺项零写入 |
| T2，AC2 | scripts/paperclip/verify-mac-release.mjs 及配对检查 | 临时目录内两份无签名合成内容比对，字节、链接、可执行位及路径负例，检查无安装或发布副作用 |
| T3，AC1–3 | 获授权仅新增 tests/unit/paperclipMacReleaseEvidence.test.mjs | 固化只读预检、未授权参数拒绝、标准包配对正反例、阻断后保留既有暂存目录，保留所有既有断言 |

## 2026-12-13 本地验收

- 原生 arm64 Node 24.14.0 下执行两目标预检，均退出 1，返回 Blocked 和 releaseEligible=false。八项工具与两个目标的锁定构建工具链均可用。两目标都缺指定离线缓存清单、有效的 GITHAVE_CC_SWITCH_CORE_ROOT，生产发布者策略缺身份绑定，升级锁标明首发没有既往物料。
- arm64 已有运行清单和 DMG，输出目录已占用，缺配对 ZIP。x64 缺运行清单、DMG 和 ZIP。这里仅确认文件存在性。未删除、替换或检查历史包内容。
- 新增测试 8/8，连同 beforePackRuntimeSelector、darwinInstallerAdapter、localMacPackagePolicy、localMacRelease、packageArtifactWrapper、releaseGate、releasePlatformWrapper 共 47/47 通过。临时夹具使用普通字节和真实 ZIP 流，无签名断言。阻断路径执行构建命令 0 次，既有暂存目录保留。
- 真实签名、装订、公证、只读挂载、安装交接、宿主 E2E、快照与升级验证均未运行。未查询钥匙串或宣称本机缺少证书。签名、公证、正式门禁和发布仍需单独验收。

```sh
node --test --test-concurrency=1 tests/paperclip/unit/{beforePackRuntimeSelector,darwinInstallerAdapter,localMacPackagePolicy,localMacRelease,packageArtifactWrapper,releaseGate,releasePlatformWrapper}.test.mjs tests/unit/paperclipMacReleaseEvidence.test.mjs
```

## 补充的 arm64 输入检查

在独立目录找到现有 CC Switch Core 1.0.0，verifyCcSwitchCoreBundle 核对清单、锁定输入和 502 项组件成功。已有 Electron 35.1.4 darwin-arm64 归档与项目依赖校验值相符。只在新临时目录复制此归档并生成缓存清单，createPackageArtifactPlan 的 development 模式通过。没有改动既有缓存或正式发布目录，未执行打包器。此检查不能证明离线构建所需的全部输入已经齐全。默认正式缓存、发布身份、签名公证、实装和升级证明仍待补。
