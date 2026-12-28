# 发布流程

当前正式版为 v1.17.15。v1.17.16 Windows x64 离线包有本机候选构建，正式版本号、全部 Windows 与网页发布资产和官网在正式工作流完成前均保持 v1.17.15。

本机当前没有有效 Authenticode 代码签名证书，GitHub Actions 也没有配置签名材料。证书启用后，正式 release.yml 工作流必须选择 `signed` 并从最终源码标签重建整套附件，复核代码签名、时间戳与签名收据，再执行正式安装、从稳定版起始的应用内公开更新和发布在线安装器验收。任何签名检查失败都必须保持发布步骤未执行。没有证书时只有正式发布明确选择 `unsigned` 才能产生未签名 Release，且说明需标出未签名限制。

当前正式公开版本为 1.17.15。正式 Release 于 2026-12-27 公开，包含在线安装器、离线安装包、便携版、浏览器扩展和应用内更新附件。托管正式流水线 [#52076323110](https://github.com/addxiaoyi/HEL-SEIF/actions/runs/52076323110) 成功完成 Windows 与多架构网页版验证，托管公开在线安装验收 [#52087808415](https://github.com/addxiaoyi/HEL-SEIF/actions/runs/52087808415) 通过。发布后监控本机检查也已通过，完整状态见 [v1.17.15 发布记录](releases/v1.17.15.md)。`package-desktop.mjs` 强制禁止发布并拒绝其他发布模式，正式 Release 仍由最后独立的 GitHub 上传步骤创建。

Windows 完整卸载需额外检查 electron-updater 在实际 `%LOCALAPPDATA%\helself-updater` 的缓存下载和恢复副本。发布验收让 NSIS 处理这项目录的清理，并在随后对同一目录实读断言为空。测试子进程传入资料隔离路径时，也需验证更新进程和安装器在同一个 `LOCALAPPDATA` 下使用各自路径，以免残留检查指向另一处缓存。

当前分支的前端性能维护改动已进入 v1.17.14 公开附件。首页监控卡、资产详情、SSH 终端、命令面板、资产表单、邮件阅读器和设置分组改为按需加载，Markdown 解析器只在导入或保存 Markdown 内容时加载，文档编辑器、Recharts 图表和网页终端也在进入对应页面或面板时加载。桌面和网页版初始入口分别为 464.39 kB 和 464.34 kB，gzip 分别为 142.41 kB 和 142.39 kB，构建报告不再出现无效动态导入警告。文档列表壳约 13.52 kB，编辑器约 423.18 kB，图表约 345.83 kB，终端约 331.17 kB。

更新器在下载失败或校验失败后清理无效安装包并保留可用版本信息，桌面更新页提供“重新下载”；安装准备或安装器启动失败时保留已校验载荷并提供“重试安装”。Windows 专用 `node scripts/updater-engine-integration.mjs` 使用真实 NSIS 更新引擎、隔离 HTTP 服务、Windows ACL 和已退出进程后重启的 Electron 进程，验证损坏包拒绝后重下、半途断线后重试、写入权限恢复后的安装重试、安装器启动错误后的重试、应用重启后恢复已校验更新缓存、并发请求合并和禁止降级。隔离载荷使用替代安装入口，完整安装升级与用户资料保留由安装验收脚本执行。源码提交 `eb0e81e` 已通过这两类 Windows 验收，包含 `ExecWait` 快捷方式 helper 修复后的重建包安装、首次启动、覆盖升级和卸载。v1.17.14 的独立公开在线链路验收仍在进行。[Windows 验收 #51892662937](https://github.com/addxiaoyi/HEL-SEIF/actions/runs/51892662937)

## 不发布的 Windows 安装验收

`.github/workflows/windows-validation.yml` 仅支持手动启动，仓库权限为只读，不创建 Release、标签、镜像或网站部署。它在 GitHub 托管的一次性 Windows runner 中构建当前分支，执行 `scripts/windows-installation-qa.ps1`，验证真实安装、启动、同版本覆盖升级、文档和密钥库保留、快捷方式图标、自启偏好与卸载清理，并上传七天有效的验收产物。

该工作流包含 Windows 临时路径规范化、国际化检查、原生终端及快捷方式辅助程序测试。它强制触发原生通知初始化，并在安装、首次启动、覆盖和升级后启动四个阶段检查目标、图标、工作目录、AUMID 与 GUID 类型的 Toast 激活身份。最终源码提交推送后，可对发行分支执行：

```bash
gh workflow run windows-validation.yml --repo addxiaoyi/HEL-SEIF --ref codex/complete-quality-and-installation
```

将工作流实际验证的提交、运行地址、结论和产物清单写入本轮验收记录。工作流成功不创建公开下载地址；源码检查、打包、完整试装及公开发布分别记录。

本机运行时会拒绝执行完整试装，避免改写维护者的注册表和已安装程序。跨历史版本升级、管理员 UAC、磁盘满与第三方安全软件仍需专用测试环境。本流程准备完成不代表远端运行已经通过。

## 产品主页与下载状态同步

[GitHub Pages 下载页](https://addxiaoyi.github.io/HEL-SEIF/)使用 `site/` 下的模板和图片，版本、日期、更新摘要、安装包、插件及校验文件地址由最新已发布的 GitHub 正式版生成，不读取尚未发布的 `package.json` 版本。

`产品主页` 工作流在页面源码改动、Release 发布、编辑、删除或撤回，以及 `Windows 正式版` 流水线成功后自动部署，也支持手动运行。使用 `workflow_run` 接续自动发布，因为 `GITHUB_TOKEN` 创建的 Release 不会触发另一条 `release` 工作流。

构建时分页读取全部 Release，排除草稿和预发布，按 `published_at` 选出最新正式版。查询成功但没有正式版时，明确传入 JSON `null`，页面显示“尚无正式版”，不生成安装包直链。API 失败、JSON 损坏或选中正式版缺少完整附件时仍报错，不能用 `null` 掩盖错误；失败时保留现有线上站点。

使用 Bash、GitHub CLI 和 jq 进行与工作流一致的本地预览：

```bash
set -euo pipefail
mkdir -p release
gh api repos/addxiaoyi/HEL-SEIF/releases --paginate --slurp > release/pages-releases.json
jq 'map(.[]) | map(select(.draft == false and .prerelease == false)) | sort_by(.published_at) | reverse | .[0] // null' \
  release/pages-releases.json > release/pages-release.json
node --test scripts/build-site.test.mjs
node scripts/build-site.mjs release/pages-release.json release/site
```

再用静态服务器查看 `release/site`。页面为完整静态 HTML，访客无需请求 GitHub API；正式版存在时，所有下载入口绑定同一版本，资源使用内容摘要更新缓存。发布状态的改变应同时检查首页、使用指南和同步说明页。

界面改动后，在开发预览已启动时运行 `node scripts/capture-site.mjs`，重新生成资产总览、文档阅读、用量图表与浏览器密码迁移四张展示图。只更新迁移界面可使用 `--passwords-only`。脚本只使用独立浏览器上下文和示例资料，不连接真实桌面数据或外部账号。检查图片后随 `site/` 一起提交；截图不会在每次发布时自动重拍。

## 版本准备

核对 package.json、package-lock.json 根版本、browser-extension/manifest.json 与 src/lib/changelog.ts 的当前版本均为 1.17.16。执行 `node scripts/write-changelog.mjs` 同步 CHANGELOG.md。`v1.17.13`、`v1.17.14` 和 `v1.17.15` 说明保留历史范围，`v1.17.16` 发布说明记录本轮构建与公开验收。目标标签 v1.17.16 不得早于正式 Windows 工作流创建，也不得指向未经 Windows 验收的提交。

## 必须验证

```bash
npm ci
npm --prefix services/identity-login ci --omit=dev --ignore-scripts
npm run typecheck
npm run lint
npm run i18n:check
npm test
npm --prefix services/identity-login test
npm run desktop:build
node scripts/agent-integration.mjs
node scripts/ai-subscription-integration.mjs
node scripts/website-account-integration.mjs
node scripts/mail-client-integration.mjs
npm run build
npm run web:build
```

Windows 上另运行 `npm run terminal:build` 和 `npm run windows-shell:build`，编译并执行原生终端及真实临时快捷方式 COM 测试。文档保存需覆盖版本冲突、草稿保留与另存副本；同步需覆盖本地读取失败不传播删除；粘贴整理需覆盖过期请求和跨面板状态。定向测试与真实界面用例分别记录，不重复累加到完整 `npm test` 的总数。

检查桌面首次启动、升级解锁、Markdown 输出、主题化下拉菜单、锁库状态以及未配置网络服务时的错误。AI 订阅需检查快速登录入口、自动及手动回调、重复授权、分类额度，以及刷新失败后仍保留账号和上次结果。本版还需确认等待授权时回调输入直接可见，验证授权与同步额度阶段分别显示，令牌请求的 403 / 429 不被误写成额度查询错误。头像与资产图片需检查上传、更换、移除、保存及重启恢复，并确认超限文件和无效格式被拒绝。

0.3.0 另外检查网站账号类型选择、URL 清理、加密保存失败处理、注册邮箱关联、重载和导出无凭据。邮箱覆盖 TLS 验证、首次基线、UID 重置、未读与新增区分、取消和锁库。Agent 的实时邮箱许可必须在主进程检查，定位凭据只能返回位置。推送覆盖默认关闭、首次不发送、独立游标、渠道验证、失败重试、取消和不含邮件内容的通知正文。真实推送验收由维护者使用自己授权的接收目标操作，不能用自动化向私人或群聊目标发测试消息。

网页开发和生产输出均执行 browser-smoke，查看桌面及移动截图。真实供应商登录由账户持有人在网页完成，不通过自动化读取私人浏览器会话。Release 说明分别记录自动化验证和真实账号验证的范围；额度查询来源不能写成各家网页订阅的全部权益。

## 生成与上传

```bash
npm run desktop:dist -- --win --x64 --publish never
npm run desktop:portable
npm run desktop:online
npm run extension:build
```

打包脚本将主进程及编译后的界面放入系统临时目录中的独立暂存区，使用仓库锁文件版本安装 `ssh2`、`electron-updater`、`imapflow`、`openai`、`minisearch`、`nodemailer`、`mailparser`、`html-to-text`、`sanitize-html`、`unified`、`remark-parse`、`remark-gfm`、`js-yaml`、`@noble/hashes` 及其运行依赖（清单在 `scripts/package-stage.mjs`，主进程新引用的第三方包没有加入清单时打包会直接报错），再通过 electron-builder 内置的目录遍历器收集依赖，避免将网页构建工具装进桌面包。暂存区先解析真实路径，npm 子进程只通过工作目录定位项目，避免 macOS 符号链接路径与 `--prefix` 解析不一致。排除可选原生加速模块，SSH 使用库自带的 JavaScript 实现；无需 Visual Studio 编译环境。复用本机已安装的同版本 Electron，输出到 `release/v版本号/`；构建结束清理暂存区。

安装包生成后检查版本和包内容，运行 `node scripts/release-smoke.mjs release/v1.17.16/win-unpacked/Helself.exe` 和 `node scripts/packaged-profile-integration.mjs release/v1.17.16/win-unpacked/Helself.exe` 验证打包程序及资料重启保留。这些脚本使用独立临时数据目录，不修改日常资料；完整试装仍交给一次性 Windows runner。

记录最终源码提交、各命令的实际结果、签名状态及尚未验收的边界。输出目录为 `release/v1.17.16/`，安装器、在线载荷、便携版和更新元数据必须来自同一批构建。不得沿用旧构建的大小、摘要或测试数量。

发布时显式选择源码、文档和必要资源，不提交临时截图、日志、用户数据或运行目录。先检查待选提交的 Windows、网页、安装器与应用内更新验收，再由正式流程创建 `v1.17.16` 标签和对应 Release，上传同一构建批次的 `Helself-1.17.16-setup.exe`、在线引导器、便携版 ZIP、浏览器扩展包、`latest.yml`、blockmap、`WINDOWS-SIGNATURES.json` 与 `SHA256SUMS.txt`。创建 Release 后检查公开下载、Pages 版本展示和 Windows 公开升级验收。

1.3.1 的 Windows 正式发布流水线额外运行 `passwords-desktop-integration.mjs` 验证实际打包程序的 CSV、加密库、后台资产同步、锁库与文档保存，并在 `extension:build` 后运行 `browser-companion-integration.mjs` 加载真实扩展，覆盖原生表单整页导航、多账号填写与文档提示。依赖中文界面标签的 Electron 测试必须显式设置 `locale: "zh-CN"`，不能依赖开发机的系统语言。测试只使用独立临时资料和合成账号，不读取真实浏览器密码库；真实浏览器原生 CSV 导入结果与第三方在线文档兼容性应单独记录。

0.5.0 还需验证文件夹默认收纳、自定义分组、批量移动及重载恢复，邮件阅读、显式已读、加密草稿、发送确认、锁库取消与窄窗口布局。协议使用本机 fixture 测试，不向真实收件人发送测试邮件；真实 IMAP/SMTP 登录与最终投递单独记录，不能由 mock IPC 成功推断。

0.6.0 还需检查纯文本 Markdown 与 HTML 排版、原文切换、表格窄屏滚动、加载占位及减少动态效果。安全回归应验证脚本、事件属性、表单和外部样式被移除，远程图片在授权前无请求，切换或刷新邮件不继承许可，CID 图片受格式和大小限制。检查账号及发件人头像上传、重载恢复、移除和导出边界。Agent 覆盖空组、未分组、分组改名与移动、分页目录，以及工具和 RAG 结果不含密码、正文、草稿或图片。

首次公开仓库时检查可达历史、截图和附件，不只扫描当前目录。确认源码许可证及第三方声明，排除用户数据、真实邮箱、Token、回调链接及个人浏览器截图。历史中已存在的信息不能靠删除当前文件解决，历史处理和仓库可见性变化应由维护者明确决定。

Windows 正式发布仅由手动运行 `release.yml` 创建；推送标签不会隐式启动发布。流水线默认要求可信 Authenticode 签名；只有明确选择 `signing_mode=unsigned` 才会放行未签名附件，并记录所有目标文件的 `NotSigned` 状态。当前没有可用签名证书或 `HELSELF_SIGN_CERT_BASE64`、`HELSELF_SIGN_CERT_PASSWORD`、`HELSELF_SIGN_CERT_SHA1` 配置。v1.17.15 已按显式 `signing_mode=unsigned` 发布。下一正式版启用签名时，需要配置受信任证书并重跑安装、升级、应用内更新和卸载验收。证书私钥与密码不得写入仓库。

## 1.17.2 原生在线安装器

离线包完成后运行 `npm run desktop:online`，编译并测试 WPF 原生引导器；如启用签名，应先完成离线包签名。引导器中固定同一版本离线包的官方地址、长度与 SHA256；离线包被重新签名或重新构建时必须重新生成引导器，最后才计算 SHA256SUMS。新增发布附件 `Helself-版本-online-setup.exe`，不要用它替换 `latest.yml` 指向的离线包。

运行 `node scripts/installer-startup-integration.mjs`，使用隔离的 HKCU 测试键验证实际 NSIS 宏，不触碰日常自启项。Windows CI 额外设置 `HELSELF_INSTALLER_REAL_TEST=1`，在一次性 runner 上试装与卸载实际包，检查目录、版本、自启项与卸载清理；此开关禁止在日常电脑执行。

下载页同时提供在线、离线和便携版，旧 Release 没有在线附件时不伪造下载地址。GUI 预览、真实下载与真实安装检查分别记录；Windows 管理员授权确认和第三方安全软件提示不能由 UI 单元检查替代。

公开发布后补做一次现场链路验收。使用干净的 Windows x64 环境，从产品主页打开同一版本的在线安装器，记录公开附件响应、引导器显示的版本、载荷地址与长度。运行引导器，确认它从 GitHub 下载公开的离线包，下载中断后可以重试，下载完成后继续安装并首次启动 Helself。记录下载、安装、首次启动和卸载结果，不把 CI 中运行内嵌离线包的结果写成公开 CDN 下载成功。网络不可达时保留失败证据，待网络恢复后重试。

仓库中的 Windows 公开在线安装器验收手动工作流会在一次性 windows-latest runner 上读取指定 GitHub Release，下载公开在线安装器，通过 WPF UI Automation 选择隔离的当前用户目录，等待在线安装器从公开地址下载并校验离线包，启动已安装程序后执行静默卸载。工作流在安装前拒绝已有 Helself/Nanpad 安装、快捷方式和自启项，卸载后检查程序、注册表、快捷方式和自启项，并上传日志。该流程只验证公开 CDN 安装链路，不会创建 Release 或替换附件。

### Authenticode 签名验收

正式 Release 工作流在 GitHub 托管的临时 Windows runner 导入 PFX。将 PFX 文件的 Base64 编码保存为 Actions secret `HELSELF_SIGN_CERT_BASE64`，需要密码的 PFX 才配置 `HELSELF_SIGN_CERT_PASSWORD`，并将证书 thumbprint 配置到 repository variable `HELSELF_SIGN_CERT_SHA1`。工作流确认 PFX 包含目标证书，核对目标证书的私钥、有效期和代码签名 EKU，允许 PFX 附带证书链。导入阶段会记录本次新增的证书，即使导入或校验失败，任务末尾也会删除新增证书及其私钥，并清理临时 PFX。证书应由可信 CA 签发，PFX 只包含本次签名所需材料。

本机打包也可将同一代码签名证书安装到 Windows 当前用户证书存储区 `Cert:\CurrentUser\My`，再设置 `HELSELF_SIGN_CERT_SHA1`。签名步骤使用可信时间戳服务并验证实际签名结果；构建后运行 `scripts/verify-windows-release-signatures.ps1` 检查签名者、时间戳和目标文件。签名后的包必须重新执行全新安装、首次启动、覆盖升级、应用内更新、卸载和在线安装器下载验收。证书私钥、密码和完整证书内容不写入仓库或日志。

### 真实模型、邮箱和云端探针联调

联调前需要准备模型服务商、API 根地址、可用模型名与独立额度，专用邮箱的 IMAP／SMTP 主机、端口与 TLS 方式，以及探针服务端和独立采集主机的隔离环境。API Key、邮箱授权码、管理员 Token 和 Agent 凭据通过应用设置及对应主机的受限配置文件录入。邮件发送需预先确定受控收件目标并取得发送授权。

本项目尚无这些真实服务的隔离凭据与环境，现有合成服务回归不能算真实联调结果。执行者在本机安全保存凭据，不向仓库、聊天或普通验收日志写入 Key、密码、Token、Agent secret、邮件正文或收件地址。每条记录只填服务商／阶段、UTC 时间、结果、错误类别与是否重试。

| 服务     | 联调前置配置                                                                                                                                                                                           | 实际执行入口                                                                                                                                                                                                                | 真实服务步骤和记录                                                                                                                                                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型     | 在 Windows 桌面端打开「设置 → 模型与知识库」，使用隔离的提供商账号、API Base URL、模型名和 API Key。优先选额度独立且能查账单用量的模型。                                                               | 先点「读取模型」，再点「测试连接」；设置小额输出上限，以一份无敏感资料的测试文档验证知识库导入、检索问答和流式结束。                                                                                                        | 单独记录模型列表、连接延迟、流式完成、限时超时、过期／错误 Key、授权模型之外的拒绝和低余额响应。只在服务商正式账单或额度接口可读取时记录额度来源、查询 UTC 时间和返回状态；OpenAI 兼容模型端点不提供统一余额查询，禁止把 Helself 本地 Token 计数写成提供商余额。修复 Key、授权或额度后重新测试一次。 |
| 邮箱     | 使用独立测试邮箱和客户端授权码／专用凭据，IMAP 993 TLS，SMTP 465 TLS 或 587 STARTTLS；证书必须正常验证。提前设定维护者控制的收件地址，仅向该地址发送一封有唯一标记的测试邮件。                         | 打开邮箱资产和「邮件工作台」保存凭据及 IMAP／SMTP 主机端口，然后手动连接、刷新和发送。                                                                                                                                      | 依次记录认证、初始 UID 基线、未读计数、增加一封邮件后的新 UID、指定邮件正文与附件下载、TLS 主机名错误、授权码错误、SMTP 接受结果以及收件箱最终收到标记邮件的独立结果。对错误凭据只验证失败后是否清除临时输入，不保存或复用失败密码；明确获准后才向预设目标发信。                                     |
| 云端探针 | 参考 [独立探针部署说明](../services/probe/README.md)，创建隔离 Linux 主机或虚拟机、独立域名与可验证 TLS 证书、专用管理员 Token 和每 Agent 独立凭据。Agent 采集主机须与服务端主机分离并限制管理端访问。 | 用 `helself-probe server` 启动服务端，具体 TLS、Token 文件和数据库参数见部署说明；在「云服务与探针」录入根地址和管理员 Token，注册测试主机，再在采集主机执行 `helself-probe agent --config /etc/helself-probe/agent.json`。 | 验证健康端点、管理员连接、首次主机注册与凭据展示、实际指标和历史、桌面读回、HTTP 及 TCP 正常／失败检查、暂时断网、Agent 自动重连、离线显示与恢复。撤销测试 Agent 后确认旧凭据无法再报数，并删除隔离主机及历史。分别记录服务端接受、Agent 最近上报、桌面读回和恢复时间。                              |

一次性测试数据结束后，删除新建探针主机与检查项，停止测试 Agent／隔离服务并撤销临时凭据，清除本机密钥库和下载／临时工作目录中的测试凭据及邮箱内容。未提供真实配置前只记录为「待凭据」，不得将合成服务通过、SMTP 接受、协议响应或探针健康端点单独写成端到端联调成功。

## 公开发布后监控

`.github/workflows/release-monitor.yml` 每六小时、Release 发布或编辑后，以及 Windows 正式版流水线成功后检查最新正式版。它核对 Release 附件集合与公开下载响应、`latest.yml` 的版本和 Windows 更新目标、产品首页及使用指南的响应与在线安装器入口。在线引导器会完整读取并核对字节数，较大的附件用 HEAD 请求核对公开响应和长度，避免定时任务重复下载整份离线程序。

此检查只记录当前公开资源可达性，不采集个人 IP、设备、账户、登录或更新会话。GitHub 公开汇总下载计数可以作为粗略发布趋势，不能区分用户，也不等于安装成功；登录失败、实际更新失败与自托管实例启动错误没有隐私安全的现成遥测通道，仍需用户主动反馈或由管理员在本机查看日志。

维护分支中的公开更新验收工作流可以通过 `public_update_from=v1.17.14` 启动。工作流按指定正式 Release 下载基线安装包，再下载源码版本 Release 的安装包与 `latest.yml`，以隔离的当前用户资料真实执行 electron-updater 检查、下载、完整性验证、NSIS 升级和新版本首次启动。安装前资料中写入唯一文档标记，升级后重新读取确认保留；卸载后分别记录程序、注册、快捷方式、协议、通知、自启及更新缓存的原始状态，再清理专用 profile、下载和临时文件。记录若显示 updater cache 在卸载后仍存在，应如实列为卸载器残留，不能只凭验收脚本随后删除而判定卸载已清理。

2026-12-26 11:33 UTC 本机检查 v1.17.14 时，八项附件响应、latest.yml 与首页和指南链接均通过。

此前本地 `node scripts/release-monitor.mjs` 已检查通过 v1.17.14 八项公开附件、更新元数据及主页和指南链接。2026-12-26 09:23 UTC 的复跑在请求 GitHub 附件 CDN 时连续三次遇到连接超时，随后 11:33 UTC 重跑全部通过。

## 1.4.0 应用内更新验证

发布必须包含安装包、`.exe.blockmap`、`latest.yml`、Windows 便携版 ZIP、配套插件 ZIP 和 SHA256SUMS。便携版由 `npm run desktop:portable` 从同一次构建的 `win-unpacked` 打包，附加 `portable.txt` 标记，不重新编译。`latest.yml` 由同一次 electron-builder 构建生成，不手写摘要；安装包的 SHA512 和长度必须匹配元数据。只上传安装包会导致应用内检查或下载失败。验证默认监控及锁库采集、Markdown 导入与重启保存，并运行更新引擎真实下载和坏校验拒绝测试、更新 UI 与保存失败测试。

## 1.5.0 工作区与缓存验证

除上述检查外，开发预览运行时执行文档导航、关系与监控界面、AI 修改建议交互回归；密钥库回归使用 Electron 与隔离数据目录：

```bash
node scripts/document-navigation-integration.mjs
node scripts/relations-usage-ui-integration.mjs
node scripts/agent-actions-ui-integration.mjs
node scripts/vault-usability-integration.mjs
```

正式包生成后，另运行工作区集成验证：

```bash
node scripts/workspace-v150-integration.mjs release/v1.6.0/win-unpacked/Helself.exe
```

该命令从参数指定的实际程序启动，核对版本并使用独立临时资料；通过本机合成模型服务验证文档修改、账号元信息修改与关系提案的真实主进程链路，不使用日常凭据或真实模型额度。省略程序参数会启动源码主进程，不能替代正式包验证。

验证文档「＋」菜单、跨页面拖入、目录与首尾定位、切页缓存及未保存草稿保护；文档保存、删除与一次导入 50 篇应通过增量通知更新缓存，不触发全列表重新枚举，无载荷的旧式通知仍可补读。检查关系图只显示真实关联、建议经确认写入、文档绑定和解除后的持久化。用量页应先展示图表与明细，「采集与监控」详情可打开、关闭并切换历史筛选；来回切页不能反复触发远程采集。

密钥库检查整行打开账号、取消／错误／正确解锁后继续操作、主动锁定及再次隐藏凭据。导航在明暗主题、不同缩放和窄窗口下检查图标与选中背景居中、阴影边界、滚动区域和固定底部入口；文档与弹窗动画须尊重减少动态效果设置。

AI 回归用本机合成模型服务，验证失败重试采用当前配置与权限、建议只读预览、确认写入、重复应用与过期拒绝，以及并发编辑后的版本冲突。`npm test` 包含文档、关系、缓存和修改提案单元测试；不能以协议回归通过宣称用户的真实 API Key 或服务商鉴权已经修复。Release 验证记录须在实际命令结束后填写，并区分开发预览、打包程序及真实账号验证范围。

## 1.5.1 导航入口验证

检查窗口顶部「系统设置…」可打开设置，侧栏底部保留解锁／锁定密钥库，且侧栏不再显示独立关系图入口。进入「标签 → 关系图 → 全部资源」确认资产、未绑定文档和已保存关联仍可查看；服务器等分类页的卡片／表格／关系图切换继续可用。历史版本发布说明保留其当时的入口描述，不改写为新版行为。

## 1.5.2 AI 授权、用量刷新与输入区验证

开发预览运行时执行下列回归：

```bash
node scripts/agent-access-ui-integration.mjs
node scripts/agent-composer-integration.mjs
node scripts/usage-live-chart-integration.mjs
```

检查缺正文／提案权限时出现明确授权卡，点击后复用原问题且不重复添加用户消息；新问题不继承本次权限。标题改名不应读取正文，提案须呈现前后标题并经确认才保存；并发正文或标题变化、文档删除及重复应用应被拒绝。实际打包程序还需通过主进程与本机合成模型服务验证此链路；浏览器桥接回归不能代替正式包验证，更不能据此断言真实 API Key 已通过鉴权。

输入区检查单行、多行、发送／停止切换、100%／125%／150% 缩放与窄屏，固定操作区不得偏下、越界或遮挡文字。能力面板展开与收起均应有过渡，关闭时不可操作；减少动态效果设置须生效。

用量检查采集完成事件更新当前页面，统计未变化的状态通知不重新读取全量记录；切页和图表渲染不得触发额外远程采集。以大额历史值和今日小额非零值同时存在的合成数据，核对今日明细、真实坐标圆点、提示框和数据表一致，零值与缺失日期不画成非零用量。保持约 10 秒本机日志扫描，发布说明不得写成所有 AI 软件均可实时读取。

1.5.2 插件仅同步版本号与下载包名，没有新增插件功能。版本一致性检查应确认 `package.json`、锁文件根版本和 `packages[""].version`、扩展清单与首条更新日志一致；锁文件依赖版本不作整体替换。

## 1.6.0 身份、账号与社区反馈验证

开发预览运行后检查 Markdown 源码、GFM 预览、转换确认、原文导出及重载；文档账号提取检查候选修改、多选、锁库失效、同站多账号与来源文档关联。界面回归命令如下：

```bash
node scripts/document-markdown-integration.mjs
node scripts/document-account-extract-integration.mjs
node scripts/service-assets-ui-integration.mjs
node scripts/wxpusher-ui-integration.mjs
node scripts/page-scroll-integration.mjs
```

运行 `node scripts/identity-totp-desktop-integration.mjs release/v1.6.0/win-unpacked/Helself.exe` 验证隔离正式程序中的身份授权、本人帖子全文与账号提取、TOTP 和锁库链路。通过测试进程替换网络与系统浏览器调用，不读取真实身份或向论坛发送授权信息，并明确关闭测试资料的本机日志采集。省略程序参数会启动源码主进程，不能替代打包程序检查。

`npm test` 包含身份回调与缓存、TOTP、文档账号提取、采集周期、Markdown 源码、服务资产、WxPusher 和打包暂存目录回归。检查服务器仅手动模式不自动连接，切换周期后复用相应缓存；本机 Token 监控不随之停止。WxPusher 只用合成响应验证请求格式与失败处理，不向真实接收目标发送测试消息。

Linux.do 的真实 OAuth 需要账户持有人在软件里配置自己的 Connect 应用并授权。公开帖子访问还取决于论坛权限与网络策略，HTTP 403 必须原样解释为请求被拒，不能绕过或宣称取得私有帖子。发布记录应分别列出协议测试与真实账号验证范围。

macOS 的 Apple Silicon / Intel 构建由「macOS 打包检查」工作流验证，成功后仅产生未签名测试 ZIP。具体命令、路径与限制见 [macOS 构建说明](MAC-BUILD.md)。没有实际工作流结果时，不填写 macOS 构建通过；Windows 测试不能替代 macOS 构建、运行、签名或公证验证。

1.6.0 发布附件使用 `Helself-1.6.0-setup.exe` 和 `Helself-1.6.0-browser-extension.zip`，插件目录为 `helself-browser-extension`。仓库、Pages 下载页、更新源和新附件统一使用Helself。内部安装身份、原用户目录和已有协议用于升级兼容，不随外部品牌更名而随意修改；历史附件名与历史验证结果保持事实原状。

## 1.7.0 主身份登录与兼容验证

本版将 Linux.do 新登录入口移到首次设置和个人资料，普通用户通过统一登录服务绑定主身份，不再在密钥库里填写 Connect 应用配置。以上 1.6.0 章节保留当时的入口和验证事实，不作为当前主身份登录步骤。

开发预览运行时验证首次设置、个人资料、同步选择、改绑确认、退出、帖子失败重试及窄窗口布局：

```bash
node scripts/main-identity-ui-integration.mjs
```

正式包生成后，验证实际 Electron 程序中的主身份链路，同时保留旧身份与 TOTP 兼容回归：

```bash
node scripts/main-identity-desktop-integration.mjs release/v1.7.0/win-unpacked/Helself.exe
node scripts/identity-totp-desktop-integration.mjs release/v1.7.0/win-unpacked/Helself.exe
```

两个桌面脚本都以第一个参数指定实际可执行文件，通过 `--user-data-dir` 使用独立临时资料，检查运行的是打包程序，并关闭测试资料的本机用量扫描。省略程序参数会启动源码主进程，不能替代正式包验收。

`main-identity-desktop-integration.mjs` 使用真实 Electron、本机随机端口回调和系统安全存储；外部登录服务、论坛响应和系统浏览器调用使用合成样本。检查未创建密钥库时可预览身份但不跳过主密码设置，锁库状态可刷新主身份，昵称／头像同步与缺失头像可重启恢复，界面与普通资料不返回登录凭据，帖子全文保存不创建虚构账号关联，以及退出后清除凭据、帖子缓存但保留身份和文档。

`identity-totp-desktop-integration.mjs` 在本版用于历史身份兼容：通过保留的旧接口准备身份记录，检查已有账号的资料维护、本人帖子全文、文档账号提取、TOTP 与锁库，并确认密钥库没有新的「导入身份」入口。它不替代主身份登录验证，也不表示普通用户仍需自己申请 Connect 应用。

本次 `npm test` 已通过 913 项测试（820 项 Node 测试、93 项 TypeScript 测试），失败、取消和跳过均为 0。新增回归覆盖统一登录服务、桌面主身份与个人资料同步；测试数量只记录本次实际结果，后续修改应重新运行并更新对应发布记录。

截至 2026 年 10 月 9 日，公网 `https://auth.allinsong.top/healthz` 已返回 `configured: true`，`POST /v1/login/start` 已返回 HTTP 200，并核对官方授权地址、`https://auth.allinsong.top/oauth/linuxdo/callback` 回调和 S256 PKCE。随后已通过用户本人发起的真实授权与绑定，本机已连接状态、邮箱和等级字段已核对；没有公开其账号信息。未提供可用头像时继续保留本地头像，不能据此宣称任意头像或受限帖子均可读取。协议测试与真实 OAuth 结果必须分别记录，不发布完整授权链接、应用密钥或服务凭据。

1.7.0 安装包、更新元数据、下载页和扩展版本保持一致，附件使用 `Helself-1.7.0-setup.exe` 与 `Helself-1.7.0-browser-extension.zip`。插件本版只同步版本号。升级继续保留原数据目录及 1.6.0 密钥库身份资产，不把旧账号自动迁移为主身份；主身份使用独立系统加密文件，登录不能代替本地主密码。

## 1.7.1 安全与性能修补验证

本版新建和改密要求 10 至 256 位，新库写入 v2 与当前 scrypt 参数；旧 v1 库仍可用原来的 6 位主密码解锁，普通读写不改格式，改密后才升级。回归应检查非法 KDF 参数与内存、运算量上限，恢复不同密钥备份后的自动锁定，以及异步读取、派生或保存期间外部文件变化时拒绝覆盖。

除前述完整检查外，以下定向回归覆盖密钥库、模型 API Key 的系统加密存储边界、OAuth 配置导入与本机用量采集：

```bash
node --test electron/services/vault.test.mjs electron/services/agent-service.test.mjs
node --test electron/services/oauth-client-file.test.mjs electron/services/local-usage.test.mjs
```

桌面权限检查剪贴板正常使用而其他权限被拒，正式包加载时内容安全策略不得阻止现有功能。展开服务器详情后核对历史指标展示、加载过程与控制台；构建输出应将 recharts 从初始加载路径分离。

OAuth 客户端 JSON 检查非普通文件、超过 256 KB、读取期间增长、无效 JSON 和客户端字段类型错误，界面提示不得带出原文件片段。Windows 本机用量检查大文件标识的精确路径与句柄比较，并保留已有日志断点的哈希格式，避免升级后重复统计 Token。

版本一致性检查包括 package.json、锁文件根版本与 `packages[""].version`、浏览器插件清单和首条更新日志。Windows 安装包、扩展 ZIP、更新元数据及校验文件必须来自同次构建。官网正式版继续由已发布 Release 动态渲染；macOS 默认目标为 `mac-test-1.7.1.1` 独立 Pre-release，不影响 Windows 正式更新源。

测试、正式包和 macOS 构建结果应在各命令完成后分别记录；1.7.0 的测试数量和实机反馈不能作为本版通过的证据。

## 1.7.2 订阅来源与本机流量验证

本版新增订阅来源管理、节点摘要和 v2rayN 本机流量。先完成上述类型、lint、中英文、完整测试及构建检查，再核对本版定向回归：

```bash
node --test electron/services/subscription-parser.test.mjs electron/services/usage-subscription.test.mjs electron/services/v2rayn-usage.test.mjs
node --test scripts/usage-connect.test.mjs scripts/usage-setup.test.mjs scripts/usage-insights.test.mjs scripts/v2rayn-match.test.mjs
```

桌面界面构建完成后，使用源码主进程检查已有 3x-ui 配置流程和新的订阅管理交互：

```bash
node scripts/usage-usability-integration.mjs
node scripts/subscription-desktop-integration.mjs
```

正式包生成后，必须另跑同一条订阅集成链路：

```bash
node scripts/subscription-desktop-integration.mjs release/v1.7.2/win-unpacked/Helself.exe
```

`subscription-desktop-integration.mjs` 用第一个参数指定实际程序，使用独立临时资料并校验是否为打包实例。测试只启动本机合成订阅／指标服务，预先写入合成 v2rayN 目录，避免探测或读取日常客户端。`usage-subscription-ui-qa.mjs` 是由该脚本调用的交互检查模块，不作为独立启动命令。检查完成后查看 `screenshots/` 下本次生成的桌面与窄窗口截图；源码主进程通过不能替代正式包验证。

检查新增／编辑弹窗、空凭据保留、同一规范化 URL 并发去重、同名来源独立、换 URL 后基线隔离、移除与历史保留、失败重试及旧采样提示。节点覆盖 URI、Base64、Clash、sing-box，拒绝超过 2 MiB 的正文，最多展示 1000 个可识别节点，普通缓存和返回值不得含订阅 URL、节点认证参数或原始正文。展开缓存和搜索不应额外发起订阅下载。筛选检查类型、来源、模型联动、无效选择清除、同名与已移除来源标签，模型不得影响流量与额度。

v2rayN 回归检查只读打开数据库、手动目录选择与重启保留、无管理员／锁库状态读取、已保存 KB 和实时字节分开、跨日统计、节点唯一匹配、核心重置及切换时重新建立监测基线。只连接已有 Xray 回环指标接口，不修改客户端配置、不启用原本关闭的接口；统计关闭、读取失败、接口缺失及其他核心不支持时明确提示，不显示为零流量。机场总量、本机已保存统计与当前核心实时值不得相加，也不得描述成逐节点账单或所有设备总量。

版本检查包括 package.json、锁文件根版本与 `packages[""].version`、浏览器插件和首条更新日志，插件本版只同步版本号。桌面包需包含订阅解析所需的 `js-yaml` 运行依赖与 Windows v2rayN 探测脚本。macOS 目标为 `mac-test-1.7.2.1` 独立未签名双架构 Pre-release；其构建、附件验证和实机结果分别记录，不能用 Windows 验证结果替代。

本章节记录验证要求，不预填测试总数或通过结果。真实 v2rayN 客户端探测与合成桌面回归应分别记录范围；公开记录不包含用户节点、订阅地址、凭据、路径或用量数值。
