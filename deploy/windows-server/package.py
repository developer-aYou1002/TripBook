#!/usr/bin/env python3
"""Build the portable Windows x64 TripBook server. Run node pwa/build.mjs first.

Python 3.9+, stdlib only. Pass both --node-zip and --pg-zip for an offline build.
No local settings, databases, exports or package installation scripts are read.
"""
import argparse
import hashlib
import json
import re
import runpy
import shutil
import tempfile
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BUILD = ROOT / "build"
ARCHIVE = "TripBook-v3.14.1-Windows-x64.zip"
PREFIX = "TripBook-Server-3141/"
PG = "postgresql-17.12-1-windows-x64-binaries.zip"
PG_URL = "https://get.enterprisedb.com/postgresql/" + PG
PG_SHA256 = "a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c"

# Keep the probe's Node pin, pg JS file list, lockfile checks and licenses in
# one place. run_path never runs the probe builder's __main__ entry point.
shared = runpy.run_path(str(HERE.parent / "windows-probe" / "package.py"))
read, text, sha256 = (shared[k] for k in ("read", "text", "sha256"))


def postgres_archive(provided, temp):
    cached = BUILD / PG
    path = provided or cached
    if provided is None and not cached.exists():
        path = temp / PG
        with urlopen(PG_URL, timeout=180) as source, path.open("wb") as target:
            shutil.copyfileobj(source, target, length=1024 * 1024)
    if sha256(path) != PG_SHA256:
        raise ValueError("PostgreSQL ZIP SHA-256 mismatch")
    if provided is None and path != cached:
        path.replace(cached)
        return cached
    return path


def postgres_files(source):
    # Native Win64 dependencies of initdb, postgres, pg_ctl and their DLLs.
    # No pgAdmin, SDKs, third-party language extensions, installers or pgxs.
    binaries = (
        "initdb.exe postgres.exe pg_ctl.exe libpq.dll icudt67.dll icuin67.dll "
        "icuuc67.dll libcrypto-3-x64.dll libssl-3-x64.dll libiconv-2.dll "
        "libintl-9.dll liblz4.dll libxml2.dll libzstd.dll zlib1.dll"
    )
    with ZipFile(source) as pg:
        for name in ("server_license.txt", "commandlinetools_3rd_party_licenses.txt"):
            yield "pg/" + name, pg.read("pgsql/" + name)
        for name in binaries.split():
            yield "pg/bin/" + name, pg.read("pgsql/bin/" + name)
        # initdb installs PL/pgSQL, Snowball dictionaries and the conversion
        # modules named in the bootstrap catalog, even for a UTF-8 database.
        bki = pg.read("pgsql/share/postgres.bki").decode("utf-8")
        modules = set(re.findall(r"\$libdir/(\w+)", bki))
        if "utf8_and_gbk" not in modules:
            raise ValueError("Missing PostgreSQL bootstrap modules")
        for name in sorted(modules | {"dict_snowball", "plpgsql"}):
            yield "pg/lib/" + name + ".dll", pg.read("pgsql/lib/" + name + ".dll")
        for name in pg.namelist():
            if re.fullmatch(r"pgsql/share/(?:[\w.-]+|(?:timezone|timezonesets|tsearch_data)/[\w./+-]+"
                            r"|extension/plpgsql(?:--1\.0\.sql|\.control))", name) and not name.endswith("/"):
                yield name.replace("pgsql/", "pg/", 1), pg.read(name)


def web_files():
    # Mirror pwa/package.mjs. Verify the complete build before writing anything,
    # and never normalize line endings of files covered by the build digest.
    raw = read(BUILD / "pwa-assets.json")
    manifest = json.loads(raw)
    expected = ["icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest",
                "index.html", "nanao.html", "sw.js"]
    if set(manifest) != {"build", "files"} or manifest["files"] != expected:
        raise ValueError("Unexpected PWA manifest")
    assets = {name: read(BUILD / "pwa" / name) for name in expected}
    digest = hashlib.sha256()
    for name in expected[:-1]:
        digest.update(assets[name])
    sw = read(ROOT / "pwa/sw.js")
    digest.update(sw)
    build = digest.hexdigest()[:16]
    if (manifest["build"] != build or assets["sw.js"] != sw.replace(b"__VERSION__", build.encode(), 1)
            or any(b"tripbook-preview" in assets[name] for name in ("index.html", "nanao.html"))):
        raise ValueError("Stale or preview PWA. Run node pwa/build.mjs")
    yield "pwa/sw.js", sw
    yield "build/pwa-assets.json", raw
    for name, data in assets.items():
        yield "build/pwa/" + name, data


