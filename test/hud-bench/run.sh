#!/bin/sh
# The bench: `npm run bench:hud`. BEFORE=<git ref> also builds the flight against that version's reading code.
set -e
cd "$(dirname "$0")/../.."
out=test/hud-bench/.out
python3 test/hud-bench/atlas.py
build() { node_modules/.bin/esbuild "$1" --bundle --platform=node --format=esm --outfile="$2" --log-level=warning; }
for f in look flight false; do build test/hud-bench/$f.ts $out/$f.mjs; done
if [ -n "$BEFORE" ]; then
  mkdir -p $out/before/test/hud-bench $out/before/electron/modules/location $out/before/shared/location
  cp test/hud-bench/flight.ts test/hud-bench/draw.ts $out/before/test/hud-bench/
  for f in hud-read hud-check hud-glyphs hud-view geo data; do git show "$BEFORE:shared/location/$f.ts" > $out/before/shared/location/$f.ts; done
  git show "$BEFORE:electron/modules/location/hud-watch.ts" > $out/before/electron/modules/location/hud-watch.ts
  build $out/before/test/hud-bench/flight.ts $out/flight-before.mjs
  echo "== before ($BEFORE)"; node $out/flight-before.mjs 300
  echo "== now"
fi
node $out/flight.mjs 300
node $out/look.mjs 40
node $out/false.mjs 100000
