"""The list the app ships with: python3 list.py <sides.json> <png dir> <webp dir> <ship-sides.json>. Needs Pillow.
[w, h] and, where a short leg reaches the ground, the rear and front foot: along the length and up, in %."""
import json, os, sys
from PIL import Image
src, png, webp, out = sys.argv[1:5]
d = json.load(open(src)); o = {}; total = 0
os.makedirs(webp, exist_ok=True)
for k, v in sorted(d.items()):
    u, feet = v['under'], []
    for lim in (.02, .035, .05):  # leg length as a part of the ship's length: no stilts
        ok = [i for i in range(2, 19) if u[i] * v['h'] / v['w'] <= lim]
        if ok and ok[-1] - ok[0] >= 6:
            feet = [n for i in (ok[0], ok[-1]) for n in (i * 5, round(u[i] * 100))]
            break
    o[k] = [v['w'], v['h'], *feet]
    f = os.path.join(webp, k + '.webp')
    Image.open(os.path.join(png, k + '.png')).convert('RGBA').save(f, quality=82, alpha_quality=90, method=6)
    total += os.path.getsize(f)
json.dump(o, open(out, 'w'), separators=(',', ':'))
print(len(o), 'ships,', total, 'bytes;', 'no feet:', ' '.join(k for k, x in o.items() if len(x) == 2))
