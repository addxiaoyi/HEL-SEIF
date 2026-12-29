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

<p align="center">Helself 基于 Songwo 开源的 <a href="https://github.com/Songwo/zhiyu">知屿（Zhiyu）</a> 二次开发。感谢原作者和上游贡献者。</p>

![Helself 资产总览](site/overview.png)

Helself 面向需要同时管理主机、域名、证书、邮箱、AI 订阅、网站账号、密钥和运维文档的人。它把资料及其关系集中在桌面工作区，也提供可自托管的网页版。

## 下载、安装与升级

在[官方下载区](https://addxiaoyi.github.io/HEL-SEIF/#download)选择适合你的 Windows x64 版本，也可以从 [GitHub 最新正式版](https://github.com/addxiaoyi/HEL-SEIF/releases/latest)直接下载。

| 下载选项 | 适用场景 |
| --- | --- |
| 在线安装器 | 安装时可以访问 GitHub，由安装器下载完整程序 |
| 离线安装包 | 提前下载完整程序，到目标电脑直接安装 |
| 便携版 | 解压即用，资料保存在程序旁的 `data` 文件夹 |

安装前请用同版本的 `SHA256SUMS.txt` 核对下载文件，并查看 `WINDOWS-SIGNATURES.json`（如有）或发布说明中的签名状态。如果 Windows 提示未知发布者，请先确认下载来源和签名状态，再决定是否运行。

**首次使用。** Windows 安装版自带运行环境。打开后创建本地主密码，添加一项资产并设置续费或检查日期。[使用教程](docs/USER-GUIDE.md)

**从旧版升级。** 支持应用内更新的安装版可在「设置 → 关于 → 软件更新」检查更新。已有密钥库可用原主密码解锁。[Windows 1.17.3 迁移指南](docs/WINDOWS-HISTORICAL-UPGRADE.md) · [个人资料与旧版数据](docs/MAIN-IDENTITY.md)

**其他平台与扩展。** macOS 提供限期构建归档，Linux 打包记录见 v1.17.16 发布说明，Chrome / Edge 扩展需要与桌面版配对。[macOS 构建说明](docs/MAC-BUILD.md) · [Linux 打包记录](docs/releases/v1.17.16.md) · [浏览器扩展](docs/BROWSER-EXTENSION.md)

## 能用 Helself 做什么

![资产详情](site/detail.png)

- 记录服务器、域名、证书、服务、邮箱、AI 订阅和网站账号。用表格批量整理标签与关联，或在关系图中搜索、查看相连资料；资产详情还能直接绑定已有文档。
- 通过 SSH 使用终端、SFTP 和主机资源采集，跟踪端口、容器、服务状态及指标历史。
- 从资产总览查看待办、近期续费和运维告警。为 VPS 设置独立到期提醒，在费用页查看月度续费预测、年度预算和手动标记的支出，并可撤销误记的续费。[使用教程](docs/USER-GUIDE.md#资产总览与运维)
- 编写或导入 Markdown 文档，搜索、阅读、关联资产并提取可审核的账号信息。
- 通过 IMAP 阅读邮件、用 SMTP 发送邮件，按文件夹收纳邮箱并加密保存本机草稿。
- 连接 AI 模型，使用本地知识库查找资料并查看回答来源。修改建议须经本人确认后保存。[连接模型](docs/USER-GUIDE.md#连接模型) · [查看 AI 订阅额度](docs/USER-GUIDE.md#查看-ai-订阅额度)
- 通过浏览器助手迁移密码、选择填写账号，以及保存网页文档快照。

更多界面截图在[界面一览](#界面一览)，功能细节见[产品介绍](docs/PRODUCT.md)。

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

**v1.17.17 已发布。** 此版更新应用图标和 Windows 在线安装器，将旧社区账号的可迁移资料保存在本机。Windows 安装器未签名，公开在线安装及从 v1.17.16 应用内升级均已通过验收。[v1.17.17 发布与验收记录](docs/releases/v1.17.17.md)
