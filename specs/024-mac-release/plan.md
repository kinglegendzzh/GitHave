# macOS 发布验证方案

状态 complete。范围仅为验证工具和生产入口的前置阻断。

## §0 现有调用路径

```text
scripts/paperclip/release-platform.mjs:224 verifyLocks → assembleRuntime → packageArtifact → validateDescriptor
scripts/paperclip/package-artifact.mjs:314 createPackageArtifactPlan → verifyToolchain → verifyOfflineCache
scripts/paperclip/release-platform-production.mjs:318 createPlatformAdapter → createDarwinInstallerAdapter
scripts/paperclip/trusted-desktop-driver.mjs:454 hdiutil attach -readonly -nobrowse -mountpoint
scripts/paperclip/release-gate.mjs:440 verifyInstaller → Unknown
```

ZERO CHANGE。复用现有目标矩阵、锁定的构建工具、正式门禁和主进程适配器契约。开发模式与本地自签模式不改。

INCREMENT。增加只读预检和单独的验包命令。预检仅检查固定仓库输入与系统工具，不接受签名或授权布尔值。正式入口在创建输出和启动构建前拒绝缺项。验包模式以受控命令验证已有安装包，在专用目录只读挂载 DMG。只对自有挂载执行分离，分离失败不得递归删除挂载内容。

偏差。现有宿主驱动需要安装与启动应用，不能直接用作离线配对检查。复用锁文件中已有的 yauzl 2.10.0（MIT）流式比对 ZIP，避免解压到磁盘，不引入依赖。校验结果仅覆盖本次物料，不能替代发布者许可、安装交接、宿主端到端、升级或生产发布证明。

## 调用和判读

在仓库根目录用原生 Node 24 运行。预检只查系统工具、锁定构建输入、固定目标路径的文件状态，以及已有升级策略、发布者策略。它不查看钥匙串、签名文件内容、目录中的无关文件或用户配置。输出中 missing 列出未满足的输入，missingArtifacts 列出缺少的配对文件，prerequisites 列出生产策略缺口，evidence 列出仍需独立验收的项目。当前预检不会授予发布资格，阻断时退出 1。

```sh
node scripts/paperclip/verify-mac-release.mjs --mode=preflight --arch=arm64
node scripts/paperclip/verify-mac-release.mjs --mode=preflight --arch=x64
```

只有准备好已签名并装订公证票据的标准包后，才显式运行下面的命令。把示例路径换成存放成对物料的绝对目录。按目标矩阵匹配 GitHave-Paperclip-<版本>-darwin-<架构>.dmg 和同名 .zip。验证依赖该架构的本地运行清单和锁定工具链。

```sh
node scripts/paperclip/verify-mac-release.mjs --mode=verify --arch=arm64 --artifact-directory=/absolute/path/to/pair
```

验包依次检查 DMG 的签名和票据、只读挂载的 GitHave.app 的深层签名、Gatekeeper 的 Notarized Developer ID 结论、应用票据、包名、版本与架构。ZIP 只接收 GitHave.app 下的 POSIX 条目，按 NFC 标准化路径，逐个比较内容 SHA-256、可执行位和内部链接，拒绝额外载荷、重复条目和越界链接。使用 before-pack 的 selectPaperclipRuntime 复核目标及运行清单摘要。验包成功仅输出 ArtifactChecksPassed，publisher 仍为 Unknown，releaseEligible 仍为 false。

现有正式包装器固定请求 DMG，离线构建策略关闭自动发现签名身份。独立准备并验证标准分发物不改变该策略，开发包及本地自签包仍沿用原限制。生产适配器和预检复用同一份未绑定的发布者策略。工具链验证、离线缓存内容验证和原有正式门禁均保留。
