"""Slim the website's ship top-view list to {class: url} for the desktop app. The pictures are the copies on our site.
usage: python3 -I overlay-topviews-slim.py <web data/fleetyards-topviews.json> <old out.json> <out.json>
A class the website does not list stays as the old list had it, or takes our copy of the same ship (hm6_ names)."""
import json
import sys

SITE = 'https://voidlog.gg'
d = json.load(open(sys.argv[1]))
old = json.load(open(sys.argv[2]))['ships']
out = {k: SITE + v['topView'] for k, v in d['ships'].items() if v.get('topView')}
for k, url in old.items():
    if k not in out:
        out[k] = out.get(k.replace('_hm6_', '_'), url)
with open(sys.argv[3], 'w') as f:
    json.dump({'source': d['source'], 'fetchedAt': d['fetchedAt'], 'ships': dict(sorted(out.items()))}, f, separators=(',', ':'))
print(len(out), 'ships, not on our site:', [k for k, v in out.items() if not v.startswith(SITE)])
