"""Puts the website view under the main window's bar, and the feed window next to it: compose-main-shots.py <dir>"""
import json, sys, glob, os
from PIL import Image, ImageDraw
d = sys.argv[1]
feed = Image.open(os.path.join(d, 'feed.png')).convert('RGB')
for meta in sorted(glob.glob(os.path.join(d, 'main-*.json'))):
    name = os.path.basename(meta)[:-5]
    top = round(json.load(open(meta))['top'])
    bar = Image.open(os.path.join(d, f'{name}-bar.png')).convert('RGB')
    site_file = os.path.join(d, f'{name}-site.png')
    if os.path.exists(site_file):
        site = Image.open(site_file).convert('RGB')
        bar.paste(site.crop((0, 0, bar.width, bar.height - top)), (0, top))
    bar.save(os.path.join(d, f'{name}.png'))
    h = max(bar.height, feed.height)
    f = feed.resize((round(feed.width * bar.height / feed.height), bar.height)) if feed.height > bar.height else feed
    c = Image.new('RGB', (f.width + bar.width + 24, bar.height + 32), (40, 40, 48))
    ImageDraw.Draw(c).text((8, 10), 'Feed window', fill=(230, 230, 236))
    ImageDraw.Draw(c).text((f.width + 32, 10), f'Main window: {name[5:]}', fill=(230, 230, 236))
    c.paste(f, (0, 32)); c.paste(bar, (f.width + 24, 32))
    c.save(os.path.join(d, f'side-by-side-{name[5:]}.png'))
    print(name, bar.size)
