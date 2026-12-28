"""Lays the captured windows over a drawn scene (snow for names on arrival, space for a jump). compose.py <dir> <tag>"""
import json, random, sys
from PIL import Image, ImageDraw

folder, tag = sys.argv[1], sys.argv[2]
for name, shot in json.load(open(f'{folder}/layers.json')).items():
    w, h = shot['width'], shot['height']
    scene = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(scene)
    space = name.startswith('jump')
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=(int(4 + 18 * t), int(6 + 24 * t), int(14 + 40 * t), 255) if space else (int(150 + 95 * t), int(180 + 60 * t), int(208 + 40 * t), 255))
    random.seed(7)
    if space:
        for _ in range(600):
            x, y = random.randrange(w), random.randrange(h)
            d.point((x, y), fill=(220, 225, 235, 255))
    else:
        d.polygon([(0, h)] + [(x, h * (0.6 + 0.12 * random.random())) for x in range(0, w + 80, 80)] + [(w, h)], fill=(196, 208, 222, 255))
    for layer in shot['layers']:
        top = Image.open(f"{folder}/{layer['file']}").convert('RGBA')
        scene.alpha_composite(top, (layer['x'], layer['y']))
    scene.convert('RGB').save(f'{folder}/{tag}-{name}.png')
