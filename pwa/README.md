# TripBook Web 与 Neon 部署

[双端使用步骤](../docs/V3.6账号与个人中心.md) · [后端、数据库与限流](../neon/README.md) · [Neon Functions](https://neon.com/docs/compute/functions/get-started)

一套 HTTPS 入口同时提供应用与 /v1/ 接口。公开页面只带内置示例，不含私人旅行、部署地址、数据库凭据或共享密钥。安卓与 PWA 共用协议 1、排程引擎、南澳校验和冲突合并规则。Android 继续使用本机 SQLite。网页按来源使用 IndexedDB，公开文件由 Service Worker 缓存，接口禁用缓存。

## 注册邀请

管理员在私人站点生成注册链接，使用当前 HTTPS 站点的根地址和 `#register=` 片段。打开后清除地址栏片段，未登录的用户可核对域名与端口、输入账号和密码。邀请码仅在本人提交注册时用于注册请求。Android 浏览器由用户点按按钮打开指定包名的应用。PWA 只接受本站的注册码链接，不会拿用户输入的密码到其他站点注册。

构建后运行 `node tests/pwa-registration.cjs` 和 `node tests/pwa-registration.cjs --chromium`，分别验证临时库两端注册、手动提交、旧码复用拒绝、其他站点链接拒绝和现有会话保护。见[操作步骤](../docs/V3.15.0注册邀请.md)。

## 同行锁定出行方案

在总账、旅行总览和账本选定共享旅行的方案。管理员或可编辑成员确认锁定、更换或解锁，其他成员在下次前台同步后自动跟随。旧版的本机锁定需点一次「同步当前锁定」。原账目和离线修改仍保存在当前账号的 IndexedDB。见[图文指南](../docs/V3.14.0界面更新.md)。

先执行 `node pwa/build.mjs`，再分别运行 `node tests/pwa-plan-lock.cjs` 和 `node tests/pwa-shared-lock.cjs`。两条命令都可加 `--chromium`。测试仅在回环地址使用临时账号，覆盖本机锁定、三人共享、只读成员、记账中换锁、离线冲突与内置双方案。

## iPhone AI 入口与验证

「联网搜索」可单独查询天气和景点公告。高德联查默认开启，明确关闭过的设备保留原选择。管理员在「我的 → API 授权管理」给每名用户分别设置 DeepSeek 和高德的来源与每日上限。普通用户可在「API 用量与授权」查看本人的共享用量。可在「我的 → DeepSeek 设置」独立停用联查，保留本机密钥。

Windows 3.15.0 包提供完整入口。账号打开后才加载 AI，单份 HTML 导出和本地预览模式不启用。服务端提供授权、共享转发和撤销能力。个人密钥仅在本机加密保存。普通旅行和内置双方案复用规划和修改逻辑。行程同步排除聊天，PWA 显式导出整库时可选择包含聊天，导入时要单独勾选。详见[使用指南](../docs/V3.12.0界面更新.md)。

执行 `node pwa/build.mjs` 后用 `node tests/pwa-ai-tools.cjs` 验证高德工具。依次运行 `node tests/pwa-ai-client.cjs`、`node tests/pwa-ai-policy.cjs`、`node tests/pwa-ai-management.cjs`、`node tests/pwa-ai-modes.cjs`、`node tests/pwa-ai-search.cjs`、`node tests/pwa-ai-chat.cjs`、`node tests/pwa-ai-planner.cjs`、`node tests/pwa-ai-backup.cjs`，再加 `--chromium` 重跑浏览器测试。测试使用临时账号和替代上游，不需要真实密钥。共享的对话与规划请求经过实际 Windows 转发模块校验。构建后请等待离线资源测试结束再重新构建，避免同一次安装读取到不同的资源版本。

## 本机预览

从仓库根目录执行。需 Node.js 24.7 或更高版本、npm、OpenSSL。预览只监听本机回环地址，使用临时内存数据库。可用一次性测试密钥在两个独立浏览器间联调，不要使用线上密码。

```sh
npm ci --prefix neon --ignore-scripts
node pwa/build.mjs
node --test tests/pwa-site.mjs
export TRIPBOOK_TEST_INVITE="$(openssl rand -hex 10 | tr '[:lower:]' '[:upper:]')"
TRIPBOOK_ADMIN="$(openssl rand -hex 32)" PORT=8999 node pwa/serve.mjs
```

访问 http://127.0.0.1:8999/ 。上面的 TRIPBOOK_TEST_INVITE 仅在本机测试进程的临时数据库中有效，共 10 次，方便验证注册管理员界面。需要手动测试时，在私有终端查看本次生成的值。预览结束后清除变量。不要向生产环境提供该变量。预览进程结束时共享数据清空，浏览器本机数据仍在，请使用隔离的测试浏览器。网页构建输出到 build/pwa，不改写 APK 内的资源。单独运行 node pwa/build.mjs --local-only 可生成不带同步功能的本机调试版本，正式部署前必须重新运行标准构建。

## 生产部署

1. 在受支持的区域选择一个专用 Neon 项目和分支。终端登录 Neon CLI，核对组织、项目、分支、额度与访问权限。在该分支上按 [数据库说明](../neon/README.md) 初始化表。复用项目时先备份原数据。迁移语句可重复执行。
2. 按[注册码说明](../neon/README.md)在数据库管理终端准备首次管理员注册资格。平台为函数提供 DATABASE_URL，生产函数不再校验旧创建密钥。请保管好数据库权限。
3. 将 NEON_PROJECT_ID 和 NEON_BRANCH 设为目标项目编号及分支名。更新请保持同一项目、分支和函数名称，保留用户原有的网页来源。

```sh
node pwa/build.mjs
node pwa/package.mjs
neon functions deploy tripbook --project-id "$NEON_PROJECT_ID" --branch "$NEON_BRANCH" \
  --src neon/build/entry.ts
```

4. 核对函数返回的 HTTPS 根地址。GET /v1/health 应返回 service 为 tripbook、protocol 为 1。GET /manifest.webmanifest 应返回 tripbook_protocol 为 1。七个应用资源必须同版，响应带 X-TripBook-Build。不要把数据库域名或控制台链接当成网页地址。先用一趟虚构旅行做邀请、同步、冲突、撤销、退出，再结束测试共享。
5. 更新后关闭所有网页和主屏幕窗口，重新打开以启用新离线版本。不要删除已有 IndexedDB。留意 Neon 的调用、网络、数据库和计算用量。公开入口会产生访问流量，邀请机制只保护私人旅行。定期核对备份和用量上限。

## 回归

先在本机安装 Playwright 与 WebKit，确保 Node 可以加载 playwright 模块。以下测试不需要任何线上凭据。WebKit 以手机尺寸检查，真机仍需核对 Safari 安装、后台恢复、文件分享和当地网络。

```sh
npm --prefix neon test
node pwa/build.mjs
node --test tests/pwa-site.mjs
node tests/pwa-offline.cjs
node tests/pwa-sync.cjs --neon
node tests/pwa-sync.cjs --built
node tests/pwa-account.cjs
node tests/pwa-isolation.cjs
node tests/pwa-sync.cjs
```

账号与隔离测试可追加 --chromium，或设置 TRIPBOOK_PREVIOUS_WEB 为旧版包含 pwa-assets.json 的 build 文件夹以验证升级。最后一项需要 Go 工具链，检验原有同步协议。可选的 npm --prefix neon run test:pg 需要本机 PostgreSQL 的 initdb 和 pg_ctl，使用独立临时集群。

## 3.2 邀请路由

GET /join 和 /join/ 与首页返回相同的公开应用。在 manifest 中用 tripbook_invites=1 声明新版邀请能力。静态主机或反向代理也需提供这两个路径，保持地址不被重定向。确认前不发起加入请求。URL 片段中的一次性码只在浏览器内暂存，不能放入查询参数、分析日志或缓存键。

原有共享授权与旅行分别保存在按账号隔离的 IndexedDB 库里。Web Crypto 生成不可导出的 AES-GCM 密钥，密文绑定站点来源。同源脚本有能力使用这些权限，务必控制站点部署权限，保留内容安全策略，避免引入第三方脚本。旧用户在原设备登录后可绑定已有共享。

/.well-known/assetlinks.json 提供签名关联。自建站点可保持普通网页邀请功能。如需由自有 App 接管邀请链接，请将这个文件替换为自有包名和签名证书指纹，并相应更新 Android 端的主机名与默认服务地址。[域名验证配置](https://developer.android.com/training/app-links/configure-assetlinks)

## 3.3 详情共享与扫码

从总览发起共享或邀请，按本地旅行 ID 绑定。扫描只在用户打开「扫一扫」后请求相机权限。使用 HTTPS 或回环地址，允许本站使用相机。相机不可用时仍可选择邀请截图或粘贴链接。画面和选中的图片由本地 [jsQR 1.4.0](https://github.com/cozmo/jsQR) 解码，授权保留在 pwa/jsqr.js 中。构建会将解码器打进公开资源，无需外部 CDN。

安装 Playwright 与浏览器后，先执行 `node pwa/build.mjs`，再运行 `node tests/pwa-scan.cjs` 和 `node tests/pwa-scan.cjs --chromium`。预览使用隔离测试库，确认前不会提交加入请求。

## 3.6 登录、隔离与升级

[账号与迁移步骤](../docs/V3.6账号与个人中心.md)。正式网页版在身份确认前不启动旅行库、编辑器或共享轮询。首次进入需联网，登录有效期内会话由浏览器 Web Crypto 加密后保存。旅行、授权和同步基线分账号存放，不进入服务工作线程缓存。退出和切换会通知其他标签页，原账号的离线数据保留。原来已登录的旧资料保留给原账号，确认后才迁移。已导出的独立 HTML 或文件备份仍可单独查看。

同步在前台进行。新建普通旅行默认排队开启云同步，可选仅本机。创建请求发出前持久化待核对状态。如果未收到服务器确认，在「我的 → 同行同步」核对云端，避免自动创建重复房间。换机和只读成员恢复请从「我的 → 账号与云端」进入。旧版账号与邮箱指南仅供历史参考。
