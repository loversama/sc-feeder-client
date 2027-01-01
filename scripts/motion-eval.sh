#!/bin/sh
# Usage: scripts/motion-eval.sh [part of a case name] [git ref to compare with: origin/main]
set -e
cd "$(dirname "$0")/.."
old=shared/location/carry-base.tmp.ts
out="$(mktemp -d)"
trap 'rm -rf "$old" "$out"' EXIT
git show "${2:-origin/main}:shared/location/carry.ts" > "$old"
npx esbuild scripts/motion-eval.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$out/eval.mjs"
node "$out/eval.mjs" "${1:-}"
