# TripBook · 旅行手记

一款本地优先的旅行规划应用，支持 Android 原生版和 iPhone 主屏幕网页版。Android 版支持多趟旅行、每日行程编排、费用记录、AA 分摊、返程时间保护和文件夹备份。内置汕头与南澳岛两套旅行方案。Android 配置自己的 DeepSeek 和高德 Web 服务密钥后，可以让助手查询天气、对比路线并提出日程调整。修改前需确认。

**[下载 Android v3.5.0](https://github.com/developer-aYou1002/TripBook/releases/download/v3.5.0/TripBook-v3.5.0.apk)** · [账号与云端](docs/V3.5账号与恢复码.md) · [扫一扫](docs/V3.3扫一扫.md) · [Linux 服务器安装包](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.5.0) · [智能规划](docs/V2.5智能规划.md) · [换机与备份](docs/V2.4使用指南.md) · [构建说明](docs/构建与维护.md)

<p>
<img src="docs/screenshots/v2.4.0/出行工具.png" width="30%" alt="旅行总览">
<img src="docs/screenshots/v2.5.0/智能规划.png" width="30%" alt="智能规划">
<img src="docs/screenshots/v2.5.0/保护设置.png" width="30%" alt="返程保护">
</p>

## 3.5 · 用户名登录与恢复码

安卓打开「我的 → 账号与云端」，iPhone 打开「资料与备份 → 账号与云端」。用用户名和密码注册，无需邮箱。登录后选择需要同步的旅行，也可以继续免登录扫码加入。

**注册后把用户名和恢复码存到安全的地方。** 修改密码、重新生成恢复码或找回密码后，请用新码替换旧码。忘记密码且丢失恢复码时无法自行找回。

覆盖升级会保留本机旅行、账本和原共享。换机前在旧设备绑定已有共享，并为其他本机旅行开启同步或备份。管理员的自动和手动云备份合计保留最近 30 份。原照片、聊天和密钥不随云旅行上传。

[账号、换机与备份步骤](docs/V3.5账号与恢复码.md) · [Neon 部署](neon/README.md)

## 3.3 · 在旅行总览邀请同行人

- **发起人**打开一趟旅行，在「总览」点「发起共享」。已有共享时，直接点「邀请同行人」给对方扫码。普通旅行和南澳双方案都支持。
- **同行人**在旅行库顶部点「扫一扫」，对准二维码或选择邀请截图。确认后加入，已有旅行保留。也可以粘贴完整链接。
- **管理共享**可从旅行总览进入。「我的 → 同行同步」仍可集中管理所有共享和创建密钥。

[扫码、相册和权限说明](docs/V3.3扫一扫.md)

## 3.2 · 一次配置，扫码同行

Android 已预设 HTTPS 服务。发起人第一次成功共享后可在本机加密记住创建密钥，之后直接选旅行。点「邀请同行人」即可生成一次性二维码和链接。同行人用手机相机扫码或打开链接，确认后加入，无需填写密钥。私下发送，每人一份，15 分钟内有效。

[首次设置、接受邀请与更换密钥](docs/V3.2同行邀请.md) · [部署自己的网页与接口](pwa/README.md)

## 3.1 · Android 和 iPhone 同行

使用 [Neon 版部署](pwa/README.md) 后，Android 的「我的 → 同行同步」和 iPhone 的 Safari 共用同一个 HTTPS 根地址。发起人只共享选中的旅行。同行人先把网页添加到主屏幕，重新打开后凭一次性邀请码加入。无需给同行人分发数据库凭据，也无需安装微信小程序。

- [双端使用与备份](docs/V3.1跨端同行.md) · [Neon PostgreSQL 接口](neon/README.md)
- iPhone 支持本地旅行库、南澳两套方案、行程编排、清单、账本、AA、离线访问和文件导入导出。DeepSeek、高德联查、私聊与文件夹自动备份继续在 Android 上使用。
- 两台手机在前台约每 10 秒核对一次，也可手动同步。共享和备份互相独立。换机前先备份，保留原设备至同步核对完成。

## 3.0 · 与同行人共享旅行

默认使用本机数据库，无需服务器。通过「我的 → 同行同步」连接自己部署的 HTTPS 服务，可共享指定旅行的行程、清单和账本。发起人凭创建密钥建立共享，同行人凭一次性邀请码加入。支持前台自动同步、手动同步、离线编辑、冲突确认、保留副本和撤销设备。照片、聊天、API 密钥、其他旅行及备份文件不参与同步。3.2 起，新建共享默认使用预设服务，原有绑定不变。

- [从零部署 Linux 服务](deploy/README.md) · [Go + SQLite 接口与测试](server/README.md)
- [手机使用与换机注意事项](docs/V3.0同行同步.md)

## 安装与数据

- 支持 Android 8.0（API 26）及以上，包名为 `cn.niko.tripbook`。升级前先做整库备份，打开新 APK 选择更新，无需卸载。
- v2.4 起，整库备份包含聊天记录。恢复会替换本机对应数据。备份未加密，请妥善保管，不要提交至仓库。单次攻略导出不含聊天。
- 本地规划和记账可离线使用。智能联查会将查询条件发往高德，并将结果交给 DeepSeek。两项服务可能收费。接口密钥保存在本机，换机需重新配置。
- 交通耗时是估算值。出发前请核对票面、天气和道路状况。

## 开发

构建依赖 Node.js 20+、JDK 17、Android SDK 36 和 Build Tools 36。按[构建与维护](docs/构建与维护.md)配置环境变量后执行 `bash build-release.sh --sdk`，输出为 `build/Tripbook.apk`。仓库不含原发布签名私钥，自行签名的 APK 无法直接覆盖原签名版本。

| 目录 | 内容 |
| --- | --- |
| [pwa](pwa) | iPhone 主屏幕应用、IndexedDB、缓存、同源部署和本地预览 |
| [neon](neon) | Neon Functions、PostgreSQL 迁移与接口测试 |
| [server](server) | 私人同步服务与权限测试 |
| [deploy](deploy) | Linux 打包、安装、HTTPS 及备份恢复 |
| [android](android) | 原生界面、SQLite、文件夹备份、DeepSeek 和高德客户端 |
| [src](src) | 行程引擎、费用和校验规则、离线 HTML 与原生界面桥接 |
| [art](art) | 应用内图片资源 |
| [docs](docs) | 使用指南、接口格式、截图、示例与历史原型 |
| [tests](tests) | 排程、导入导出、原生桥接及接口测试 |
| [releases](releases) | 各版签名 APK 与 SHA-256 校验清单 |

## 测试

仅验证排程引擎可执行 `node tests/engine.cjs`。浏览器回归测试另需 Python 3、Playwright 以及 Chromium 和 WebKit。脚本会临时使用本机 5219 端口，先生成测试用的离线导出文件，再验证恢复流程。

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium webkit
bash tests/run.sh
```

原生通信测试使用模拟响应，无需真实 API 密钥。根据 [run.py](tests/native/run.py) 的说明准备 Android JSON 测试依赖，设置 `JAVA_HOME` 和 `ANDROID_JSON_JAR`，运行 `python3 tests/native/run.py`。

验证联网版本时，在 JDK 17 与上述 JSON 测试依赖就绪后运行 `bash tests/native/sync.sh`。用 `(cd server && go test -race ./...)` 检查权限与并发。运行 `python3 tests/live/run.py` 在本机启动临时服务，通过 HTTPS 验证普通旅行、南澳两套方案的邀请、同步、冲突与退出，不需要真实账号。

## 版本历史

下列标签按已发布源码快照重建。提交时间为整理入库时间。历史指南以其对应版本为准。

| 标签 | 主要内容 |
| --- | --- |
| [v3.5.0](https://github.com/developer-aYou1002/TripBook/tree/v3.5.0) | 用户名密码登录、修改密码、一次性恢复码找回、保留原有旅行与权限 |
| [v3.4.0](https://github.com/developer-aYou1002/TripBook/tree/v3.4.0) | 邮箱验证码、多设备同步、绑定与换机、历史备份、成员权限 |
| [v3.3.0](https://github.com/developer-aYou1002/TripBook/tree/v3.3.0) | 旅行总览直接共享与邀请，旅行库扫一扫、相册识别及确认加入 |
| [v3.2.0](https://github.com/developer-aYou1002/TripBook/tree/v3.2.0) | 预设服务、加密记住创建密钥、二维码、邀请链接与 App Links |
| [v3.1.0](https://github.com/developer-aYou1002/TripBook/tree/v3.1.0) | iPhone PWA、Neon Functions + PostgreSQL、跨端邀请与离线账本 |
| [v3.0.0](https://github.com/developer-aYou1002/TripBook/tree/v3.0.0) | 私人服务器、同行邀请、离线合并、冲突处理与设备管理 |
| [v2.5.0](https://github.com/developer-aYou1002/TripBook/tree/v2.5.0) | 智能联查、路线优化、动态重排与返程保护 |
| [v2.4.0](https://github.com/developer-aYou1002/TripBook/tree/v2.4.0) | 天气、地图与聊天记录整库备份 |
| [v2.3.0](https://github.com/developer-aYou1002/TripBook/tree/v2.3.0) | 流式对话、会话管理与智能记账 |
| [v2.2.0](https://github.com/developer-aYou1002/TripBook/tree/v2.2.0) | 原生高级编排和编辑表单 |
| [v2.1.0](https://github.com/developer-aYou1002/TripBook/tree/v2.1.0) | 原生导航与旅行工作区 |
| [v2.0.0](https://github.com/developer-aYou1002/TripBook/tree/v2.0.0) | DeepSeek 规划与方案对比 |
| [v1.0.0](https://github.com/developer-aYou1002/TripBook/tree/v1.0.0) | 旅行库、南澳双方案和本地记账 |
