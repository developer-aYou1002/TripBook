# TripBook 同步 · Neon Functions

`index.ts` 是 Node.js 24 的 Fetch 入口，与 [Go 同步服务](../server/README.md) 共用协议 1。它负责 `/v1/*`，可以由同源网页入口转发这些请求。没有浏览器跨域授权，不接受 Cookie 身份。设备令牌和邀请码在数据库中只保存摘要。项目管理员可以读取共享行程及账本正文，未绑定的旧共享只保留当前快照。管理员账号还可保存历史备份。

## 本地验证

在本目录运行以下命令。默认测试使用本机内存中的 PGlite，不访问云端项目。

```sh
npm ci --ignore-scripts
npm test
```

要验证真实 PostgreSQL 的多连接并发，请在 macOS 或 Linux 上以普通用户运行 `npm run test:pg`，确保 `initdb` 和 `pg_ctl` 已加入 PATH。测试创建临时本机数据库，仅通过私有目录中的 Unix 套接字连接，完成后清理。覆盖重复初始化、版本冲突、并发兑换单次邀请、撤销和退出、事务回滚、上传边界、限流与异常脱敏。

## 初始化

1. 选择支持 [Neon Functions](https://neon.com/docs/compute/functions/overview) 的区域，例如新加坡，核实目标项目和数据库分支。建议给 TripBook 单独建项目，避免与其他业务共享权限。
2. 在私密终端向环境变量 `DATABASE_URL` 提供目标分支带 TLS 的连接串，在本目录执行 `npm run migrate`，随后 `unset DATABASE_URL`。也可在该分支的 SQL Editor 依次运行 [auth.sql](auth.sql) 和 [schema.sql](schema.sql)。建表命令可重复执行，只创建 `tripbook` 下的数据结构，不导入手机或原 SQLite 的数据。
3. [部署](https://neon.com/docs/compute/functions/deploy)时选择同一分支。平台为函数提供 `DATABASE_URL`，另外配置仅在函数端可读的 `TRIPBOOK_ADMIN`。可在私人终端使用 `openssl rand -hex 32` 生成，将它保存在密码管理器，发起共享时使用。不要把连接串、密钥、设备令牌或邀请码写到代码、网页、公开日志或备份截图。
4. 检查 HTTPS 地址的 `/v1/health` 返回 `{"service":"tripbook","protocol":1}`。手机只填写 HTTPS 根地址。先用虚构行程完成两台设备的邀请、同时修改、断网恢复和撤销测试，再使用实际数据。

单个函数进程限制并发 12、总请求每秒 60 次（突发 120）、创建与加入每秒合计 1 次（突发 30）。扩容后每个实例独立计数。请定期查看用量，必要时在前置网关增加全局限流。每趟旅行最大 5 MiB。备份原有手机数据后再启用共享，云端不保存 API 密钥、私人聊天和相册。切换数据库不自动转移原有设备绑定，请保留旧服务至双端验收完成。

## 3.4 邮箱登录与数据库升级

1. 在同一分支启用 [Neon Managed Better Auth 的邮箱 OTP](https://neon.com/docs/auth/guides/plugins/email-otp)，允许注册，启用邮箱验证、验证码方式，添加函数的 HTTPS 来源到可信域名。正式对外服务前建议配置[专用邮件服务](https://neon.com/docs/auth/production-checklist)。
2. 先确认项目和分支，保留旧数据备份。执行 `npm run migrate`，按顺序加载 auth.sql 和 schema.sql，再部署函数。旧授权保留 device 身份，只有用户主动绑定才会创建 membership。旧版 schema 不应在新版上重放。
3. 函数端设置 `TRIPBOOK_AUTH_URL` 为当前分支的 Neon Auth Base URL，格式为 `https://…neonauth.…neon.tech/neondb/auth`，末尾无斜杠。`TRIPBOOK_ORIGIN` 为可信网页来源，格式为 `https://应用主机名`，不带路径或末尾斜杠。保留原 TRIPBOOK_ADMIN。客户端和 URL 参数都不能指定邮件服务地址。配置缺失时验证码入口返回 503，旧版游客流程仍可用。
4. 首次验证后，以认证服务的用户标识关联 tripbook.accounts。tripbook.sessions 保存 90 天的登录记录及令牌摘要。tripbook.memberships 持有独立于设备的角色，tripbook.devices 是会话或游客的单趟授权。撤销登录会同时撤销该会话的旅行设备凭据。tripbook.backups 存储版本。tripbook.auth_limits 限制全局和单邮箱请求，不存验证码。
5. 邮件验证通过后客户端只拿到旅行手记会话。确认收信、旧账号和权限前不要清空任一设备数据。检查服务时使用合成测试资料，测试结束后清理。不要在表格直接修改旅行正文、角色、版本号或登录令牌。详见[用户指南](../docs/V3.4账号与云端.md)。

测试覆盖临时库并发、会话隔离、游客兼容、只读拒写、角色变化、备份轮换和跨设备恢复。仅本机回环预览支持模拟邮箱。线上构建不加载模拟验证器。
