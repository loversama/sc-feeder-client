#!/bin/sh
# The title over compass, route box and party list on a virtual screen, 1080p and 1440p: shots.sh <out dir>
set -e
cd "$(dirname "$0")/../../.."
npx vite build --config test/place-title/real/vite.config.ts --logLevel error
node test/place-title/real/build.mjs
for size in 1920x1080 2560x1440; do
  out="$1/$size"
  prlimit --core=1:1 xvfb-run -a -s "-screen 0 ${size}x24" node_modules/.bin/electron test/place-title/.out/main.cjs --no-sandbox --disable-gpu "$out"
  python3 test/place-title/real/compose.py "$out" "$size"
done
