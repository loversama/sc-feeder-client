#!/bin/sh
# What still leaves the built app with offline mode on: the app against a made-up voidlog.gg, website, github and game
# telemetry in a network namespace with no way out. Counts every request and socket message, and which Game.log lines
# arrived. About 6 minutes. Needs xvfb and unprivileged namespaces.
#   npm run package:dir && sh scripts/offline-proof/run.sh release/<version>/linux-unpacked/voidlog.gg-client cert.pem key.pem
# cert.pem / key.pem: self-signed, for voidlog.gg and api.voidlog.gg.
set -e
[ $# = 3 ] || { sed -n 2,7p "$0"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd); app=$(realpath "$1"); cert=$(realpath "$2"); key=$(realpath "$3")
cd "$here/../.."
npx --no-install esbuild test/telemetry/fake-game.ts --bundle --platform=node --format=esm --packages=external --outfile="$here/.out/fake-game.mjs" --log-level=warning
unshare -r -n -m sh -c "ip link set lo up
  ip link add d0 type dummy && ip addr add 10.99.0.1/24 dev d0 && ip link set d0 up && ip route add default via 10.99.0.2
  mount --bind '$here/hosts' /etc/hosts
  xvfb-run -a -s '-screen 0 1920x1080x24' node '$here/proof.mjs' '$app' '$cert' '$key'"
