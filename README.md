# TripBook · 旅行手记

一款本地优先的 Android 旅行规划应用，支持多趟旅行、每日行程编排、费用记录、AA 分摊、返程时间保护和文件夹备份。内置汕头与南澳岛两套旅行方案。配置自己的 DeepSeek 和高德 Web 服务密钥后，可以让助手查询天气、对比路线并提出日程调整。修改前需确认。

**[下载 Android v3.0.0](https://github.com/developer-aYou1002/TripBook/releases/download/v3.0.0/TripBook-v3.0.0.apk)** · [同行同步指南](docs/V3.0同行同步.md) · [服务器安装包](https://github.com/developer-aYou1002/TripBook/releases/tag/v3.0.0) · [智能规划](docs/V2.5智能规划.md) · [换机与备份](docs/V2.4使用指南.md) · [构建说明](docs/构建与维护.md)

<p>
<img src="docs/screenshots/v2.4.0/出行工具.png" width="30%" alt="旅行总览">
<img src="docs/screenshots/v2.5.0/智能规划.png" width="30%" alt="智能规划">
<img src="docs/screenshots/v2.5.0/保护设置.png" width="30%" alt="返程保护">
</p>

## 3.0 · 与同行人共享旅行

默认使用本机数据库，无需服务器。通过「我的 → 同行同步」连接自己部署的 HTTPS 服务，可共享指定旅行的行程、清单和账本。发起人凭创建密钥建立共享，同行人凭一次性邀请码加入。支持前台自动同步、手动同步、离线编辑、冲突确认、保留副本和撤销设备。照片、聊天、API 密钥、其他旅行及备份文件不参与同步。应用未内置公共服务地址。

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
| [v3.0.0](https://github.com/developer-aYou1002/TripBook/tree/v3.0.0) | 私人服务器、同行邀请、离线合并、冲突处理与设备管理 |
| [v2.5.0](https://github.com/developer-aYou1002/TripBook/tree/v2.5.0) | 智能联查、路线优化、动态重排与返程保护 |
| [v2.4.0](https://github.com/developer-aYou1002/TripBook/tree/v2.4.0) | 天气、地图与聊天记录整库备份 |
| [v2.3.0](https://github.com/developer-aYou1002/TripBook/tree/v2.3.0) | 流式对话、会话管理与智能记账 |
| [v2.2.0](https://github.com/developer-aYou1002/TripBook/tree/v2.2.0) | 原生高级编排和编辑表单 |
| [v2.1.0](https://github.com/developer-aYou1002/TripBook/tree/v2.1.0) | 原生导航与旅行工作区 |
| [v2.0.0](https://github.com/developer-aYou1002/TripBook/tree/v2.0.0) | DeepSeek 规划与方案对比 |
| [v1.0.0](https://github.com/developer-aYou1002/TripBook/tree/v1.0.0) | 旅行库、南澳双方案和本地记账 |
