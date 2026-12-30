"""Offline JVM verification of the production Android transport. Use a local JDK 17.

Requires com.vaadin.external.google:android-json:0.0.20131108.vaadin1, an AOSP
org.json implementation used for tests only. Provide its jar via ANDROID_JSON_JAR
or save it next to this script as android-json.jar.

https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from hashlib import sha256
from subprocess import run
import os

base = Path(__file__).resolve().parent
jdk = Path(os.environ.get('JAVA_HOME', base / '../../../android-kit/amazon-corretto-17.jdk/Contents/Home'))
jar = Path(os.environ.get('ANDROID_JSON_JAR', base / 'android-json.jar'))
if sha256(jar.read_bytes()).hexdigest() != 'dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79':
    raise RuntimeError('Unexpected android-json.jar')
source = base / '../../android/src/cn/niko/tripbook/DeepSeekTransport.java'
with TemporaryDirectory(dir=base) as classes:
    run([jdk / 'bin/javac', '-encoding', 'UTF-8', '-classpath', jar, '-d', classes,
         source, source.with_name('DeepSeekSearch.java'), source.with_name('ChatPrompt.java'),
         base / 'TransportTest.java'], check=True)
    run([jdk / 'bin/java', '-cp', classes + os.pathsep + str(jar),
         'cn.niko.tripbook.TransportTest'], check=True, timeout=20)
