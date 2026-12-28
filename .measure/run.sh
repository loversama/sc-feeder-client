#!/bin/bash
# All window measurements. bash .measure/run.sh [build|telemetry|overlay|settings|app|all]   (results in .measure/results-*.log)
cd "$(dirname "$0")/.." || exit 1
M=.measure; GATE=${GATE:?set GATE to the build lock script}
game() { timeout 20 /mnt/c/Windows/System32/tasklist.exe /FI "IMAGENAME eq StarCitizen.exe" 2>/dev/null | grep -qi 'StarCitizen.exe'; }
# measuring runs are not builds: outside one-build.sh, on the same four cores for both versions
run() { game && { echo "$1 not run: Star Citizen is running"; return 75; }; env -u WAYLAND_DISPLAY -u XDG_SESSION_TYPE taskset -c 24-27 nice -n 19 xvfb-run -a -s "-screen 0 2560x1440x24" timeout ${LIMIT:-240} "${@:2}" > $M/results-$1.log 2>&1; local rc=$?; echo "$1 exit $rc"; grep '^{' $M/results-$1.log; [ $rc = 0 ] || tail -20 $M/results-$1.log; }
build() {
  bash $GATE bash -c '
    npx vite build --config scripts/telemetry-preview/vite.config.ts --outDir ../../.measure/out/telemetry --emptyOutDir --logLevel warn &&
    npx vite build --config .measure/overlay/vite.config.ts --logLevel warn &&
    npx vite build --config scripts/overlay-preview/vite.config.ts --outDir ../../.measure/out/overlay-preview --emptyOutDir --logLevel warn &&
    npm run build' > $M/results-build.log 2>&1; local rc=$?; echo "build exit $rc"; [ $rc = 0 ] || { tail -30 $M/results-build.log; exit $rc; }
}
what=${1:-all}
[ $what = build ] || [ $what = all ] && build
for n in telemetry overlay settings; do [ $what = $n ] || [ $what = all ] && run $n node_modules/.bin/electron $M/$n.cjs --no-sandbox --disable-gpu; done
[ $what = app ] || [ $what = all ] && run app node $M/app.mjs