def inputs():
    paths = {
        "neon": "package.json auth.sql schema.sql auth.ts cloud.ts credentials.ts index.ts protocol.ts registration.ts",
        "pwa": "site.mjs package.mjs assetlinks.json qr.js",
        "deploy/windows-server": "server.mjs release.mjs updater.mjs supervisor.mjs service.mjs ai.mjs meter.mjs amap.mjs deepseek.mjs cli.mjs snapshot.mjs postgres.mjs panel.html panel.js GUIDE.md",
    }
    for folder, names in paths.items():
        for name in names.split():
            relative = folder + "/" + name
            data = text(ROOT / relative).encode("utf-8")
            yield relative, data
            if name == "GUIDE.md":
                yield name, data
    for name in ("一键启动.cmd", "一键更新.cmd", "停止服务.cmd", "打开管理页.cmd", "立即备份.cmd"):
        yield name, text(HERE / "launchers" / name).replace("\n", "\r\n").encode("ascii")
    yield "update.json", json.dumps({
        "product": "TripBook-Windows-x64", "version": "3.14.1", "handler": 1,
        "postgres": 17, "dataFormat": 1, "rollbackSafe": True
    }, sort_keys=True).encode("ascii")
    yield from web_files()
    # Fail on dependency drift rather than shipping all of node_modules.
    modules = dict(shared["PG_MODULES"])
    del modules["@electric-sql/pglite"]
    locked = json.loads(read(ROOT / "neon/package-lock.json"))["packages"]
    if {"node_modules/" + dep for dep in modules} != {k for k, v in locked.items() if k and not v.get("dev")}:
        raise ValueError("Update the reviewed production dependency list")
    yield from shared["dependencies"](ROOT / "neon", modules)


def checked_inputs():
    # Keep local database URLs, signing material and machine-specific paths
    # out even if accidentally pasted into an otherwise permitted text file.
    private = re.compile(rb"postgres(?:ql)?://[^\s:/]+:[^\s@]+@|-----BEGIN [A-Z ]*PRIVATE KEY-----"
                         rb"|github_pat_[\w-]{20,}|gh[pousr]_\w{30,}|/Users/[^/ ]+/|[a-z]:\\Users\\", re.I)
    for name, data in inputs():
        if not name.endswith(".png") and private.search(data):
            raise ValueError("Potentially private input: " + name)
        yield name, data


def build(node_zip, pg_zip, output):
    output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=output) as working:
        temp = Path(working)
        files = dict(checked_inputs())
        with ZipFile(shared["node_archive"](node_zip, temp)) as runtime:
            for name in ("node.exe", "LICENSE"):
                files["runtime/" + name] = runtime.read(shared["NODE"] + "/" + name)
        files.update(postgres_files(postgres_archive(pg_zip, temp)))
        archive = temp / ARCHIVE
        with ZipFile(archive, "w") as bundle:
            for name, data in sorted(files.items()):
                if not data or len(name) > 150 or ".." in name.split("/"):
                    raise ValueError("Invalid entry: " + name)
                info = ZipInfo(PREFIX + name, (2026, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                bundle.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)
        with ZipFile(archive) as bundle:
            if bundle.testzip() is not None:
                raise ValueError("Archive CRC check failed")
        checksum = sha256(archive) + "  " + ARCHIVE + "\n"
        sums = temp / (ARCHIVE + ".sha256")
        sums.write_bytes(checksum.encode("ascii"))
        archive.replace(output / archive.name)
        sums.replace(output / sums.name)
        print(checksum, end="")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node-zip", type=Path, help="Use the pinned official Node.js ZIP from disk")
    parser.add_argument("--pg-zip", type=Path, help="Use EDB's official " + PG + " from disk")
    parser.add_argument("--out-dir", type=Path, default=BUILD)
    args = parser.parse_args()
    try:
        build(args.node_zip, args.pg_zip, args.out_dir)
    except (OSError, ValueError, KeyError, BadZipFile) as error:
        parser.error(str(error))
