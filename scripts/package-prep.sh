#!/usr/bin/env bash
# Remove ephemeral smoke/temp dirs that break `vsce package` (e.g. Chromium
# SingletonSocket under attempt-tabs-*/profile). Safe to run repeatedly.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
shopt -s nullglob
removed=0
for d in attempt-tabs-*/; do
  rm -rf -- "$d"
  removed=$((removed + 1))
done
for d in .playwright-mcp/ playwright-report/ test-results/; do
  if [[ -e "$d" ]]; then
    rm -rf -- "$d"
    removed=$((removed + 1))
  fi
done
echo "package-prep: removed ${removed} ephemeral path(s)"
