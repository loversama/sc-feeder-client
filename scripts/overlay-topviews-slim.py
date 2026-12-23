"""The ships our website has a top view of, as the list the desktop app ships with.
usage: python3 -I overlay-topviews-slim.py <web data/fleetyards-topviews.json> <out.json>"""
import json
import sys

d = json.load(open(sys.argv[1]))
ships = sorted(k for k, v in d['ships'].items() if v.get('topView') == f'/images/ships/top/{k}.webp')
assert len(ships) == len(d['ships']), 'a picture is not named after its class'
with open(sys.argv[2], 'w') as f:
    json.dump({'source': d['source'], 'fetchedAt': d['fetchedAt'], 'ships': ships}, f, separators=(',', ':'))
print(len(ships))
