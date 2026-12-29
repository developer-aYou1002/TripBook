#!/usr/bin/env bash
# From a source-only checkout use --sdk. --local is for the original workspace only.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")" && pwd -P)"
cd "$root"

fail() { printf '%s\n' "错误：$*" >&2; exit 1; }
usage() {
  cat <<'HELP'
用法   bash build-release.sh [--sdk | --local]
--sdk    默认方式。需要 Node、JDK、Android SDK 和自己的签名库。
         设置 JAVA_HOME、ANDROID_HOME、TRIPBOOK_KEYSTORE、TRIPBOOK_ALIAS。
         默认使用 build-tools/36.0.0，另可设 TRIPBOOK_BUILD_TOOLS_DIR。
         默认交互输入口令。无人值守可设 TRIPBOOK_STORE_PASS_FILE，
         私钥口令不同时再设 TRIPBOOK_KEY_PASS_FILE。
--local  仅用于原始工作区，沿用同级 android-kit 和私有签名目录。
详见 docs/构建与维护.md。请使用绝对路径，勿在命令行上填写口令。
HELP
}
need_bin() { command -v "$1" >/dev/null 2>&1 || fail "找不到 $1"; }
need_file() { [[ -f "$1" && -r "$1" && -s "$1" ]] || fail "缺少文件或不可读：$1"; }
mode="${1:---sdk}"
[[ $# -le 1 ]] || { usage >&2; exit 2; }
case "$mode" in
  --help|-h) usage; exit 0 ;;
  --local)
    kit="$root/../android-kit"
    export JAVA_HOME="$kit/amazon-corretto-17.jdk/Contents/Home"
    export ANDROID_HOME="$kit"
    export TRIPBOOK_BUILD_TOOLS_DIR="$kit/buildtools/android-16"
    export TRIPBOOK_KEYSTORE="$root/../trip-signing/tripbook-release.p12"
    export TRIPBOOK_STORE_PASS_FILE="$root/../trip-signing/store.pass"
    export TRIPBOOK_ALIAS=tripbook
    export TRIPBOOK_PLATFORM_JAR="$kit/platform/android-36/android.jar"
    exec /bin/bash "$root/build-release.sh" --sdk
    ;;
  --sdk)
    [[ -n "${JAVA_HOME:-}" ]] || fail '请指定 JAVA_HOME。'
    export JAVA_HOME
    export PATH="$JAVA_HOME/bin:$PATH"
    sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
    [[ -n "$sdk" ]] || fail '请指定 ANDROID_HOME。'
    platform="${TRIPBOOK_PLATFORM_JAR:-$sdk/platforms/android-36/android.jar}"
    tools="${TRIPBOOK_BUILD_TOOLS_DIR:-$sdk/build-tools/36.0.0}"
    need_file "$platform"
    need_file "$tools/core-lambda-stubs.jar"
    for tool in java javac jar; do
      [[ -x "$JAVA_HOME/bin/$tool" ]] || fail "JDK 中缺少 $tool"
    done
    for tool in aapt aapt2 d8 zipalign apksigner; do
      [[ -x "$tools/$tool" ]] || fail "缺少可执行的 $tools/$tool"
    done
    [[ -n "${TRIPBOOK_KEYSTORE:-}" && -n "${TRIPBOOK_ALIAS:-}" ]] ||
      fail '请设置 TRIPBOOK_KEYSTORE 和 TRIPBOOK_ALIAS，见 docs/构建与维护.md。'
    need_file "$TRIPBOOK_KEYSTORE"
    signing=(--ks "$TRIPBOOK_KEYSTORE" --ks-key-alias "$TRIPBOOK_ALIAS")
    if [[ -n "${TRIPBOOK_STORE_PASS_FILE:-}" ]]; then
      need_file "$TRIPBOOK_STORE_PASS_FILE"
      signing+=(--ks-pass "file:$TRIPBOOK_STORE_PASS_FILE")
    fi
    if [[ -n "${TRIPBOOK_KEY_PASS_FILE:-}" ]]; then
      need_file "$TRIPBOOK_KEY_PASS_FILE"
      signing+=(--key-pass "file:$TRIPBOOK_KEY_PASS_FILE")
    fi
    ;;
  *) usage >&2; exit 2 ;;
