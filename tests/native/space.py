"""Run the Android account namespace tests with a local JDK 17. No SDK or network."""
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
jvm = Path(os.environ["JAVA_HOME"]) / "bin" if "JAVA_HOME" in os.environ else Path("")
source = here / "../../android/src/cn/niko/tripbook/UserSpace.java"
stubs = sorted((here / "space").glob("*.java"))
with TemporaryDirectory(prefix="tripbook-scope-") as out:
    run([jvm / "javac", "-encoding", "UTF-8", "-d", out, source, *stubs], check=True)
    run([jvm / "java", "-cp", out, "cn.niko.tripbook.UserSpaceTest", out], check=True, timeout=20)
