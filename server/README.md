# TripBook 私人同步服务 · 协议 1

每个共享空间保存一趟旅行的最新 JSON 快照。发起人授权同行设备，所有成员均可编辑。服务端将旅行视为不透明对象，客户端负责选择可共享字段、校验内容并处理冲突。请勿发送接口密钥、私密聊天或其他旅行。服务器数据库包含可读的旅行数据，请使用受信任的主机并妥善保管备份。

## 本机验证

需要 Go 1.26.1 或更新版本。以下命令在 `server/` 目录执行，Linux 部署请参见[部署指南](../deploy/README.md)。

```bash
go mod verify
go test -race ./...
CGO_ENABLED=0 go build -trimpath -o tripbook-server .
export TRIPBOOK_ADMIN="$(openssl rand -hex 32)"
./tripbook-server
```

单进程服务仅监听 127.0.0.1。可在另一终端执行 `curl -fsS http://127.0.0.1:8787/v1/health`。手机必须通过已配置可信证书的 HTTPS 反向代理连接。避免在代理中缓存响应或记录凭据、请求正文。

| 环境变量 | 用法 |
| --- | --- |
| TRIPBOOK_ADMIN | 必填。创建空间的随机密钥，32–256 位 ASCII 字母、数字、下划线或连字符。仅创建时使用，轮换后已有设备保持授权。 |
| TRIPBOOK_DB | SQLite 数据库路径，默认 `tripbook.db`，父目录需存在，使用 WAL。 |
| TRIPBOOK_PORT | 回环端口，默认 8787。 |

## 请求与响应

使用 UTF-8 JSON。除健康检查和加入外，均在 `Authorization: Bearer <凭据>` 请求头中发送相应密钥。创建使用服务器管理密钥，其他操作使用设备令牌。令牌和邀请码在库中仅保存摘要。设备名为 1 至 64 个字符。服务只保存当前快照，不保留版本历史。

| 操作 | 请求内容 | 成功结果 |
| --- | --- | --- |
| GET /v1/health | 无 | `{"service":"tripbook","protocol":1}` |
| POST /v1/create | `{"device":"我的手机","trip":{…}}` | 返回 token、room、revision=1、owner=true |
| POST /v1/invite | 发起人发送 `{}` | 返回 22 位 invite 和 expiresIn=900。新邀请码会立即替换上一个 |
| POST /v1/join | `{"device":"同行手机","invite":"…"}` | 返回 token、room、revision、owner=false 和 trip。仅能成功一次 |
| GET /v1/trip?since=N | N 为已同步版本，省略时获取全部 | 版本相同返回 204 空响应，否则返回 revision 和 trip |
| PUT /v1/trip | `{"revision":1,"trip":{…}}` | 返回新的 revision。仅在原版本与服务端相同时提交 |
| GET /v1/devices | 仅发起人 | 返回 devices 数组，成员字段为 id、device、owner |
| POST /v1/revoke | 发起人发送 `{"id":"同行设备ID"}` | 撤销该同行设备和待用邀请码，返回 `{"ok":true}` |
| POST /v1/leave | 发送 `{}` | 同行设备退出。**发起人操作将删除共享空间、服务端快照与全部授权**。返回 `{"ok":true}` |

成功通常返回 200。错误正文为 `{"error":"错误码"}`。400 请求无效，401 凭据无效或邀请失效，403 无管理权限，404 资源不存在，409 版本冲突，413 快照或请求过大，429 触发限流，500 存储异常。遇到 409 或上传超时应先重新读取版本，再决定合并或提示用户。设备删除或退出不会清除已保存到手机的内容。请妥善保管发起人设备凭据，管理密钥不能恢复设备令牌。

单趟 trip 最大 5 MiB，创建和上传请求上限 6 MiB，其他操作正文上限 4 KiB。单进程最多同时处理 12 个请求，所有请求合计每秒 60 次、突发 120 次，创建和加入合计每秒 1 次、突发 30 次。
