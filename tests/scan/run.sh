#!/usr/bin/env bash
# Offline with cached ZXing or ZXING_CORE_JAR, and the same JDK/JSON jar as tests/native/sync.sh.
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
decoder=$(node android/resolve-zxing.mjs)
src=android/src/cn/niko/tripbook
"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$decoder:$ANDROID_JSON_JAR" -d "$tmp" \
  android/src/io/nayuki/qrcodegen/*.java "$src"/{SyncTransport,TripInvite,InviteQr,InviteDecoder}.java \
  tests/qr/Bitmap.java tests/scan/InviteDecoderTest.java
"$JAVA_HOME/bin/java" -cp "$tmp:$decoder:$ANDROID_JSON_JAR" cn.niko.tripbook.InviteDecoderTest
