<p align="center">
  <img src="public/brand/helself.svg" width="88" height="88" alt="Helself 标志" />
</p>
<h1 align="center">Helself</h1>

<p align="center">把数字资产、账号、文档和日常运维放进一个可管理的个人工作空间。</p>

<p align="center">
  <a href="https://github.com/addxiaoyi/HEL-SEIF/releases/latest"><img alt="最新正式版" src="https://img.shields.io/github/v/release/addxiaoyi/HEL-SEIF?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&color=1d5b4a" /></a>
  <a href="https://github.com/addxiaoyi/HEL-SEIF/releases/latest"><img alt="累计下载" src="https://img.shields.io/github/downloads/addxiaoyi/HEL-SEIF/total?label=%E4%B8%8B%E8%BD%BD&color=7fe0bf" /></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/addxiaoyi/HEL-SEIF?color=c8f169" /></a>
</p>

<p align="center">
  <a href="https://addxiaoyi.github.io/HEL-SEIF/">产品主页</a> ·
  <a href="https://addxiaoyi.github.io/HEL-SEIF/#download">下载最新版</a> ·
  <a href="docs/USER-GUIDE.md">使用教程</a> ·
  <a href="docs/PRODUCT.md">产品介绍</a> ·
  <a href="docs/SECURITY.md">安全与备份</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

![Helself 资产总览](site/overview.png)

Helself 面向需要同时管理主机、域名、证书、邮箱、AI 订阅、网站账号、密钥和运维文档的人。它把资料及其关系集中在桌面工作区，也提供可自托管的网页版。

## 获取 Helself

