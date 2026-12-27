"""Writes shared/location/hud-glyphs.ts: the glyphs the position reader matches against (run once, by hand).

Source font: DejaVu Sans Mono (Bitstream Vera shapes, free to redistribute), the family the game prints its
r_DisplayInfo text in. Each glyph is one cell: the advance wide, cap top to below the baseline high.
"""
import base64
import os

from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
CHARS = '0123456789.-:_kmZoneRotPsCamDirPlanetuvdElhFOV'
W, H, CAP = 16, 28, 20  # master cell, and how many of its rows a capital fills

font = ImageFont.truetype(FONT, 110)
left, top, right, bottom = font.getbbox('0')
cap = bottom - top
adv = font.getlength('0')
cell_h = round(cap * H / CAP)
chars = ''.join(dict.fromkeys(CHARS))
data = bytearray()
for c in chars:
    im = Image.new('L', (round(adv), cell_h), 0)
    ImageDraw.Draw(im).text((0, -top), c, font=font, fill=255)
    data += im.resize((W, H), Image.LANCZOS).tobytes()
out = os.path.join(os.path.dirname(__file__), '..', 'shared', 'location', 'hud-glyphs.ts')
with open(out, 'w', newline='\n') as f:
    f.write('/** Made by scripts/hud-glyphs.py from DejaVu Sans Mono (Bitstream Vera licence). Do not edit by hand. */\n')
    f.write(f"export const GLYPHS = {{ chars: '{chars}', width: {W}, height: {H}, cap: {CAP},\n")
    f.write(f"  data: '{base64.b64encode(bytes(data)).decode()}' }};\n")
    # the same glyphs hinted at the small sizes of real screens, where a shrunk master is too soft to tell 0, 6 and 8 apart
    f.write('export const SMALL: { cap: number; width: number; height: number; data: string }[] = [\n')
    for px in (11, 12, 13, 14, 15):
        small = ImageFont.truetype(FONT, px)
        l, t, r, b = small.getbbox('0')
        sw, sh = round(small.getlength('0')), round((b - t) * H / CAP)
        d = bytearray()
        for c in chars:
            im = Image.new('L', (sw, sh), 0)
            ImageDraw.Draw(im).text((0, -t), c, font=small, fill=255)
            d += im.tobytes()
        f.write(f"  {{ cap: {b - t}, width: {sw}, height: {sh}, data: '{base64.b64encode(bytes(d)).decode()}' }},\n")
    f.write('];\n')

# the test pictures: the same text drawn by another route (the font at its real size, on uneven backgrounds)
LINES = [
    'Zone: SolarSystem_871500387367 Pos: 22487898.6236km 37081092.2270km -4126.10m',
    'Zone: Root Pos: 22487898.6236km 37081092.2270km -4126.10m',
    'CamDir:  81  50  -21  FOV: 63',
    'CamPos Planet Zone: -75099.154349 190503.400012 -5.250000',
    'Radius: 213000.000000 ElevationUnderCam: 120.500000 Altitude 13.710187',
]


def picture(px, bg, seed, step=None):
    """Right-aligned white rows with a dark shadow, as the game draws them; `bg`: (from, to) grey of the sky behind."""
    f = ImageFont.truetype(FONT, px)
    w = int(f.getlength('x' * 84))
    pitch = round(px * 1.25)
    im = Image.new('L', (w, pitch * len(LINES) + 12), 0)
    for x in range(w):
        im.paste(round(bg[0] + (bg[1] - bg[0]) * x / w), (x, 0, x + 1, im.height))
    noise = Image.effect_noise(im.size, 18).point(lambda v: v - 128 + 128)
    im = Image.blend(im, Image.composite(noise, im, Image.new('L', im.size, 40)), 0.5) if seed else im
    d = ImageDraw.Draw(im)
    for i, line in enumerate(LINES):
        adv = step or f.getlength('0')
        x = w - 4 - adv * len(line)
        for k, c in enumerate(line):
            d.text((round(x + k * adv) + 1, 7 + i * pitch), c, font=f, fill=0)
            d.text((round(x + k * adv), 6 + i * pitch), c, font=f, fill=235)
    return im


fx = os.path.join(os.path.dirname(__file__), '..', 'test', 'location', 'hud-pictures.json')
import json
import zlib

pics = []
# 'game': what sc-nav found on real screens, 11 px glyphs set 8 px apart
for name, px, bg, seed, *step in [('game', 11, (15, 60), 0, 8), ('dark', 13, (10, 30), 0), ('dusk', 13, (40, 130), 1), ('large', 20, (20, 60), 0), ('glare', 13, (232, 245), 0)]:
    im = picture(px, bg, seed, *step)
    pics.append({'name': name, 'width': im.width, 'height': im.height, 'gray': base64.b64encode(zlib.compress(im.tobytes(), 9)).decode()})
json.dump({'lines': LINES, 'pictures': pics}, open(fx, 'w'))
print(len(data), 'glyph bytes;', os.path.getsize(fx), 'fixture bytes')
