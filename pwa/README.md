# TripBook Web 与 Neon 部署

[双端使用步骤](../docs/V3.3扫一扫.md) · [后端、数据库与限流](../neon/README.md) · [Neon Functions](https://neon.com/docs/compute/functions/get-started)

一套 HTTPS 入口同时提供应用与 /v1/ 接口。公开页面只带内置示例，不含私人旅行、部署地址、数据库凭据或共享密钥。安卓与 PWA 共用协议 1、排程引擎、南澳校验和冲突合并规则。Android 继续使用本机 SQLite。网页按来源使用 IndexedDB，公开文件由 Service Worker 缓存，接口禁用缓存。

## 本机预览

从仓库根目录执行。需 Node.js 24、npm、OpenSSL。预览只监听本机回环地址，使用临时内存数据库。可用一次性测试密钥在两个独立浏览器间联调，不要使用线上密码。

```sh
npm ci --prefix neon --ignore-scripts
node pwa/build.mjs
node --test tests/pwa-site.mjs
TRIPBOOK_ADMIN="$(openssl rand -hex 32)" PORT=8999 node pwa/serve.mjs
```

访问 http://127.0.0.1:8999/ 。预览进程结束时共享数据清空，浏览器本机数据仍在，请使用隔离的测试浏览器。网页构建输出到 build/pwa，不改写 APK 内的资源。单独运行 node pwa/build.mjs --local-only 可生成不带同步功能的本机调试版本，正式部署前必须重新运行标准构建。

## 生产部署

1. 在受支持的区域选择一个专用 Neon 项目和分支。终端登录 Neon CLI，核对组织、项目、分支、额度与访问权限。在该分支上按 [数据库说明](../neon/README.md) 初始化表。复用项目时先备份原数据。迁移语句可重复执行。
2. 使用密码管理器生成并保存随机的 64 位十六进制创建密钥，作为函数的 TRIPBOOK_ADMIN **Secret**。平台为函数提供 DATABASE_URL。避免把秘密写入明文配置、命令历史、Git、浏览器脚本或持续集成日志。首次部署可在受信任的私有终端使用下方命令，命令行参数可能对同机进程可见。部署后清理环境变量。
3. NEON_PROJECT_ID 和 NEON_BRANCH 请设为目标项目编号、目标分支名。下列部署命令使用 Neon CLI 9.25 的参数。更新请保持同一项目、分支和函数名称，保持原始域名和创建密钥。

```sh
node pwa/build.mjs
node pwa/package.mjs
neon functions deploy tripbook --project-id "$NEON_PROJECT_ID" --branch "$NEON_BRANCH" \
  --src neon/build/entry.ts --env "TRIPBOOK_ADMIN=$TRIPBOOK_ADMIN"
unset TRIPBOOK_ADMIN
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
```

最后一项需要 Go 工具链，检验原有同步协议。可选的 npm --prefix neon run test:pg 需要本机 PostgreSQL 的 initdb 和 pg_ctl，使用独立临时集群。

## 3.2 邀请路由

GET /join 和 /join/ 与首页返回相同的公开应用。在 manifest 中用 tripbook_invites=1 声明新版邀请能力。静态主机或反向代理也需提供这两个路径，保持地址不被重定向。确认前不发起加入请求。URL 片段中的一次性码只在浏览器内暂存，不能放入查询参数、分析日志或缓存键。

创建密钥与授权保存在两个独立的 IndexedDB 库里。Web Crypto 生成不可导出的 AES-GCM 密钥，密文绑定站点来源。同源脚本有能力使用这些权限，务必控制站点部署权限，保留内容安全策略，避免引入第三方脚本。清除创建密钥无需删除整个网站数据。

/.well-known/assetlinks.json 提供签名关联。自建站点可保持普通网页邀请功能。如需由自有 App 接管邀请链接，请将这个文件替换为自有包名和签名证书指纹，并相应更新 Android 端的主机名与默认服务地址。[域名验证配置](https://developer.android.com/training/app-links/configure-assetlinks)

## 3.3 详情共享与扫码

从总览发起共享或邀请，按本地旅行 ID 绑定。扫描只在用户打开「扫一扫」后请求相机权限。使用 HTTPS 或回环地址，允许本站使用相机。相机不可用时仍可选择邀请截图或粘贴链接。画面和选中的图片由本地 [jsQR 1.4.0](https://github.com/cozmo/jsQR) 解码，授权保留在 pwa/jsqr.js 中。构建会将解码器打进公开资源，无需外部 CDN。

安装 Playwright 与浏览器后，先执行 `node pwa/build.mjs`，再运行 `node tests/pwa-scan.cjs` 和 `node tests/pwa-scan.cjs --chromium`。预览使用隔离测试库，确认前不会提交加入请求。
