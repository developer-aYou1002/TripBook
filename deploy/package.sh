#!/usr/bin/env bash
# Build a self-contained bundle from tracked inputs only. No keys, DB or server configuration.
set -euo pipefail
cd "$(dirname "$0")/.."
arch=${1:-amd64}
case "$arch" in
  amd64|arm64) ;;
  *) echo '用法：bash deploy/package.sh amd64 或 arm64' >&2; exit 2 ;;
esac
sha() {
  if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}
mkdir -p build
stage=$(mktemp -d "$PWD/build/.package.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
name="tripbook-server-linux-$arch"
dest="$stage/$name"
mkdir "$dest"
(cd server && GOOS=linux GOARCH="$arch" CGO_ENABLED=0 go build -mod=readonly \
  -trimpath -buildvcs=false -ldflags='-s -w' -o "$dest/tripbook-server" .)
cp deploy/{README.md,tripbook.service,nginx.conf.example,install.sh,tripbook-data} "$dest/"
chmod 755 "$dest"/{install.sh,tripbook-data,tripbook-server}
printf '%s\n' "$arch" > "$dest/arch"
(cd "$dest" && sha arch tripbook-server install.sh tripbook-data tripbook.service nginx.conf.example README.md > SHA256SUMS)
# Normalize paths, users and timestamps across BSD and GNU tar hosts.
(cd "$stage" && python3 - "$name" <<'PYTHON'
import gzip, sys, tarfile
name = sys.argv[1]
def clean(entry):
    entry.uid = entry.gid = entry.mtime = 0
    entry.uname = entry.gname = "root"
    entry.mode = 0o755 if entry.isdir() or entry.mode & 0o111 else 0o644
    return entry

with gzip.GzipFile(name + ".tar.gz", "wb", mtime=0) as fp:
    with tarfile.open(fileobj=fp, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        tar.add(name, filter=clean)
PYTHON
)
(cd "$stage" && sha "$name.tar.gz" > "$name.tar.gz.sha256")
mv "$stage/$name.tar.gz" "$stage/$name.tar.gz.sha256" build/
cat "build/$name.tar.gz.sha256"
