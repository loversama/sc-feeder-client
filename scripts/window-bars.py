"""Top strip of every window shot, one under the other, labelled: window-bars.py <dir> [height]"""
import sys, os
from PIL import Image, ImageDraw
d = sys.argv[1]; h = int(sys.argv[2]) if len(sys.argv) > 2 else 72
names = ['feed', 'main', 'telemetry-popout', 'map-popout', 'settings-sharing', 'event-details']
shots = [(n, Image.open(os.path.join(d, n + '.png')).convert('RGB')) for n in names if os.path.exists(os.path.join(d, n + '.png'))]
w = max(i.width for _, i in shots)
c = Image.new('RGB', (w, len(shots) * (h + 22)), (40, 40, 48))
dr = ImageDraw.Draw(c)
for k, (n, i) in enumerate(shots):
    y = k * (h + 22)
    dr.text((6, y + 5), n, fill=(230, 230, 236))
    c.paste(i.crop((0, 0, i.width, h)), (0, y + 22))
c.save(os.path.join(d, 'bars.png')); print(c.size)
