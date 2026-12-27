"""Gives the ten digits (and nothing else) of a theme face one width, so values don't jump. Needs fontTools and brotli.
   even-digits.py in.ttf out.woff2 : reads the full font, keeps Latin, centres every digit in the widest one's width."""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
o = subset.Options(); o.layout_features = ['ccmp', 'locl', 'mark']; o.flavor = 'woff2'
s = subset.Subsetter(o)
s.populate(unicodes=[*range(0x20, 0x250), *range(0x2010, 0x2027), 0x2030, 0x2032, 0x2033, 0x20AC, *range(0x2190, 0x2194), 0x2212])
s.subset(f)
cmap, hmtx, glyf = f.getBestCmap(), f['hmtx'], f['glyf']
names = [cmap[ord(c)] for c in '0123456789']
wide = max(hmtx[n][0] for n in names)
for n in names:
    width, left = hmtx[n]
    glyf[n].coordinates.translate(((wide - width) // 2, 0)); glyf[n].recalcBounds(glyf)
    hmtx[n] = (wide, left + (wide - width) // 2)
f.flavor = 'woff2'; f.save(sys.argv[2])
