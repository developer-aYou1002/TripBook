#!/bin/bash
# Run from an extracted and verified Linux bundle as root. Does not open ports or manage TLS.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
cd "$(dirname "$0")"
fail() { echo "$*" >&2; exit 1; }
[[ $(uname -s) == Linux ]] || fail '仅适用于使用 systemd 的 Linux 服务器'
[[ $EUID == 0 ]] || fail '请使用 sudo bash install.sh'
for tool in sha256sum systemctl openssl curl runuser sqlite3 useradd python3; do
    command -v "$tool" >/dev/null || fail "缺少 $tool，请先按 README 安装依赖"
done
sha256sum --check --strict SHA256SUMS
case $(uname -m) in
    x86_64) expected=amd64 ;;
    aarch64) expected=arm64 ;;
    *) fail '不支持的 CPU 架构' ;;
esac
[[ $(cat arch) == "$expected" ]] || fail "请使用 $expected 安装包"
if getent passwd tripbook >/dev/null; then
    [[ "$(getent passwd tripbook | cut -d: -f6,7)" == '/var/lib/tripbook:/usr/sbin/nologin' &&
       "$(id -ng tripbook)" == tripbook && "$(id -u tripbook)" != 0 ]] || fail '已有同名账号，请先检查'
else
    useradd --system --user-group --home-dir /var/lib/tripbook --shell /usr/sbin/nologin tripbook
fi
install -d -m 0700 -o tripbook -g tripbook /var/lib/tripbook
install -d -m 0700 -o root -g root /etc/tripbook
config=/etc/tripbook/server.env
if [[ ! -e $config ]]; then
    [[ ! -e /var/lib/tripbook/tripbook.db ]] || fail '已存在数据库，请先恢复 /etc/tripbook/server.env'
    secret=$(openssl rand -hex 32)
    printf 'TRIPBOOK_ADMIN=%s\n' "$secret" > "$config"
    unset secret
fi
grep -Eq '^TRIPBOOK_ADMIN=[A-Za-z0-9_-]{32,256}$' "$config" || fail '创建密钥格式错误'
chown root:root "$config"
chmod 0600 "$config"
# Back up any existing server before replacing files, even on a repeat install.
if [[ -f /var/lib/tripbook/tripbook.db ]]; then
    bash ./tripbook-data backup
fi
(umask 022; mkdir -p /usr/local/bin /usr/local/sbin)
install -m 0755 tripbook-data /usr/local/sbin/tripbook-data
install -m 0644 tripbook.service /etc/systemd/system/tripbook.service
install -m 0755 tripbook-server /usr/local/bin/.tripbook-server.new
mv -f /usr/local/bin/.tripbook-server.new /usr/local/bin/tripbook-server
systemctl daemon-reload
systemctl enable tripbook.service
systemctl restart tripbook.service
for _ in {1..12}; do
    if systemctl is-active --quiet tripbook.service &&
       curl -fs --noproxy '*' --max-time 2 http://127.0.0.1:8787/v1/health |
       python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(d.get("service")!="tripbook" or d.get("protocol")!=1)' 2>/dev/null; then
        echo '本机健康检查通过。请按 README 配置 HTTPS。密钥保存在 /etc/tripbook/server.env。'
        exit 0
    fi
    sleep 1
done
fail '健康检查未通过，请查看 sudo journalctl -u tripbook -n 30 并检查端口 8787 是否被占用。'