Windows x64 用户可在[官方下载区](https://addxiaoyi.github.io/HEL-SEIF/#download)选择在线安装器、离线安装包或便携版。下载区不可用时，可从 [GitHub 最新正式版](https://github.com/addxiaoyi/HEL-SEIF/releases/latest) 获取完整附件。

安装软件不需要 Node.js。首次启动时创建本地主密码，再添加工作区资产。已有密钥库的用户可按原主密码继续使用。

支持应用内更新的安装版可在「设置 → 关于 → 软件更新」检查更新。从 Windows 1.17.3 迁移时，请按[历史版本迁移指南](docs/WINDOWS-HISTORICAL-UPGRADE.md)保留资料并卸载旧版，再安装到原目录。macOS 构建和未签名 CI 测试程序见 [macOS 构建说明](docs/MAC-BUILD.md)。Linux 包构建情况见 [v1.17.16 发布记录](docs/releases/v1.17.16.md)。

自 v1.17.17 起，个人资料保存在本机。曾使用旧版社区账号的用户，可查阅[个人资料与旧版数据](docs/MAIN-IDENTITY.md)了解升级和恢复旧备份时的处理方式。

## 能用 Helself 做什么

![资产详情](site/detail.png)

- 记录服务器、域名、证书、服务、邮箱、AI 订阅和网站账号，关联资产并查看关系图。
- 通过 SSH 使用终端、SFTP 和主机资源采集，跟踪端口、容器、服务状态及指标历史。
- 管理续费与提醒，按资产类型浏览卡片或表格，并导出日历事项。
- 编写或导入 Markdown 文档，搜索、阅读、关联资产并提取可审核的账号信息。
- 通过 IMAP 阅读邮件、用 SMTP 发送邮件，按文件夹收纳邮箱并加密保存本机草稿。
- 连接 AI 模型进行带来源的本地知识检索与问答。修改建议须经本人检查并确认后保存。
- 通过浏览器助手迁移密码、选择填写账号，以及保存网页文档快照。

更多界面截图在[界面一览](#界面一览)，功能细节见[产品介绍](docs/PRODUCT.md)。

## 快速开始

1. 从[官方下载区](https://addxiaoyi.github.io/HEL-SEIF/#download)选择 Windows x64 版本。在线安装器需要访问 GitHub 下载完整程序。目标设备安装时无法访问 GitHub，可提前下载离线安装包。无需安装时选择便携版。
2. 安装前请对照同一版本的 `SHA256SUMS.txt` 核对文件，并查看该版 `WINDOWS-SIGNATURES.json`（如有）或发布说明中的签名状态。如果 Windows 提示未知发布者，先确认来源和签名状态，再决定是否运行。
3. 首次运行后创建本地主密码。建议先添加一个资产并设置续费或检查日期。
4. 在「设置 → 模型与知识库」配置模型，或在 AI 订阅中连接服务商账号。两种连接凭据分别保存。

便携版解压后即可使用，资料写入程序旁的 `data` 文件夹。完整页面操作见[使用教程](docs/USER-GUIDE.md)。

## 桌面版与网页版

Helself 桌面版把工作资料保存在本机。网页版可部署在自己的服务器上，让多个地点的浏览器访问同一工作区。网页版包含登录保护，凭据在浏览器里解密后才随请求发送。桌面版还能和自己的网页版加密同步资产与文档，密钥库默认不同步。

部署网页版可使用 Docker Compose：

```bash
mkdir helself && cd helself
curl -fsSLO https://raw.githubusercontent.com/addxiaoyi/HEL-SEIF/main/docker-compose.yml
docker compose up -d
docker compose logs helself
```

日志会提示首次设置口令的入口。网页镜像支持 amd64 与 arm64。公网部署和升级说明见[网页版部署指南](docs/WEB.md)。桌面版与网页版配对及同步步骤见[同步协议说明](docs/SYNC.md)。

## 数据与安全

- 桌面工作区的资产元信息、聊天记录、文档及指标默认保存在本机，不会自动上传到 Helself 服务。
- 网站、邮箱和 SSH 凭据、AI 账号授权令牌、TOTP 密钥及邮件推送凭据保存在主密码保护的加密密钥库中。模型 API Key 由操作系统安全存储加密。
- 只有主动配对后，资产和文档才会同步至你自己的网页版。启用密钥库同步时只传密文。
- 用户问题、近期对话和检索命中文档片段会发送到本人配置的模型服务。不要把密码或私钥写入文档或提问。

数据文件位置、备份恢复和网络边界见[安全与备份](docs/SECURITY.md)。

## 界面一览

| 资产详情与关联                   | 续费日历                            |
| -------------------------------- | ----------------------------------- |
| ![资产详情](site/detail.png)     | ![续费日历](site/renewals.png)      |
| **用量记录**                     | **文档阅读**                        |
| ![用量记录](site/usage.png)      | ![文档阅读](site/documents.png)     |
| **表格视图**                     | **深色模式**                        |
| ![表格视图](site/table.png)      | ![深色模式](site/overview-dark.png) |
| **快速上手与订阅模板**           | **密钥库**                          |
| ![订阅模板](site/onboarding.png) | ![密钥库](site/vault.png)           |

截图使用独立演示数据。从安装和首次设置到各页面操作，见[在线使用指南](https://addxiaoyi.github.io/HEL-SEIF/guide.html)。

## 开发

开发环境需要 Node.js 22.13 或更新版本及 npm。桌面端开发使用 Vite 与 Electron。

```bash
npm ci
npm run desktop
```

只启动网页界面可运行 `npm run dev`。它不包含桌面端的 SSH、本地文件与密钥库能力。常用质量检查：

```bash
npm run typecheck
npm run lint
npm run i18n:check
npm test
npm run desktop:build
npm run build
npm run web:build
```

原生终端构建使用 `npm run terminal:build`，Windows Shell 辅助组件使用 `npm run windows-shell:build`。测试使用隔离资料和合成服务。构建、发布和验收方式见[发布流程](docs/RELEASING.md)。

## 项目结构

| 目录            | 内容                             |
| --------------- | -------------------------------- |
| electron/       | 桌面窗口、白名单 IPC 和本机服务  |
| src/components/ | 资产工作台、文档、问答与设置界面 |
| src/lib/        | 应用状态、类型、国际化和界面逻辑 |
| selfhost/       | 自托管网页版服务                 |
| site/           | 产品主页、使用指南和同步动画     |
| scripts/        | 构建、验证及开发工具             |
| docs/           | 教程、产品、安全和发布文档       |

## 社区与许可

欢迎通过 [GitHub Issues](https://github.com/addxiaoyi/HEL-SEIF/issues) 报告问题或提出建议。提交反馈时请附上版本、操作步骤和已去除敏感信息的错误内容。不要提交 API Key、Token、主密码或个人数据文件。

项目源码采用 [MIT License](LICENSE)。依赖及随仓库分发的第三方内容保留各自的许可证与版权声明。

## 已知边界

SSH 指标采集面向提供 /proc 的 Linux 主机。WHOIS 可能因注册局限制无法返回域名到期日。AI 账号授权和额度查询取决于服务商接口、账号资格、地区与网络。当前没有统一可查的订阅结束日期来源，Helself 不会按令牌有效期推算订阅到期时间。更多细节见[使用教程](docs/USER-GUIDE.md)和[安全说明](docs/SECURITY.md)。

## 更新日志与发布状态

[GitHub Releases](https://github.com/addxiaoyi/HEL-SEIF/releases) 提供发布说明与历史下载，[更新日志](CHANGELOG.md)汇总各版本的变化。

**v1.17.16 发布记录。** 本版于 2026-12-28 公开发布，Windows 安装包未签名。公开在线安装和应用内更新均通过托管 Windows 验收。完整验收范围见 [v1.17.16 发布说明](docs/releases/v1.17.16.md)与 [QA 记录](docs/QA-2026-11-19.md)。
