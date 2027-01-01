"""The bench's own letters: DejaVu Sans Mono coverage maps, drawn by another route than the reader's templates
(real size, four places between two pixels). Writes .out/atlas.json. Run: python3 test/hud-bench/atlas.py"""
import base64
import json
import math
import os

from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
# step from one character to the next, pixels: 1080p (text scaled down), 1440p as seen, 4K scaled, 4K with large text
ADVANCES = [6.6, 7.5, 11.25, 15.0]
BIG = 8

out = {}
for adv in ADVANCES:
    px = adv / 0.60205
    for style in ('soft', 'hinted'):
        w, h = math.ceil(adv) + 3, math.ceil(px * 1.35)
        glyphs = []
        for sub in range(4):
            data = bytearray()
            for code in range(32, 127):
                if style == 'soft':
                    font = ImageFont.truetype(FONT, round(px * BIG))
                    im = Image.new('L', (w * BIG, h * BIG), 0)
                    ImageDraw.Draw(im).text(((1 + sub / 4) * BIG, 0), chr(code), font=font, fill=255)
                    im = im.resize((w, h), Image.BOX)
                else:
                    font = ImageFont.truetype(FONT, round(px))
                    im = Image.new('L', (w * 4, h), 0)
                    big = Image.new('L', (w, h), 0)
                    ImageDraw.Draw(big).text((1, 0), chr(code), font=font, fill=255)
                    im = big if sub == 0 else big.transform((w, h), Image.AFFINE, (1, 0, -sub / 4, 0, 1, 0), Image.BILINEAR)
                data += im.tobytes()
            glyphs.append(base64.b64encode(bytes(data)).decode())
        out[f'{adv}:{style}'] = {'adv': adv, 'px': px, 'w': w, 'h': h, 'glyphs': glyphs}

here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(os.path.join(here, '.out'), exist_ok=True)
with open(os.path.join(here, '.out', 'atlas.json'), 'w') as f:
    json.dump(out, f)
