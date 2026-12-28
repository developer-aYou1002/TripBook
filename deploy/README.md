# TripBook 私人同步服务部署

适用于使用 systemd 的 Ubuntu 22.04 / 24.04。首次安装只启动本机接口。确认主办地的备案要求、配置好可信 HTTPS 和访问控制后，再让手机连接。没有域名时仍需核对备案要求。[阿里云关于纯 IP 备案的说明](https://help.aliyun.com/zh/icp-filing/basic-icp-service/product-overview/limits)

## 1. 获取安装包

在服务器运行 `uname -m`。x86_64 用 amd64 包，aarch64 用 arm64 包。下载同一版本的 `.tar.gz` 和 `.tar.gz.sha256` 到空目录。若从源码构建，在装有 Python 3 和 Go 1.26.1 或更新版本的电脑上，从仓库根目录执行 `bash deploy/package.sh amd64`，将 `build/` 下的这两个文件安全传到服务器。

## 2. 本机安装或更新

以下以 amd64 为例。请从可信来源获取安装包，使用受保护的目录，更新前先留存上一版安装包。

```bash
set -e
arch=amd64
pkg="tripbook-server-linux-$arch"
sha256sum -c "$pkg.tar.gz.sha256"
tar -xzf "$pkg.tar.gz"
cd "$pkg"
sudo apt-get update
sudo apt-get install -y curl openssl sqlite3 python3 ca-certificates
sudo bash install.sh
curl -fsS http://127.0.0.1:8787/v1/health
```

健康检查应返回 `service=tripbook`、`protocol=1`。安装脚本创建无登录权限的系统账号 tripbook，启用开机启动。同步服务只监听回环地址。重复安装会先备份已有数据库，保留现有密钥，重启服务并检查可用性。出错时查看 `sudo journalctl -u tripbook -n 30`。若需回退，在原有数据格式兼容的前提下重新安装上一版。

- 在私人终端运行 `sudo cat /etc/tripbook/server.env` 查看创建密钥。只把 `TRIPBOOK_ADMIN=` 后的内容输入主人手机。同行人使用邀请，不分享创建密钥。避免截图、粘贴到聊天或上传配置文件。
- 更换创建密钥时，用 `sudoedit /etc/tripbook/server.env` 将等号右侧改为 `openssl rand -hex 32` 生成的新值，再运行 `sudo systemctl restart tripbook`。此操作不会撤销已加入的设备。
- 建议仅允许可信管理地址访问 SSH。无需向公网开放 8787 或任何数据库端口。短期内没有证书时，停在这一步即可。

## 3. 开启可信 HTTPS

在维护窗口操作。为域名申请对应的可信服务器证书，或给固定公网 IP 申请带该 IP 标识的可信证书。域名应解析到该服务器。纯 IP 模式需保证当前地址的默认 TLS 站点使用这张证书。模板适用于独立服务器，已有其他 443 站点时应先检查默认站点冲突。

1. 运行 `sudo apt-get install -y nginx`。在设置好防火墙前不要对公网开放端口，避免暴露默认站点。
2. 将 `nginx.conf.example` 中的 `sync.example.com` 换成域名或实际公网 IPv4，将 `ssl_certificate` 与 `ssl_certificate_key` 改为自动续期工具维护的完整证书链和私钥路径。限制私钥只允许管理员与 Nginx 主进程读取。[Nginx HTTPS 配置](https://nginx.org/en/docs/http/configuring_https_servers.html)
3. 在解包目录执行以下命令。再次更新服务时可保留原配置，无需重复创建链接。

```bash
sudo install -m 0644 nginx.conf.example /etc/nginx/sites-available/tripbook
sudo ln -s /etc/nginx/sites-available/tripbook /etc/nginx/sites-enabled/tripbook
sudo nginx -t && sudo systemctl reload nginx
```

4. 配置证书自动续期和续期后的 `nginx -t && systemctl reload nginx` 钩子。用签发工具进行续期演练，按验证方式配置所需端口。Let's Encrypt 的 IP 证书有效期仅 160 小时，建议每天检查到期时间和续期结果。[官方说明](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability)
5. 云防火墙和主机防火墙仅为同步服务放行 TCP 443。用外网设备访问 `https://实际地址/v1/health` 检查，无证书警告后再在手机填写 `https://实际地址`。不要关闭证书校验。先用测试行程验证创建、邀请、双方修改、断网恢复和撤销成员。

如果由 Certbot 管理证书，可以在 `/etc/letsencrypt/renewal-hooks/deploy/` 下放置只有管理员可写的可执行脚本，在证书成功续期后运行 `/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx`。检查自动续期定时任务，并执行 `sudo certbot renew --dry-run` 验证续签。演练默认不执行部署钩子，应另行测试重载。[Certbot 续期指南](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates)

## 4. 备份和恢复

运行 `sudo tripbook-data backup` 在线备份。使用 [SQLite 备份功能](https://www.sqlite.org/backup.html) 生成一致副本，并检查完整性、外键和表名。备份路径为 `/var/backups/tripbook/时间戳.随机值/`，包含 `tripbook.db` 和 `SHA256SUMS`。不要直接复制运行中数据库的主文件。备份未加密，需加密后异地保存，定期核查磁盘空间。服务端快照无法替代手机整库备份。另行保管创建密钥和装有主人凭据的手机。

恢复会替换服务器全部共享数据。先在所有手机暂停同步并各做一次本地备份，确认备份来源可信，核对备份时间。恢复时清除旧邀请及全部同行人授权，保留备份中的主人授权，并提升版本号防止旧客户端误判。若备份中的主人设备已失去控制，不要直接恢复开放访问。

```bash
sudo systemctl stop tripbook
sudo tripbook-data restore /var/backups/tripbook/实际备份目录 --replace
# 确认“恢复完成”后再启动
sudo systemctl start tripbook
curl -fsS http://127.0.0.1:8787/v1/health
```

恢复命令要求服务已停止，校验失败时中止，替换前另存当前完整数据库。启动后先由主人核对内容，处理可能的本机冲突，再重新邀请同行人。
