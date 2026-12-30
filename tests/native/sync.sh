#!/usr/bin/env bash
# Run with JDK 17 and the same ANDROID_JSON_JAR as run.py. No real user keys.
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p12="$tmp/local.p12"
"$JAVA_HOME/bin/keytool" -genkeypair -alias test -keyalg EC -dname CN=local -ext san=ip:127.0.0.1 -storetype PKCS12 -keystore "$p12" -storepass test-only -validity 1
"$JAVA_HOME/bin/javac" -encoding UTF-8 -cp "$ANDROID_JSON_JAR" -d "$tmp" android/src/cn/niko/tripbook/SyncTransport.java android/src/cn/niko/tripbook/SyncCreator.java android/src/cn/niko/tripbook/TripInvite.java android/src/cn/niko/tripbook/SyncWorkers.java tests/native/SyncWorkersTest.java tests/native/SyncTransportTest.java tests/native/TripInviteTest.java android/src/cn/niko/tripbook/ShareTarget.java tests/native/ShareTargetTest.java android/src/cn/niko/tripbook/SyncSession.java tests/native/AccountTest.java tests/native/account/*.java android/src/cn/niko/tripbook/AccountInput.java android/src/cn/niko/tripbook/AccountStore.java android/src/cn/niko/tripbook/AiPolicy.java
"$JAVA_HOME/bin/java" -Djavax.net.ssl.trustStore="$p12" -Djavax.net.ssl.trustStorePassword=test-only -cp "$tmp:$ANDROID_JSON_JAR" cn.niko.tripbook.SyncTransportTest "$p12"
"$JAVA_HOME/bin/java" -cp "$tmp:$ANDROID_JSON_JAR" cn.niko.tripbook.TripInviteTest
"$JAVA_HOME/bin/java" -cp "$tmp:$ANDROID_JSON_JAR" cn.niko.tripbook.ShareTargetTest
"$JAVA_HOME/bin/java" -cp "$tmp:$ANDROID_JSON_JAR" cn.niko.tripbook.AccountTest
"$JAVA_HOME/bin/java" -cp "$tmp:$ANDROID_JSON_JAR" cn.niko.tripbook.SyncWorkersTest
