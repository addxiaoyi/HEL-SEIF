# Helself 品牌规范

Helself 是连接文档、账号与数字资产的个人工作空间。应用、安装包、官网和浏览器扩展的标志共用同一矢量源。

![Helself 标志与配色](../public/brand/helself-preview.png)

## 标志

标志由深浅两片错位的拼块组成。中间的阶梯形留白把两片分开，小尺寸下也能辨认轮廓。等比缩放，保留拼块的倾斜、留白和实色填充。具体几何以源码为准。

| 版本   | 配色                                                         | 使用场景                                                 |
| ------ | ------------------------------------------------------------ | -------------------------------------------------------- |
| 图标版 | 暖陶红圆角底板 `#853F32`，主拼块 `#FFF1DC`，副拼块 `#F6B377` | 应用图标、任务栏、安装器、网站标签页、分享卡、浏览器扩展 |
| 透明版 | 主拼块继承 `currentColor`，副拼块为 `#BE6747`                | 和字标并排的应用侧栏、标题或其他有明确背景的界面         |

单独导出的[透明标志](../public/brand/helself-mark.svg)以 Pine 填充主拼块，适用于浅色背景。字标写作 **Helself**，使用 Inter 600–700。中文副标题可用「个人知识与资产空间」，中文字体沿用界面字体回退。

## 界面色板

| 色值            | 用途                               |
| --------------- | ---------------------------------- |
| Ink `#111315`   | 深色背景、浅色主题正文             |
| Paper `#F6F3EA` | 浅色背景、深色主题正文             |
| Pine `#1D5B4A`  | 浅色主题链接、主要按钮             |
| Mint `#7FE0BF`  | 深色主题链接、焦点和高亮           |
| Lime `#C8F169`  | 深色底上的短强调、选中态与图表高亮 |
| Clay `#F2764F`  | 标签、提醒或图表中的少量暖色点缀   |

正文和链接对比度至少 4.5:1，大字号文字、功能图标和焦点框至少 3:1。

## 资产生成

标志源见 [brand-mark.mjs](../src/lib/brand-mark.mjs)，界面版见 [logo.tsx](../src/components/logo.tsx)。修改矢量源后，用 [make-icon.mjs](../scripts/make-icon.mjs) 统一生成资产。交互预览的独立 HTML 另行导出。

首次使用时安装 Playwright Chromium，然后运行后两条命令。

```bash
npx playwright install chromium
node scripts/make-icon.mjs
node scripts/installer-preview-server.mjs --export
```

| 生成物                                                                                                   | 用途                                                 |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `build/icon.png`、`build/icon.ico`                                                                       | 桌面程序、任务栏、快捷方式、安装器、卸载器与原生终端 |
| `build/installerHeader.*`、`build/installerSidebar.*`                                                    | 离线安装向导的页眉和侧栏                             |
| `public/favicon.svg`、`site/favicon.svg`、`selfhost/public/favicon.svg`                                  | 网页应用、官网及自托管登录页的标签页图标             |
| `site/icon.png`、`public/brand/helself.svg`、`public/brand/helself-mark.svg`、`public/brand/helself.png` | 项目文档与产品页面                                   |
| `public/brand/icon-*.png`、`public/manifest.webmanifest`                                                 | 浏览器扩展、PWA 图标与主屏幕清单                     |
| `public/brand/helself-preview.png`、`public/og.jpg`                                                      | 品牌板与链接分享卡                                   |

## 兼容性标识

以下标识用于找到现有安装、数据或服务，继续按原值使用。

| 标识                                                        | 用途                             |
| ----------------------------------------------------------- | -------------------------------- |
| `Nanpad` 数据目录与会话目录                                 | 升级时定位现有资料               |
| `nanpad://` 协议                                            | 已安装客户端的协议回调和扩展配对 |
| 旧备份的扩展名与格式标记                                    | 读取旧版备份                     |
| [探针协议](../services/probe/proto/probe.proto)的 gRPC 包名 | 对接已部署的探针                 |
| [MIT 许可文件](../LICENSE)的版权与许可声明                  | 随发行包保留                     |
| 仓库地址 `addxiaoyi/HEL-SEIF`                               | 发行、更新检查、官网与下载       |
| Docker 镜像 `ghcr.io/addxiaoyi/helself-web`                 | 已部署网页版的升级源             |
| Windows AppUserModelId `dev.helself.app`                    | 快捷方式身份与任务栏分组         |

发行文件名与程序名沿用 `Helself-版本号-setup.exe`、`Helself-版本号-portable-x64.zip`、`Helself-版本号-browser-extension.zip`、`Helself.exe`，扩展目录为 `helself-browser-extension`。
