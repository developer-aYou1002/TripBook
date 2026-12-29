# TripBook 同步 · Neon Functions

`index.ts` 是 Node.js 24 的 Fetch 入口，与 [Go 同步服务](../server/README.md) 共用协议 1。它负责 `/v1/*`，可以由同源网页入口转发这些请求。没有浏览器跨域授权，不接受 Cookie 身份。设备令牌和邀请码在数据库中只保存摘要。项目管理员可以读取共享行程及账本正文，云端只保留当前快照。

## 本地验证

在本目录运行以下命令。默认测试使用本机内存中的 PGlite，不访问云端项目。

```sh
npm ci --ignore-scripts
npm test
```

要验证真实 PostgreSQL 的多连接并发，请在 macOS 或 Linux 上以普通用户运行 `npm run test:pg`，确保 `initdb` 和 `pg_ctl` 已加入 PATH。测试创建临时本机数据库，仅通过私有目录中的 Unix 套接字连接，完成后清理。覆盖重复初始化、版本冲突、并发兑换单次邀请、撤销和退出、事务回滚、上传边界、限流与异常脱敏。

## 初始化

1. 选择支持 [Neon Functions](https://neon.com/docs/compute/functions/overview) 的区域，例如新加坡，核实目标项目和数据库分支。建议给 TripBook 单独建项目，避免与其他业务共享权限。
2. 在私密终端向环境变量 `DATABASE_URL` 提供目标分支带 TLS 的连接串，在本目录执行 `npm run migrate`，随后 `unset DATABASE_URL`。也可在该分支的 SQL Editor 运行 [schema.sql](schema.sql)。建表命令可重复执行，只创建 `tripbook` 下的数据结构，不导入手机或原 SQLite 的数据。
3. [部署](https://neon.com/docs/compute/functions/deploy)时选择同一分支。平台为函数提供 `DATABASE_URL`，另外配置仅在函数端可读的 `TRIPBOOK_ADMIN`。可在私人终端使用 `openssl rand -hex 32` 生成，将它保存在密码管理器，发起共享时使用。不要把连接串、密钥、设备令牌或邀请码写到代码、网页、公开日志或备份截图。
4. 检查 HTTPS 地址的 `/v1/health` 返回 `{"service":"tripbook","protocol":1}`。手机只填写 HTTPS 根地址。先用虚构行程完成两台设备的邀请、同时修改、断网恢复和撤销测试，再使用实际数据。

单个函数进程限制并发 12、总请求每秒 60 次（突发 120）、创建与加入每秒合计 1 次（突发 30）。扩容后每个实例独立计数。请定期查看用量，必要时在前置网关增加全局限流。每趟旅行最大 5 MiB。备份原有手机数据后再启用共享，云端不保存 API 密钥、私人聊天和相册。切换数据库不自动转移原有设备绑定，请保留旧服务至双端验收完成。
