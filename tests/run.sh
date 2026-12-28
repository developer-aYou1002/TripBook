#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p android/assets build
node build.mjs
node tests/engine.cjs
node tests/sync.cjs
python3 -m http.server 5219 --bind 127.0.0.1 --directory android/assets >build/http.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$server" || { cat build/http.log; exit 1; }
# island generates the test exports used by flows and bridge-test.
for suite in island flows check bridge-test ui-v2 island-ai-check panel-smoke chat smart; do
  echo "=== $suite ==="
  node "tests/$suite.cjs"
done