esac

need_bin node
need_bin zip
node -e 'if (Number(process.versions.node.split(".")[0]) < 20) process.exit(1)' ||
  fail '请使用 Node.js 20 或更新版本。'
mkdir -p android/assets build
zxing="$(node android/resolve-zxing.mjs)"
node build.mjs
need_file android/assets/index.html
need_file android/assets/nanao.html
# Check the generated application without running any of its scripts.
node --input-type=module <<'VERIFY'
import {readFileSync,readdirSync} from 'node:fs';
import {Script} from 'node:vm';
for (const name of readdirSync('android/assets')) {
  if (!['index.html','nanao.html','.DS_Store'].includes(name))
    throw Error('android/assets 含额外文件，请移出后重试：'+name);
}
const html=readFileSync('android/assets/index.html','utf8');
const js=html.match(/<script id="program">([\s\S]+?)<\/script>/)?.[1];
if (!js || !js.includes('function ledgerPage(') || !js.includes('function checkPage('))
  throw Error('未打入完整账本及清单，请检查 build.mjs 的脚本列表');
new Script(js,{filename:'android/assets/index.html'});
VERIFY


app="$root/android"
out="$root/build"
stage="$(mktemp -d "$out/.release.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/gen" "$stage/classes" "$stage/dex"
"$tools/aapt2" compile --dir "$app/res" -o "$stage/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$app/AndroidManifest.xml" \
  --min-sdk-version 26 --target-sdk-version 36 --java "$stage/gen" \
  -A "$app/assets" -o "$stage/base.apk" "$stage/resources.zip"
sources=()
while IFS= read -r -d '' path; do
  sources+=("$path")
done < <(find "$app/src" "$stage/gen" -type f -name '*.java' -print0)
"$JAVA_HOME/bin/javac" -encoding UTF-8 -proc:none -g:source,lines -source 8 -target 8 \
  -bootclasspath "$tools/core-lambda-stubs.jar:$platform" -classpath "$zxing" -d "$stage/classes" "${sources[@]}"
"$JAVA_HOME/bin/jar" cf "$stage/classes.jar" -C "$stage/classes" .
"$tools/d8" --min-api 26 --release --lib "$platform" --output "$stage/dex" "$stage/classes.jar" "$zxing"
(cd "$stage/dex" && zip -q -X -0 "$stage/base.apk" classes*.dex)
"$tools/zipalign" -f -p 4 "$stage/base.apk" "$stage/aligned.apk"
"$tools/apksigner" sign "${signing[@]}" --v4-signing-enabled false \
  --out "$stage/Tripbook.apk" "$stage/aligned.apk"
"$tools/zipalign" -c -p 4 "$stage/Tripbook.apk"
"$tools/apksigner" verify --verbose --print-certs "$stage/Tripbook.apk"
"$tools/aapt" dump badging "$stage/Tripbook.apk" > "$stage/badging.txt"
grep -E '^(package:|sdkVersion:|targetSdkVersion:|application-label:|launchable-activity:|uses-permission:)' "$stage/badging.txt"
grep -q "^package: name='cn.niko.tripbook'" "$stage/badging.txt" || fail '应用包名不符。'
grep -q '^launchable-activity:' "$stage/badging.txt" || fail '未声明启动界面。'
grep -q "^sdkVersion:'26'" "$stage/badging.txt" || fail '最低 API 等级不符。'
grep -q "^targetSdkVersion:'36'" "$stage/badging.txt" || fail '目标 API 等级不符。'
if ! grep -q 'android.permission.INTERNET' "$stage/badging.txt"; then
  fail '未声明 DeepSeek 所需的联网权限。'
fi
mv "$stage/Tripbook.apk" "$out/Tripbook.apk"
node --input-type=module <<'DIGEST'
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const apk='build/Tripbook.apk';
console.log(createHash('sha256').update(readFileSync(apk)).digest('hex'),apk);
DIGEST
