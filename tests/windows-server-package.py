"""Check the actual release archive in an empty directory, without opening a socket."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "build/TripBook-v3.15.0-Windows-x64.zip"
PREFIX = "TripBook-Server-3150/"
WIN = os.name == "nt"
PINS = {
    "runtime/node.exe": "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e",
    "pg/bin/initdb.exe": "515eeba9d255c60b4a0eb2954d9b79f39f097694846e5df5a9bf308c578f1d8f",
    "pg/bin/postgres.exe": "70334b2428dac81d111b4e3a6cfed01568b216e4ef3c5cc879d423a0fe69c0df",
    "pg/bin/pg_ctl.exe": "833ab137ed6df021e49dfbef062783be5c1e898119f43e01440373a88a6ab998",
}


def extract(folder):
    digest = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
    assert Path(str(ARCHIVE) + ".sha256").read_text() == digest + "  " + ARCHIVE.name + "\n"
    manifest = hashlib.sha256()
    with ZipFile(ARCHIVE) as z:
        names = z.namelist()
        assert names == sorted(names) and len({n.lower() for n in names}) == len(names)
        for n in names:
            assert n.startswith(PREFIX) and not {".", "..", ""}.intersection(n.split("/"))
            assert not any(c in n for c in "\\:") and len(n) < 180
            assert not any(k in n.lower() for k in (
                "/.", ".env", "test-pool", "pglite", "windows-probe", "pgdata", ".map",
                ".key", ".pem", ".log", ".sqlite", ".test.", ".tmp", "node_modules/@types",
            )), n
            data = z.read(n)
            assert data
            if n.endswith(".cmd"):
                assert data.isascii() and b"\n" not in data.replace(b"\r\n", b"")
            if n.endswith(".exe"):
                assert hashlib.sha256(data).hexdigest() == PINS[n[len(PREFIX):]]
            manifest.update(n.encode() + b"\x00" + hashlib.sha256(data).digest())
        z.extractall(folder)
    print("Extracted manifest SHA256", manifest.hexdigest(), flush=True)
    base = folder / PREFIX
    for path in (*PINS, "runtime/LICENSE", "pg/server_license.txt", "pg/commandlinetools_3rd_party_licenses.txt",
                 "pg/lib/plpgsql.dll", "pg/lib/dict_snowball.dll", "pg/share/postgres.bki",
                 "pg/share/timezone/Asia/Shanghai", "pg/share/extension/plpgsql.control",
                 "neon/auth.sql", "neon/schema.sql", "pwa/qr.js"):
        assert (base / path).is_file(), path
    assert {f.name for f in base.glob("*.cmd")} == {"一键启动.cmd", "一键更新.cmd", "停止服务.cmd", "打开管理页.cmd", "立即备份.cmd"}
    assert (base / "GUIDE.md").read_bytes() == (base / "deploy/windows-server/GUIDE.md").read_bytes()
    for page in ("index.html", "nanao.html"):
        assert "旅行手记 · 3.15.0" in (base / "build/pwa" / page).read_text("utf-8"), page
    locked = json.loads((ROOT / "neon/package-lock.json").read_bytes())["packages"]
    prod = {path for path, meta in locked.items() if path and not meta.get("dev")}
    assert {"node_modules/" + f.name for f in (base / "neon/node_modules").iterdir()} == prod
    for path in prod:
        pkg = base / "neon" / path
        assert (pkg / "LICENSE").is_file() and json.loads((pkg / "package.json").read_bytes())["version"] == locked[path]["version"]
    return base


def check(base, temp):
    # Do not inherit ambient PG*, DATABASE_URL, NODE_OPTIONS or NODE_PATH.
    env = {"TEMP": str(temp), "TMP": str(temp)}
    node = str(base / "runtime/node.exe") if WIN else shutil.which("node")
    if WIN:
        system = os.environ["SystemRoot"]
        env.update(SystemRoot=system, WINDIR=system, COMSPEC=os.environ["COMSPEC"],
                   USERPROFILE=os.environ['USERPROFILE'], APPDATA=os.environ['APPDATA'], LOCALAPPDATA=str(temp),
                   PATH=str(base / 'pg/bin') + ';' + str(Path(system) / "System32") + ";" + system)
        assert subprocess.check_output([node, "-v"], env=env).strip() == b"v24.24.0"
        for exe in ("postgres", "initdb", "pg_ctl"):
            tool = base / "pg/bin" / (exe + ".exe")
            assert b"17.12" in subprocess.check_output([str(tool), "--version"], env=env)
        # Exercise the actual DLLs and bootstrap assets. initdb does not listen on a port.
        secret = temp / "init.txt"
        secret.write_bytes(secrets.token_hex(32).encode() + b"\n")
        data = temp / "test-data"
        try:
            subprocess.run([str(base / "pg/bin/initdb.exe"), "-D", str(data), "-L", str(base / "pg/share"),
                            "--locale=C", "--encoding=UTF8", "--username=tripbook",
                            "--auth=scram-sha-256", "--pwfile=" + str(secret)], cwd=base / "pg/bin", env=env,
                           timeout=90, check=True)
            assert (data / "PG_VERSION").read_text().strip() == "17"
        finally:
            secret.unlink()
    for name in ("server.mjs", "updater.mjs", "release.mjs", "service.mjs", "supervisor.mjs", "ai.mjs", "meter.mjs", "amap.mjs", "deepseek.mjs", "cli.mjs", "snapshot.mjs", "postgres.mjs", "panel.js"):
        subprocess.run([node, "--check", "deploy/windows-server/" + name], cwd=base, env=env, check=True)
    subprocess.run([node, "--input-type=module", "-e", """
        import assert from 'node:assert/strict';
        import {start, VERSION} from './deploy/windows-server/server.mjs';
        assert.equal(VERSION, '3.15.0');
        import {validateProgram} from './deploy/windows-server/updater.mjs';
        await validateProgram(process.cwd(),VERSION);
        import {createApi} from './neon/index.ts';
        import {packAssets} from './pwa/package.mjs';
        import {createSite, types} from './pwa/site.mjs';
        assert.equal(typeof start, 'function');
        const api = createApi({connect(){ throw Error('No database expected'); }});
        const assets = packAssets(), site = createSite(api, assets);
        for (const path of ['/', '/join', '/.well-known/assetlinks.json',
                         ...Object.keys(types).map(name => '/'+name)]) {
          const r = await site.fetch(new Request('https://example.invalid'+path));
          assert.equal(r.status, 200);
          assert.ok((await r.arrayBuffer()).byteLength);
        }
        for (const path of ['/pg/bin/postgres.exe','/neon/auth.sql','/deploy/windows-server/panel.html']) {
          assert.equal((await site.fetch(new Request('https://example.invalid'+path))).status, 404);
        }
        console.log('OK offline PWA and pg API imports', assets.build);
    """], env=env, cwd=base, check=True, timeout=25)


from win_test_folder import allow_test_profile
with tempfile.TemporaryDirectory() as work:
    allow_test_profile(work)
    temp = Path(work)
    check(extract(temp / "portable server"), temp)
    print("OK Windows x64 bootstrap" if WIN else "OK archive checks only, no Windows processes executed")
