#!/usr/bin/env python3
"""Build the self-contained x64 Windows probe with Python 3.9+ (stdlib only)."""

import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BUILD = ROOT / "build"
NODE = "node-v24.24.0-win-x64"
NODE_URL = "https://nodejs.org/dist/v24.24.0/" + NODE + ".zip"
NODE_SHA256 = "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
ARCHIVE = "TripBook-v3.6.2-pre.1-Windows-x64.zip"
PREFIX = "TripBook-362/"

# Include only the production JS entry points and their runtime modules.
# PGlite is a dev dependency in neon/, but the in-memory probe needs it.
PG_MODULES = {
    "@electric-sql/pglite": (
        "dist/index.js dist/pglite.js dist/initdb.js dist/templating.js "
        "dist/chunk-3LNCYGQA.js dist/chunk-7UUTIDJI.js dist/chunk-BVTJVUF5.js "
        "dist/chunk-CN4FP43F.js dist/chunk-I3XONW5N.js dist/chunk-M6BQQ6KB.js "
        "dist/chunk-QYLHZBC4.js dist/chunk-TOAXALXS.js dist/chunk-YUK7XDDU.js "
        "dist/fs/base.js dist/fs/memfs-frontend.js dist/fs/memfs2opfs.js "
        "dist/fs/nodefs.js dist/fs/opfs-ahp.js dist/pglite.data dist/pglite.wasm dist/initdb.wasm"
    ),
    "pg": (
        "esm/index.mjs lib/client.js lib/connection-parameters.js lib/connection.js "
        "lib/crypto/cert-signatures.js lib/crypto/sasl.js lib/crypto/utils.js "
        "lib/defaults.js lib/index.js lib/native/client.js lib/native/index.js "
        "lib/native/query.js lib/query.js lib/result.js lib/stream.js lib/type-overrides.js lib/utils.js"
    ),
    "pg-cloudflare": "esm/index.mjs dist/index.js dist/empty.js",
    "pg-connection-string": "esm/index.mjs index.js",
    "pg-int8": "index.js",
    "pg-pool": "esm/index.mjs index.js",
    "pg-protocol": (
        "esm/index.js dist/b.js dist/index.js dist/buffer-reader.js dist/buffer-writer.js "
        "dist/messages.js dist/parser.js dist/serializer.js"
    ),
    "pg-types": "index.js lib/arrayParser.js lib/binaryParsers.js lib/builtins.js lib/textParsers.js",
    "pgpass": "lib/helper.js lib/index.js",
    "postgres-array": "index.js",
    "postgres-bytea": "index.js",
    "postgres-date": "index.js",
    "postgres-interval": "index.js",
    "split2": "index.js",
    "xtend": "immutable.js mutable.js",
}


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def node_archive(provided, temp):
    # --node-zip is strictly offline, including when the specified file is missing.
    cached = BUILD / (NODE + ".zip")
    path = provided or cached
    if provided is None and not cached.exists():
        path = temp / cached.name
        with urlopen(NODE_URL, timeout=90) as source, path.open("wb") as target:
            shutil.copyfileobj(source, target)
    if sha256(path) != NODE_SHA256:
        raise ValueError("Node.js ZIP SHA-256 mismatch")
    if provided is None and path != cached:
        path.replace(cached)
        return cached
    return path


def read(path):
    if path.is_symlink() or not path.is_file() or path.resolve() != path:
        raise ValueError("Missing or linked input: " + str(path.relative_to(ROOT)))
    return path.read_bytes()


def text(path):
    # Normalize authored files so a Git checkout with autocrlf produces the same archive.
    return read(path).decode("utf-8").replace("\r\n", "\n").replace("\r", "\n")


def license_bytes(package):
    for filename in ("LICENSE", "license"):
        if (package / filename).is_file():
            return read(package / filename)
    if package.name in ("pgpass", "pg-types"):
        notice = re.split(r"^## License\s*$", text(package / "README.md"), flags=re.M | re.I)[-1]
        if "Permission is hereby granted" in notice and "Copyright (c)" in notice:
            return (notice.strip() + "\n").encode("utf-8")
    if package.name == "qrcode-generator":
        # The published module has its MIT attribution in the source header.
        header = text(package / "dist/qrcode.mjs")[:600]
        owner = re.search(r"Copyright \(c\) [^\n]+", header)
        mit = text(ROOT / "neon/node_modules/pg/LICENSE")
        if owner and "MIT license" in header and "Permission is hereby granted" in mit:
            return ("MIT License\n\n" + owner[0] + "\n\n" +
                    mit[mit.index("Permission is hereby granted"):]).encode("utf-8")
    raise ValueError("Missing license for " + package.name)


def dependencies(folder, modules):
    locked = json.loads(read(folder / "package-lock.json"))["packages"]
    for name, modules_list in modules.items():
        key = "node_modules/" + name
        package = folder / key
        meta = json.loads(read(package / "package.json"))
        if meta["name"] != name or meta["version"] != locked[key]["version"]:
            raise ValueError("Dependency differs from lockfile: " + name)
        yield (package / "LICENSE").relative_to(ROOT).as_posix(), license_bytes(package)
        for relative in ["package.json", *modules_list.split()]:
            path = package / relative
            yield path.relative_to(ROOT).as_posix(), read(path)


def inputs():
    backend = "package.json auth.sql schema.sql auth.ts cloud.ts credentials.ts index.ts protocol.ts registration.ts test-pool.ts"
    probe = "package.json server.mjs sandbox.mjs cli.mjs index.html style.css app.js"
    for folder, names in ((ROOT / "neon", backend), (HERE, probe)):
        for name in names.split():
            path = folder / name
            yield path.relative_to(ROOT).as_posix(), text(path).encode("utf-8")
    yield from dependencies(ROOT / "neon", PG_MODULES)
    yield from dependencies(HERE, {"qrcode-generator": "dist/qrcode.js dist/qrcode.mjs"})
    yield "配置教程.html", text(BUILD / "TripBook-Guide.html").encode("utf-8")
    launchers = sorted((HERE / "launchers").glob("*.cmd"))
    if not launchers:
        raise ValueError("Missing Windows launchers")
    for cmd in launchers:
        if not re.fullmatch(r"[\w -]+\.cmd", cmd.name):
            raise ValueError("Unexpected Windows launcher filename")
        yield cmd.name, text(cmd).replace("\n", "\r\n").encode("ascii")


def build(node_zip):
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD) as working:
        temp = Path(working)
        source = node_archive(node_zip, temp)
        files = dict(inputs())
        with ZipFile(source) as runtime:
            for name in ("node.exe", "LICENSE"):
                files["runtime/" + name] = runtime.read(NODE + "/" + name)
        output = temp / ARCHIVE
        with ZipFile(output, "w") as bundle:
            for name, data in sorted(files.items()):
                if not data or len(name) > 150:
                    raise ValueError("Empty or overlong package entry: " + name)
                info = ZipInfo(PREFIX + name, (2026, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                bundle.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=6)
        with ZipFile(output) as bundle:
            if bundle.testzip() is not None:
                raise ValueError("Archive CRC check failed")
        checksum = sha256(output) + "  " + ARCHIVE + "\n"
        sums = temp / (ARCHIVE + ".sha256")
        sums.write_bytes(checksum.encode("ascii"))
        output.replace(BUILD / output.name)
        sums.replace(BUILD / sums.name)
        print(checksum, end="")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node-zip", type=Path, help="Use an existing official Node.js ZIP without network access")
    try:
        build(parser.parse_args().node_zip)
    except (OSError, ValueError, KeyError, BadZipFile) as error:
        parser.error(str(error))
