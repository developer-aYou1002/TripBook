# TripBook · 旅行手记

一款本地优先的旅行规划应用，支持 Android 原生版和 iPhone 主屏幕网页版。Android 版支持多趟旅行、每日行程编排、费用记录、AA 分摊、返程时间保护和文件夹备份。内置汕头与南澳岛两套旅行方案。安卓和 iPhone 支持个人与管理员提供的 DeepSeek 和高德 Web 服务，两种授权可分别配置。联网搜索可单独查询天气和公告。修改前需确认。

**[下载 Android v3.15.0](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-v3.15.0.apk)** · [原 Neon 网页版](https://br-spring-resonance-br6asvmx-tripbook.compute.c-6.ap-southeast-1.aws.neon.tech/) · [Windows 与 iPhone 迁移](deploy/windows-server/GUIDE.md) · [升级与账号说明](docs/V3.6账号与个人中心.md) · [扫一扫](docs/V3.3扫一扫.md) · [Linux 服务器安装包](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.6.1) · [智能规划](docs/V2.5智能规划.md) · [换机与备份](docs/V2.4使用指南.md) · [构建说明](docs/构建与维护.md)

## 3.15.0 · 私发注册链接

[注册图解](docs/V3.15.0注册邀请.md) · [下载离线指南](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-3.15.0-Guide.html) · [发布与校验](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.15.0)

管理员在「我的 → 注册邀请码」生成后点「复制注册链接」，只私发给受邀人。安卓在登录页粘贴链接，或从浏览器点「打开安卓 App」，核对地址后点「确认并检测」。iPhone 直接用 Safari 打开。自动填好注册码后自行设置用户名和密码。受邀人共用管理员的服务器，不需要另搭一台。

<p>
<img src="docs/screenshots/v3.15.0/android-login.png" width="29%" alt="登录页粘贴注册链接">
<img src="docs/screenshots/v3.15.0/android-consent.png" width="29%" alt="确认服务和端口">
<img src="docs/screenshots/v3.15.0/iphone-register.png" width="24%" alt="iPhone 的注册码已经自动填好">
</p>

**注册检查也返回 403？** 检测不使用邀请码。先看「账号服务器」是否仍为旧的默认服务。私人服务器地址没有内置在公开 APK 中，注册码本身不带地址。已加入私人服务的账号继续用原入口。

## Windows · 一键备份并更新

[下载 Windows 更新包](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-v3.15.0-Windows-x64.zip) · [四张操作图解](docs/Windows一键更新.md) · [备份、安装与回退](deploy/windows-server/GUIDE.md)

**从 3.14.0 升级**时，先同步手机上的记录，暂停隧道，让原服务继续运行。用原 Windows 账号将新包解压到新目录，双击新版「一键更新.cmd」。确认管理页版本与数据后，恢复隧道。

**已安装 3.14.1 的用户**可在管理页检查更新。程序在启动时及每 24 小时检查一次。管理页点「一键备份并更新」，程序下载、校验并短暂停止同步，备份后重启。新版无法启动或数据核对失败时，自动尝试启动原版。下图为模拟更新提示。

![Windows 管理页一键更新入口](docs/screenshots/v3.14.1/panel-available.png)

## 3.14.0 · 同行人一起锁定出行方案

[八张界面示例与升级步骤](docs/V3.14.0界面更新.md) · [离线图文指南](https://github.com/developer-aYou1002/TripBook/releases/download/v3.14.0/TripBook-3.14.0-Guide.html) · [Windows 更新包，内含 iPhone PWA](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-v3.15.0-Windows-x64.zip)

**两个人一起用方案 B。** 进入共享旅行，在「总账 → 锁定方案」选 B 并确认。上版已经锁了 B，点「同步当前锁定」确认一次。双方在前台完成同步后，都能看到「同行锁定 · 方案 B」。后加入和只读成员也会跟随。未锁定时各自浏览。

<p>
<img src="docs/screenshots/v3.14.0/android-lock.png" width="29%" alt="安卓确认同行锁定 B">
<img src="docs/screenshots/v3.14.0/iphone-follow.png" width="26%" alt="iPhone 收到 B，账本显示 296 元">
<img src="docs/screenshots/v3.14.0/android-receive.png" width="29%" alt="改锁 A 后提示 B 另有一笔 296 元">
</p>

管理员和可编辑成员可以更换或解除锁定。消费始终留在原方案，总账只计入每趟旅行锁定或当前的方案。离线时可继续记账。两人离线选择不同方案，重连后到「处理冲突 → 出行方案」选定一套，再核对未计入金额。

### [API 统一管理](docs/V3.12.0界面更新.md)

原 Windows 账号下的 DeepSeek 授权、旅行与账本保留。管理员在本机管理页配置两种密钥和全站限额，登录任一手机的「我的 → API 授权管理」，按账号指定来源和个人每日上限。可只共享其中一项，也可两项都用个人密钥。高德多人使用请先确认[相应授权](https://lbs.amap.com/pages/terms/)。管理员 Key 不下发手机。

按北京时间统计当前 Windows 服务转发的共享请求。可查看每日及本月次数、模型回传的 Token、高德天气、地点搜索和基础服务用量。默认 80% 预警，到达有效上限暂停该类共享调用。个人密钥直连不计入共享统计。

**高德联查默认开启，保留用户明确关闭的选择。** 可用时蓝色勾选，未配置会提示。网页搜索和高德联查可以独立使用。单独打开联网搜索即可查公开天气和交通公告，网页检索可能增加模型请求和费用。详见[联网工具](https://api-docs.deepseek.com/zh-cn/guides/web_tools/)及[计费说明](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。

从「AI 规划」按日期、人数、预算和偏好生成 1 至 3 套攻略。点「AI 助手」连续对话，在旅行内可以调整日程、保护返程、登记支出。先核对再应用。聊天只保存在当前账号的本机，iPhone 整库导出时可选是否包含聊天。

**iPhone 请更新自己的 Windows 服务，沿用原图标和站点。** 原 Neon 入口不包含新版 PWA 和 Windows 专用的授权接口。

### 离线记账与逐项同步

[两台手机如何升级和核账](docs/V3.7精细化同步.md) · [Windows x64 正式包，含 iPhone 网页版](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-v3.15.0-Windows-x64.zip) · [发布与校验](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.15.0)

两人把出发时间改成不同值时，各自新增的账目能先合并。冲突逐项确认，重复消费仅提醒。账本展示待上传笔数、最近 120 条修改和可恢复的已删账目。自动归档的新版冲突副本不计入总账。

**双端升级顺序**　两端各自备份，先更新 Windows，再安装安卓更新和刷新原 iPhone 主屏幕应用。从 3.6.2 升级时，等双方都更新再编辑。所有成员先升级至 3.14.0 再用同行锁定。已同步过锁定的旅行会拒绝旧版覆盖，即使后来已解锁。

## 技术架构与离线使用

**关掉服务器仍可使用手机上的旅行。** 已登录且会话有效时，行程、清单和记账先保存在本机。iPhone 出发前请从主屏幕打开，确认显示「可离线使用」。服务恢复后，已开启自动同步的旅行会在前台继续同步。首次登录、登录过期或已退出时，需要联网登录。

[技术栈与三张架构图](docs/技术架构.md) · [关服和恢复操作](docs/V3.6账号与个人中心.md#电脑关机后还能用吗) · [双端关服回归测试](docs/技术架构.md#本机复现关服测试)

<details>
<summary>展开 Windows 部署图</summary>

![TripBook 部署图，3000 提供网页和接口，3001 仅供电脑本机管理](docs/architecture/deployment.svg)

</details>

## Windows 私人服务器与首次配置

[Windows x64 正式包](https://github.com/developer-aYou1002/TripBook/releases/download/v3.15.0/TripBook-v3.15.0-Windows-x64.zip) · [迁移与回退指南](deploy/windows-server/GUIDE.md) · [发布文件与校验](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.15.0) · [Windows 验收](https://github.com/developer-aYou1002/TripBook/actions/runs/52952361629)

Windows 在本机运行 PostgreSQL、API 和 iPhone 网页版。公开安装包不含私人地址、数据库内容、备份解锁码或管理员注册码。首次启动需要另行准备加密的 TripBook 迁移包和解锁码。自有数据仅从本机管理页导入，只将 3000 端口映射为 HTTPS。切换期间暂停在旧站写入。原服务保留切换前的内容，两端不会自动互相复制。

安卓覆盖安装后从登录页右上角齿轮或「我的 → 账号服务器」扫码、检测并确认切换。陌生服务器无法通过普通旅行邀请修改登录地址。新站需要重新登录。iPhone 使用管理页提供的手机链接，在 Safari 添加到主屏幕。从原站先导出本机资料，再到新站「我的 → 备份与恢复 → 从旧地址迁移」按需选择。请保留旧站图标和原文件备份至核对完成。

### 迁移前的网络检测（可选）

[下载 Windows x64 检测包（39 MiB）](https://github.com/developer-aYou1002/TripBook/releases/download/v3.6.2-pre.1/TripBook-v3.6.2-pre.1-Windows-x64.zip) · [配置教程与故障排查](deploy/windows-probe/GUIDE.md) · [SHA-256](https://github.com/developer-aYou1002/TripBook/releases/download/v3.6.2-pre.1/TripBook-v3.6.2-pre.1-Windows-x64.zip.sha256) · [Windows 自动测试](https://github.com/developer-aYou1002/TripBook/actions/runs/52544347403)

在 Windows 10 或 11 上完整解压，双击 `一键启动.cmd`，等电脑控制页显示「本机检测通过」。按教程配置一条樱花 TCP 隧道和 HTTPS 子域名，再从控制页生成手机测试码。安卓系统浏览器和 iPhone Safari 关闭 VPN 后，各测一次 Wi-Fi 和一次移动数据。四组通过后先复制汇总，再关闭测试隧道并双击 `停止检测.cmd`。

预发布检测包仅检测网络与接口，使用内存数据库和模拟行程。无需填写 TripBook 登录信息，未接入正式 Neon 数据库。请保留现有 Android 和 iPhone 网页版的服务器设置。

## 3.6.1 · 注册连接检查

管理员注册码和普通注册邀请码都填在「注册邀请码」栏，**用户名可自选**。在「注册账号」中选择「检查注册连接」（安卓需先点右上角问号）可以通过同一接口测试访问，无需提交表单，也不会消耗邀请码。若显示注册请求被拒绝（403），请在 Wi-Fi 和移动数据之间切换后重试。仅凭通用 403 无法判断邀请码状态。

## 3.6 · 账号与个人中心

同一服务内升级时，安卓直接覆盖安装，iPhone 从原主屏幕图标联网打开，关闭全部旧窗口后重新进入。**首次使用需要联网登录。** 已注册账号直接登录，新用户向管理员索取 20 位注册邀请码。请保留用户名和最新恢复码。

- **升级** 先确认当前账号，再关联旧版本机资料。可稍后处理。旧旅行不会自动上传。各账号使用独立旅行库，退出或切换保留原记录。
- **离线** 在登录有效期内可离线查看、编排和记账。新建普通旅行默认开启云同步，也可选择仅本机。恢复联网后在前台同步，出现待核对提醒时先查云端旅行。
- **我的** 修改昵称、选择头像、查看用户 ID，管理登录设备、密码、云端备份与同行权限。注册管理员还可以生成及撤销注册邀请码。
- **同行** 先登录，再打开旅行链接或扫码确认。注册资格和旅行邀请分开。默认服务无需填写服务器密钥。

[完整使用指南](docs/V3.6账号与个人中心.md) · [Neon 部署](neon/README.md) · [网页版部署](pwa/README.md)

## 邀请同行人

在旅行总览打开共享管理，为同行人选择编辑或只读权限，私下发出一次性链接或二维码。每份邀请有效 15 分钟。已绑定的同行人可在另一台设备登录原账号，恢复已加入的旅行。旧设备共享请在「我的 → 账号与云端」绑定。

安卓与网页版共用同一 HTTPS 服务。两端支持本地旅行库、南澳双方案、行程编排、清单、账本、AA、离线访问和导入导出。两端均提供 DeepSeek 对话、攻略生成和高德联查。安卓可定期备份到文件夹，iPhone 可选导出本机聊天。旅行共享不包含照片、聊天、API 密钥或本机备份文件。

独立 [Linux 服务](deploy/README.md)提供原有 [Go + SQLite 协议](server/README.md)，供自建共享兼容使用。账号登录、个人中心和注册邀请码可使用 Windows 正式服务或原 Neon 服务。

## 安装与数据

- 支持 Android 8.0（API 26）及以上，包名为 `cn.niko.tripbook`。升级前先做整库备份，打开新 APK 选择更新，无需卸载。
- 安卓 v2.4 起，整库备份包含聊天记录。恢复会替换本机对应数据。iPhone 3.9.0 起支持导入含聊天的 PWA 备份，恢复为副本。备份未加密，请妥善保管，不要提交至仓库。单次攻略导出不含聊天。
- 本地规划和记账可离线使用。仅打开联网搜索时，公开查询条件由 DeepSeek 处理。启用高德联查后，相关工具才可将查询条件发往高德，并将结果交给 DeepSeek。两项服务可能收费。个人密钥保存在手机，管理员密钥只在 Windows 私人服务上设置。
- 交通耗时是估算值。出发前请核对票面、天气和道路状况。

## 开发

构建依赖 Node.js 20+、JDK 17、Android SDK 36 和 Build Tools 36。按[构建与维护](docs/构建与维护.md)配置环境变量后执行 `bash build-release.sh --sdk`，输出为 `build/Tripbook.apk`。仓库不含原发布签名私钥，自行签名的 APK 无法直接覆盖原签名版本。

| 目录 | 内容 |
| --- | --- |
| [pwa](pwa) | iPhone 主屏幕应用、IndexedDB、缓存、同源部署和本地预览 |
| [neon](neon) | Windows 与 Neon 共用的账号和共享 API、PostgreSQL 表定义与接口测试 |
| [server](server) | 旧版 Go + SQLite 同行服务与权限测试 |
| [deploy](deploy) | Windows 与 Linux 部署工具、网络检测 |
| [deploy/windows-server](deploy/windows-server) | Windows 持久数据库、同源网页与迁移备份 |
| [deploy/workers-check](deploy/workers-check) | 独立手机直连测试工具 |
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
| [v3.15.0](https://github.com/developer-aYou1002/TripBook/tree/v3.15.0) | 管理员分享注册链接，安卓确认服务器并预填邀请码，iPhone 同源注册，保留手动输入和扫码 |
| [v3.14.1](https://github.com/developer-aYou1002/TripBook/tree/v3.14.1) | Windows 启动及定时检查、管理页一键备份更新、启动核对、失败回退。客户端沿用 3.14.0 |
| [v3.14.0](https://github.com/developer-aYou1002/TripBook/tree/v3.14.0) | 同行同步锁定、换锁与解锁，旧锁可手动共享，离线分歧逐项确认 |
| [v3.13.0](https://github.com/developer-aYou1002/TripBook/tree/v3.13.0) | 本机锁定、解锁和更换出行方案，总账提示其他方案支出，换锁前预览 |
| [v3.12.0](https://github.com/developer-aYou1002/TripBook/tree/v3.12.0) | 两种 API 按账号独立授权，共享用量、限额与预警，高德联查默认开启 |
| [v3.11.1](https://github.com/developer-aYou1002/TripBook/tree/v3.11.1) | 联网搜索独立查询天气和公告，修正对话与攻略的资料判断，iPhone 可单独停用高德联查 |
| [v3.11.0](https://github.com/developer-aYou1002/TripBook/tree/v3.11.0) | 对话框、生成攻略与调整行程的深度思考和联网搜索双开关，支持个人及共享授权 |
| [v3.10.0](https://github.com/developer-aYou1002/TripBook/tree/v3.10.0) | 安卓与 iPhone 可选 DeepSeek 联网搜索、聊天和攻略网页来源、共享授权检索 |
| [v3.9.0](https://github.com/developer-aYou1002/TripBook/tree/v3.9.0) | iPhone 连续 AI 对话、智能记账、生成与比较攻略、个人或共享密钥、可选聊天备份 |
| [v3.8.0](https://github.com/developer-aYou1002/TripBook/tree/v3.8.0) | Windows 保存共享密钥，安卓和 iPhone 按账号授权，安卓在发送前确认来源并核对权限 |
| [v3.7.4](https://github.com/developer-aYou1002/TripBook/tree/v3.7.4) | 双端组合查账与跨页小计，修正南澳 AA 尾分，普通旅行自动定位出行当天 |
| [v3.7.3](https://github.com/developer-aYou1002/TripBook/tree/v3.7.3) | 精简安卓与 iPhone 登录、注册、个人中心及云端管理，保留蓝色主题和原有数据 |
| [v3.7.2](https://github.com/developer-aYou1002/TripBook/tree/v3.7.2) | 安卓与 iPhone PWA 恢复经典蓝色，保留新版账号与旅行交互 |
| [v3.7.1](https://github.com/developer-aYou1002/TripBook/tree/v3.7.1) | 安卓原生账号与个人中心改版、iPhone 登录和旅行库更新、归档搜索与账本快捷入口 |
| [v3.7.0](https://github.com/developer-aYou1002/TripBook/tree/v3.7.0) | 独立记账、逐项冲突、重复提醒、待上传笔数、修改历史和账目回收站 |
| [v3.6.2](https://github.com/developer-aYou1002/TripBook/tree/v3.6.2) | Windows 私人服务器、本机加密备份、扫码配置、新站资料迁移 |
| [v3.6.1](https://github.com/developer-aYou1002/TripBook/tree/v3.6.1) | 区分注册请求受阻与邀请码校验失败，支持不提交表单的连接检查 |
| [v3.6.0](https://github.com/developer-aYou1002/TripBook/tree/v3.6.0) | 登录后使用、邀请码注册、个人中心、离线多账号隔离、原有资料关联 |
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
