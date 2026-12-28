"""Local end-to-end test. Run python3 tests/live/run.py from a source checkout.

Requires Go 1.26.1+, Node 20+, Python 3.9+, openssl, JAVA_HOME (JDK 17)
and ANDROID_JSON_JAR from tests/native/run.py. After initial Go module
download all traffic stays on loopback. No phone or real credentials needed.
"""
import hashlib
import http.client
import http.server
import os
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager


ROOT = Path(__file__).resolve().parents[2]
JDK = Path(os.environ["JAVA_HOME"]) / "bin"
JAR = Path(os.environ["ANDROID_JSON_JAR"]).resolve()
IP = "127.0.0.1"


def run(*args, **kw):
    subprocess.run(args, check=True, cwd=kw.pop("cwd", ROOT), timeout=kw.pop("timeout", 90), **kw)


@contextmanager
def service(tmp, key):
    with socket.socket() as sock:
        sock.bind((IP, 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, TRIPBOOK_ADMIN=key, TRIPBOOK_PORT=str(port),
               TRIPBOOK_DB=str(tmp/"db.sqlite"))
    with subprocess.Popen([tmp/"backend"], cwd=tmp, env=env) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError("Go service stopped")
                try:
                    with socket.create_connection((IP, port), timeout=1):
                        break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("Go service did not start")
            yield port
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()


class Relay(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if not self.path.startswith("/v1/"):
            return self.send_error(404)
        body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        headers = {k: self.headers[k] for k in ("Content-Type", "Authorization") if k in self.headers}
        conn = http.client.HTTPConnection(IP, self.server.port, timeout=10)
        try:
            conn.request(self.command, self.path, body, headers)
            reply = conn.getresponse()
            payload = reply.read()
            self.send_response(reply.status)
            if reply.status != 204:
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(payload)
        finally:
            conn.close()

    do_POST = do_PUT = do_GET


def main(tmp):
    if hashlib.sha256(JAR.read_bytes()).hexdigest() != 'dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79':
        raise RuntimeError("Unexpected android-json.jar, see tests/native/run.py")
    run("go", "build", "-mod=readonly", "-o", tmp/"backend", ".", cwd=ROOT/"server",
        env=dict(os.environ, CGO_ENABLED="0"), timeout=240)
    src = ROOT/"android/src/cn/niko/tripbook"
    run(JDK/"javac", "-encoding", "UTF-8", "-d", tmp, "-cp", JAR, src/"SyncTransport.java",
        src/"SyncSession.java", ROOT/"tests/live/LiveSync.java")
    # Use the exact production validator and sample without touching the APK build.
    for name in ("src", "art", "docs"):
        (tmp/name).symlink_to(ROOT/name, target_is_directory=True)
    assets = tmp/"android/assets"
    assets.mkdir(parents=True)
    run("node", ROOT/"build.mjs", cwd=tmp)
    crt, pem, trust = tmp/"test.crt", tmp/"test.key", tmp/"test.p12"
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:"+IP,
        "-keyout", pem, "-out", crt, stderr=subprocess.PIPE)
    # Only this temporary, public test certificate is trusted by the child JVM.
    run(JDK/"keytool", "-importcert", "-noprompt", "-alias", "loopback", "-storetype", "PKCS12",
        "-keystore", trust, "-storepass", "local-test", "-file", crt)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(crt, pem)
    key = secrets.token_hex(32)
    with service(tmp, key) as port, http.server.ThreadingHTTPServer((IP, 0), Relay) as proxy:
        proxy.port = port
        proxy.socket = tls.wrap_socket(proxy.socket, server_side=True)
        thread = threading.Thread(target=proxy.serve_forever, daemon=True)
        thread.start()
        try:
            run(JDK/"java", "-Djavax.net.ssl.trustStore="+str(trust),
                "-Djavax.net.ssl.trustStorePassword=local-test", "-Dfile.encoding=UTF-8",
                "-cp", os.pathsep.join([str(tmp), str(JAR)]), "cn.niko.tripbook.LiveSync",
                f"https://{IP}:{proxy.server_port}",
                env=dict(os.environ, TRIPBOOK_LIVE_HTML=str(assets/"index.html"), TRIPBOOK_ADMIN=key))
        finally:
            proxy.shutdown()
            thread.join()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tripbook-live-") as directory:
        main(Path(directory))
