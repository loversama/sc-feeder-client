#!/bin/sh
# Build the settings preview and screenshot every category: scripts/settings-shots/shoot.sh <out dir>
set -e
cd "$(dirname "$0")/../.."
# Someone plays games on this PC: wait while the 1-minute load is 12 or more.
while [ "$(cut -d" " -f1 /proc/loadavg | cut -d. -f1)" -ge 12 ]; do echo "load $(cut -d" " -f1 /proc/loadavg), waiting"; sleep 30; done
nice -n 19 ionice -c3 npx vite build --config scripts/overlay-preview/vite.config.ts --outDir ../../scripts/settings-shots/.out --emptyOutDir --logLevel error
nice -n 19 ionice -c3 xvfb-run -a node_modules/.bin/electron scripts/settings-shots/run.cjs --no-sandbox --disable-gpu -- "$1" "$2" 2>&1 | grep -v "dbus\|Gtk\|libva\|viz_main\|gpu_init\|ERROR:"
