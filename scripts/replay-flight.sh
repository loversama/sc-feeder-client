#!/bin/sh
# Usage: scripts/replay-flight.sh <recording.log> [seconds between given readings on a dense track: 60] [git ref to compare with]
# f1e091fe is main before the position was carried more exactly.
set -e
cd "$(dirname "$0")/.."
ref="${3:-f1e091fe}"
old=shared/location/carry-base.tmp.ts
out="$(mktemp -d)"
trap 'rm -rf "$old" "$out"' EXIT
git show "$ref:shared/location/carry.ts" > "$old"
npx esbuild scripts/replay-flight.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$out/replay.mjs"
node "$out/replay.mjs" "$(cd "$OLDPWD" && realpath "$1")" "${2:-60}"
