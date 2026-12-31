# Windows 签名接入

**v1.17.18 的 Windows x64 安装器和桌面程序均未签名。** 本版以 `unsigned` 模式发布，离线包、在线引导器和桌面主程序在 `WINDOWS-SIGNATURES.json` 中登记为 `NotSigned`。请从 [GitHub Release](https://github.com/addxiaoyi/HEL-SEIF/releases/tag/v1.17.18) 下载，并核对同版校验清单。受信签名可以验证发布者和文件完整性，SmartScreen 仍会单独判断应用信誉。[v1.17.18 发布与验收记录](releases/v1.17.18.md)

v1.17.17 也以 unsigned 模式发布，保留在[上一版本验收记录](releases/v1.17.17.md)。

## 申请渠道

### SignPath Foundation 免费开源签名

基金会会核实项目及其构建来源。公开条款未列地区限制，个人维护项目的角色安排须经审核。项目须持续维护并已发布，下载页须说明用途。所有组件须符合 OSI 批准的开源许可，条款限制商业双重许可、专有组件及设计用于发现可利用漏洞的功能。Helself 会通过 SSH 只读采集用户授权主机的监听端口和容器状态。申请时应说明具体行为，请基金会确认其适用性。[项目条件](https://signpath.org/terms.html)

1. 准备仓库、许可证、下载页、发布工作流和已发行版本的链接。给 GitHub 和 SignPath 账号启用多因素认证，在官网和下载页准备 **Code signing policy**，列明提交、审查、签名批准角色及隐私政策。获批后加入基金会要求的签名服务说明。[申请入口](https://signpath.org/apply)
2. 获批后配置签名政策和产物规则，将 GitHub.com 设为可信构建系统，并为 SignPath GitHub App 授权仓库。Windows 显示的发布者为 **SignPath Foundation**，私钥留在服务方 HSM，签名请求需人工批准。[基金会说明](https://signpath.org/) · [GitHub 集成](https://docs.signpath.io/trusted-build-systems/github)
3. 把 GitHub 托管构建生成的待签产物上传为工作流附件，用官方 Action 提交附件 ID。批准后取回签名产物，按下文顺序完成打包与发布。[签名请求 Action](https://github.com/SignPath/github-action-submit-signing-request)

### Certum Open Source Code Signing in the Cloud

该商品面向个人，须证明本人和公开开源项目的关系。Certum 明确限制商业分发，证书主题带有 **Open Source Developer**。公开材料未确认中国大陆申请人的证件、住址材料和远程身份验证可用性。购买前请 Certum 客服确认上述条件，并询问运行在 GitHub 托管 runner 上时支持哪些授权方式。[商品页](https://shop.certum.eu/open-source-code-signing-on-simplysign.html) · [身份材料](https://support.certum.eu/en/code-signing-required-documents/) · [客服入口](https://www.certum.eu/en/contact/)

1. 购买后进入 **My account → Data security products**，选择该证书并发起激活。按页面要求提供本人资料、住址和公开项目地址，在 Certum 官方渠道完成证件和身份核验。[激活手册](https://files.certum.eu/documents/manual_en/CS-Open_Source_Code_Signing_in_the_cloud_Certificate_activation.pdf)
2. 通过 SimplySign 云端虚拟卡生成密钥并申请证书。在受保护的 Windows 签名环境使用 SimplySign Desktop 接入虚拟卡。证书显示在当前用户存储区后，可按 Certum 指南使用 SignTool 和证书指纹。根据服务方支持的自动化方式，决定沿用现有存储区接口还是改用显式签名调用。[SignTool 手册](https://web.sni.certum.pl/documents/manual_en/CS-Code_Signing_in_the_Cloud_Signtool_jarsigner_signing.pdf)

### Microsoft Azure Artifact Signing

微软的 **Public Trust** 个人身份验证目前要求开发者位于美国或加拿大，适用地区的组织使用独立资格规则。以中国大陆个人身份维护 Helself，当前无法走公开信任申请。**Private Trust** 面向自行配置信任的环境，公开下载需使用 Public Trust。[微软资格说明](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)

若将来满足资格，在有 Microsoft Entra 租户的 Azure 订阅注册 `Microsoft.CodeSigning`，创建 Artifact Signing 账户。在 Azure 门户完成公开身份验证后创建 **Public Trust** 证书配置文件。个人 Azure 账单账户的姓名、地址须与政府签发的身份证件相符。GitHub Actions 可通过受保护发布环境上的 OIDC 联合身份和限定到证书配置文件的 **Artifact Signing Certificate Profile Signer** 角色调用官方 Action 或 SignTool 插件，使用 Azure 区域端点、账号名和证书配置文件签名。[接入文档](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations) · [GitHub Action 与 OIDC](https://github.com/Azure/artifact-signing-action)

## 接入现有发布流程

现有 [Windows 正式版工作流](../.github/workflows/release.yml) 的 `signing_mode` 默认为 `signed`。它要求 `Cert:\CurrentUser\My` 中存在有效、具备代码签名用途且可访问私钥的证书，仓库变量 `HELSELF_SIGN_CERT_SHA1` 指定 40 位证书指纹。Electron Builder 和 PowerShell 签名脚本使用这份证书。发布检查要求主程序与两种安装器的 Authenticode 签名有效、签名者匹配且带可信时间戳。证书不可用或签名失败会阻止发行。显式选用 `unsigned` 时，发布检查要求上述三个文件均为 `NotSigned`。

- **现有 PFX 接入。** 发行方提供并允许使用可导入的 PFX 时，将 PFX 的 Base64 内容和密码分别放入工作流读取的 Actions Secrets。工作流在托管 Windows runner 临时解码 PFX，将证书和私钥导入当前用户存储区，删除临时 PFX，并在任务结束时删除其导入的证书和私钥。留空 PFX Secret 时，构建机须已提供符合条件的证书。[密钥导入和清理步骤](../.github/workflows/release.yml)
- **硬件、虚拟卡或云端托管。** 私钥留在设备或签名服务内，CI 配置授权或提交签名请求。当签名客户端能让现有 Electron Builder 和 PowerShell 在任务上下文中使用指定证书时，可以沿用证书存储区接口。SignPath 和 Azure 等服务需要接入各自的签名调用，并按证书分发与轮换方式调整发行检查，持续验证预期发布者、可信证书链和时间戳。Azure 使用证书配置文件，现有单一固定证书指纹检查需要适配。[签名检查脚本](../scripts/verify-windows-release-signatures.ps1)

首次启用时，从同一个正式标签构建。先签名桌面主程序，再用它生成离线安装包和便携版。签完离线安装包后，基于最终文件生成 `latest.yml`、块映射与在线引导器的载荷描述，再签在线引导器并生成发布校验清单。首次签发或证书轮换后，沿用[发布验收流程](RELEASING.md)，确认全新安装、首次启动、上一公开正式版应用内更新、资料保留和卸载清理。复核线上公开显示的发布者、签名状态和校验清单。

确定渠道后，记录证书公开主题和构建环境。现有 PFX 流程读取仓库 Actions Secrets。接入硬件或云签名时，按供应商要求配置签名授权。身份材料在签名服务的官方平台提交。
