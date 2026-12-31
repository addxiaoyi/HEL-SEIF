# macOS 测试版与本机构建

## 公开测试版下载

目前还没有 macOS 公开测试版 Release。后续公开测试版使用 `mac-test-` 开头的独立标签，可在 [GitHub Releases](https://github.com/addxiaoyi/HEL-SEIF/releases) 查看。v1.17.18 的 Intel x64 与 Apple Silicon ARM64 已分别在 macOS Intel 和 Apple Silicon GitHub-hosted runner 上成功打包，主程序 CPU 架构检查通过。未签名测试 ZIP 以 Actions 归档提供，预计于 2027 年 1 月 14 日（UTC）到期，并非正式版附件。[双架构打包与归档](https://github.com/addxiaoyi/HEL-SEIF/actions/runs/52960846944) · [发布与验收记录](releases/v1.17.18.md)。目前没有 Mac 实机运行验收，程序也没有 Apple Developer 签名或公证。v1.17.17 的历史记录仍保留在[旧版打包记录](releases/v1.17.17.md#macos-打包记录)。

取得公开测试包后，按 Mac 芯片选择 ZIP：

| Mac 芯片                                      | 选择的 ZIP                    |
| --------------------------------------------- | ----------------------------- |
| Apple Silicon（M1、M2、M3、M4、M5 等 M 系列） | 文件名含 `mac-arm64-unsigned` |
| Intel                                         | 文件名含 `mac-x64-unsigned`   |

解压对应 ZIP 后，将 `Helself.app` 放入「应用程序」。公开测试版会附带 `SHA256SUMS.txt` 和 `BUILD-VERIFICATION.json`，用于核对下载文件、构建来源、应用版本与 CPU 架构。请按芯片选择测试包。

这些程序未使用 Apple Developer 证书签名，也未完成 Apple 公证。若系统阻止打开，可参考 [Apple 关于打开来自未知开发者应用的说明](https://support.apple.com/zh-cn/102445)，确认来源后再决定是否打开。

[社区用户曾在 MacBook Air M5 上试用 1.6.0 的 ARM64 包并提供截图](https://github.com/addxiaoyi/HEL-SEIF/issues/2#issuecomment-6072196096)。v1.17.18 的 x64 与 ARM64 构建均已通过打包和架构检查，macOS 实机运行仍待确认。

如遇问题，欢迎在 [Issue #2](https://github.com/addxiaoyi/HEL-SEIF/issues/2) 补充 macOS 版本、芯片类型、应用版本、复现步骤和错误表现；分享截图或日志前，请隐藏账号、密码、令牌等个人信息。

## 在本机构建

Helself使用 Electron，可在 macOS 本机开发和打包。项目持续集成使用 Node.js 22，最低需要 22.13；本机用量索引使用内置 SQLite。建议先使用相同版本与随附 npm，避免把 Node.js 26 / npm 12 的安装策略差异误判成代码错误。

```sh
npm ci
node node_modules/electron/install.js
npm run typecheck
node --test scripts/package-stage.test.mjs
npm run desktop:pack -- --mac --arm64
```

Intel Mac 将最后一条的 `--arm64` 换成 `--x64`，并在对应架构的机器和 Node.js 环境运行。产物在 `release/v<版本>/mac-arm64/Helself.app` 或 `release/v<版本>/mac/Helself.app`。需要 DMG 时使用 `npm run desktop:dist -- --mac --arm64`（Intel 使用 `--x64`）。

Electron 下载受网络影响时，可只为此次安装设置可信镜像，例如：

```sh
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

这仅调整 Electron 运行时下载地址。不要使用全局 `allow-remote=all` 绕过 npm 的远程依赖保护，也不要删除锁文件或用 `--force` 掩盖依赖不一致。

打包器现在先解析暂存目录的真实路径，并只用该目录作为 npm 子进程的 `cwd`，不再额外传入 `--prefix`。这解决了 macOS 的 `/var` → `/private/var` 路径别名导致刚生成的锁文件被 `npm ci` 判断为不同步的问题；打包前还会检查主进程依赖的版本与仓库锁定版本一致。

GitHub Actions 的「macOS 打包检查」分别在 Apple Silicon 和 Intel runner 上生成 `.app` 并校验二进制架构，上传的 ZIP 是未签名测试产物。「macOS 公开测试版发布」在选定成功构建后，核对来源正式标签的提交、Actions 附件摘要、ZIP 完整性、应用版本与架构，再将原始 ZIP 发布为独立 Pre-release。发布过程中不重新打包程序，也不执行 Apple Developer ID 签名与公证；不能把这些测试 ZIP 描述为已签名正式安装包。
