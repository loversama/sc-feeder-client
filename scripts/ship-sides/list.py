"""The list the app ships with: python3 list.py <sides.json> <png dir> <webp dir> <ship-sides.json>. Needs Pillow.
[hash of the picture, w, h] and, where a short leg reaches the ground, the rear and front foot: along the length and up, in %."""
import hashlib, io, json, os, re, sys
from PIL import Image
# Ships that fold, turn or stand up for landing (public wiki pages, ship guides and the makers' own words, December 2026), and
# those nobody describes. The models are one rigid piece in flight shape, so these get the app's plain mark.
SHAPE = re.compile(r'''^(misc_reliant|xian_scout|xnaa_|gama_|vncl_|drak_(corsair|clipper|pitbull)|rsi_(scorpius|skylark)|krig_s65
  |espr_|mrai_guardian|misc_(fury|hull_a)|banu_|cnou_mustang|anvl_(arrow|hawk|hornet)|aegs_(eclipse|retaliator))''', re.X)
# the same list as GROUND in shared/telemetry/ship-side.ts
GROUND = re.compile(re.search(r'GROUND = /(.*)/;', open(os.path.join(os.path.dirname(__file__), '../../shared/telemetry/ship-side.ts')).read())[1])
src, png, webp, out = sys.argv[1:5]
d = json.load(open(src)); o = {}; total = 0
os.makedirs(webp, exist_ok=True)
for k, v in sorted(d.items()):
    if SHAPE.match(k) or GROUND.match(k): continue
    u, feet = v['under'], []
    for lim in (.02, .035, .05):  # leg length as a part of the ship's length: no stilts
        ok = [i for i in range(2, 19) if u[i] * v['h'] / v['w'] <= lim]
        if ok and ok[-1] - ok[0] >= 6:
            feet = [n for i in (ok[0], ok[-1]) for n in (i * 5, round(u[i] * 100))]
            break
    b = io.BytesIO()
    Image.open(os.path.join(png, k + '.png')).convert('RGBA').save(b, 'WEBP', quality=82, alpha_quality=90, method=6)
    tag = hashlib.sha256(b.getvalue()).hexdigest()[:8]  # in the name, so a picture can be kept for a year
    o[k] = [tag, v['w'], v['h'], *feet]
    open(os.path.join(webp, f'{k}.{tag}.webp'), 'wb').write(b.getvalue())
    total += len(b.getvalue())
json.dump(o, open(out, 'w'), separators=(',', ':'))
print(len(o), 'ships of', len(d), ',' , total, 'bytes;', 'no feet:', ' '.join(k for k, x in o.items() if len(x) == 3))
