# TripBook 3.6.2 · 手机直连测试

这是方案 A 的第一阶段。用独立的免费 Workers 地址验证手机到 Cloudflare、Cloudflare 到现有 Neon Functions 和 PostgreSQL 的连接。正式 Android、PWA、分享链接、登录服务和数据库继续使用原配置。这个测试页不能代替正式应用。

## 手机验收

1. 关闭 VPN，使用手机浏览器打开部署后返回的 HTTPS 地址。首屏自动检测，不用输入用户名、密码或邀请码。
2. 在 Wi-Fi 下点「复制结果」，记下所用网络。关闭 Wi-Fi，使用移动数据再点「重新检测」。无法打开首页时，记录时间、网络和错误文字即可。
3. 两种网络均显示「三项全部通过」后，再安排安卓原生请求和 iPhone PWA 的兼容验证。浏览器通过只代表当次网络下的三项检查正常。切换 PWA 域名之前需验证原站本机数据导出、恢复和共享绑定，保留旧入口。

| 显示 | 含义 |
| --- | --- |
| 首页打不开、入口失败或 HTTP 403 | 先排查客户端到 Workers 的访问。不能由此判定邀请码失效 |
| 上游 403 | Worker 已运行，但到原服务的请求收到 403 |
| 响应异常 | 200 的响应结构不符合预期，不能判为通过 |
| HTTP 429 | 等一分钟再测试 |
| HTTP 502 / 504 | 查看具体行，检查上游连接或响应时间 |

## 边界与复测

- 页面不写入本地数据库、Cookie 或缓存，不读手机行程。复制结果只包含时间、检查项、状态与耗时。没有接入统计或外部资源。
- `GET /edge` 在 Worker 内响应。只有 `GET /v1/health` 与固定的 `POST /v1/auth/register` 探测请求可以触发上游查询。POST 必须是 `{"probe":"connection"}`，两条路径均为只读。不会转发用户传入的标头、凭据、正文或重定向地址。
- 不配置任何账号密钥或数据库连接串。限制每个 Cloudflare 节点每分钟约 60 次上游请求，每轮两次。测试结束后可独立停用这个 Worker。
- 使用 Node.js 24 和 Wrangler 4。在仓库根目录执行以下命令，单元测试不联网。运行本地服务并打开页面会触发两项真实的只读探测。

```sh
node --test tests/workers-check.test.mjs
npx --yes wrangler@4.177.0 deploy --dry-run -c deploy/workers-check/wrangler.jsonc
npx --yes wrangler@4.177.0 dev --local -c deploy/workers-check/wrangler.jsonc
```

## 首次发布

先在 [Cloudflare](https://dash.cloudflare.com/sign-up) 注册并验证免费账号。用自己的浏览器完成 Wrangler 登录。核对目标账号和 Worker 名称，已有同名且无关的服务请另选名称。首次部署可能需要创建免费的 workers.dev 子域名。若已有子域名，沿用原设置。

```sh
npx --yes wrangler@4.177.0 login --device --scopes account:read user:read workers_scripts:write
npx --yes wrangler@4.177.0 whoami
npx --yes wrangler@4.177.0 deploy -c deploy/workers-check/wrangler.jsonc
```

仅向测试者提供部署输出的 workers.dev 地址。不要分享 OAuth 授权地址、验证码、注册邀请码或任何令牌。
