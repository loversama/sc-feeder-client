/**
 * Reads the game's own position text (`r_DisplayInfo 2`, top right) from a small picture of that corner. The text is
 * one fixed-width font, right-aligned, so each cell is matched against that font's glyphs: no OCR library. Pure.
 * The picture is only read here: it is never stored or sent.
 */
import { GLYPHS, SMALL } from './hud-glyphs';

/** `data`: one byte per pixel, the smallest of red, green and blue (white text stays, coloured scenery darkens). */
export type Picture = { width: number; height: number; data: Uint8Array };
/** Height of a capital and the step from one character to the next, pixels. */
export type Cells = { cap: number; advance: number };
/** What was found last time: the size, and the rows that held what is needed (read straight, without searching). */
export type Known = Cells & { tops?: [top: number, bottom: number][] };
type Vec = { x: number; y: number; z: number };
/** `root`: the system's frame. `zones`: the other places printed with a position, each in its own frame (metres). */
export type Hud = { root: Vec | null; zones: Vec[]; camDir: [number, number, number] | null; lines: string[]; cells: Known | null };

/** A cell this unlike every glyph is not read. */
const MIN_SCORE = 0.55;
/** Rows are found in this much of the right side, where only they are; further left other things of the game show. */
const EDGE = 300;
/** This much without ink, in row heights, ends a row on the left: the widest gap inside one is two spaces. */
const GAP = 3;
/** Brighter than its neighbourhood by this much: ink. */
const INK = 45;

type Template = { char: string; pixels: Float32Array };
type Set = { width: number; height: number; /** as the glyphs sit, then each nudged by parts of a pixel */ plain: Template[]; nudged: Template[][] };
const cache = new Map<string, Set>();

/** Mean 0, length 1; false for a flat patch, which looks like nothing. */
function normalise(p: Float32Array): boolean {
  let mean = 0;
  for (const v of p) mean += v;
  mean /= p.length;
  let sum = 0;
  for (let i = 0; i < p.length; i++) sum += (p[i] -= mean) ** 2;
  if (sum < 1e-6) return false;
  const k = 1 / Math.sqrt(sum);
  for (let i = 0; i < p.length; i++) p[i] *= k;
  return true;
}

/** A glyph is this wide for its capital height (the font's own shape; the game may set them further apart). */
const ASPECT = 0.826;
const bytes = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

function templatesFor(cells: Cells): Set {
  const width = Math.round(cells.advance), height = Math.round((cells.cap * GLYPHS.height) / GLYPHS.cap);
  const key = `${cells.cap}x${cells.advance}`;
  let found = cache.get(key);
  if (found) return found;
  /** A master glyph at this size, moved `ox`, `oy` pixels: each target pixel is the average of what it covers. */
  const draw = (master: Uint8Array, mw: number, mh: number, sx: number, sy: number, n: number, ox: number, oy: number) => {
    const pixels = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      const y0 = (y - oy) * sy, y1 = y0 + sy;
      for (let x = 0; x < width; x++) {
        const x0 = (x - ox) * sx, x1 = x0 + sx;
        let sum = 0;
        for (let my = Math.max(0, Math.floor(y0)); my < Math.min(mh, y1); my++) {
          const wy = Math.min(my + 1, y1) - Math.max(my, y0);
          for (let mx = Math.max(0, Math.floor(x0)); mx < Math.min(mw, x1); mx++) sum += wy * (Math.min(mx + 1, x1) - Math.max(mx, x0)) * master[n * mw * mh + my * mw + mx];
        }
        pixels[y * width + x] = sum / (sx * sy);
      }
    }
    normalise(pixels);
    return pixels;
  };
  const chars = [...GLYPHS.chars];
  const big = bytes(GLYPHS.data);
  const own = cells.cap * ASPECT; // the glyph's own width at this height
  const sx = GLYPHS.width / own, sy = GLYPHS.cap / cells.cap;
  const centred = (cells.advance - own) / 2;
  const small = SMALL.filter((s) => Math.abs(s.cap - cells.cap) <= 0.5).map((s) => ({ ...s, pixels: bytes(s.data) }));
  found = {
    width, height,
    plain: chars.map((char, n) => ({ char, pixels: draw(big, GLYPHS.width, GLYPHS.height, sx, sy, n, centred, 0) })),
    nudged: chars.map((char, n) => [
      ...[-0.5, -0.25, 0, 0.25, 0.5].flatMap((ox) => [-0.5, 0, 0.5].map((oy) => ({ char, pixels: draw(big, GLYPHS.width, GLYPHS.height, sx, sy, n, centred + ox, oy) }))),
      ...small.flatMap((s) => [-1, 0, 1, 2].flatMap((ox) => [-1, 0, 1].map((oy) => ({ char, pixels: draw(s.pixels, s.width, s.height, 1, 1, n, Math.floor((cells.advance - s.width) / 2) + ox, oy) })))),
    ]),
  };
  cache.set(key, found);
  return found;
}

const likeness = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/** 1 where a pixel stands out from its left and right neighbourhood; `from`..`to`: only those rows. */
function inkMap({ width, height, data }: Picture, ink = new Uint8Array(width * height), from = 0, to = height): Uint8Array {
  const sum = new Float64Array(width + 1);
  for (let y = from; y < Math.min(to, height); y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) sum[x + 1] = sum[x] + data[row + x];
    for (let x = 0; x < width; x++) {
      const a = Math.max(0, x - 12), b = Math.min(width, x + 13);
      if (data[row + x] - (sum[b] - sum[a]) / (b - a) > INK) ink[row + x] = 1;
    }
  }
  return ink;
}

type Band = { top: number; bottom: number; left: number; right: number };

/** The rows of text: runs of pixel rows with ink. */
function bands(ink: Uint8Array, width: number, height: number): Band[] {
  const out: Band[] = [];
  let open: Band | null = null;
  for (let y = 0; y <= height; y++) {
    let count = 0, left = width, right = 0;
    if (y < height) {
      for (let x = 0; x < width; x++) {
        if (!ink[y * width + x]) continue;
        count++;
        if (x < left) left = x;
        right = x;
      }
    }
    if (count >= 3) {
      if (!open) open = { top: y, bottom: y + 1, left, right };
      else (open.bottom = y + 1), (open.left = Math.min(open.left, left)), (open.right = Math.max(open.right, right));
    } else if (open) {
      if (open.bottom - open.top >= 6 && open.bottom - open.top <= 40) out.push(open);
      open = null;
    }
  }
  return out;
}

/**
 * The game's block is right-aligned: only rows that end where others end can be it. Scenery rarely has three such
 * rows, so a picture without the text is let go here, before anything costly.
 */
function block(rows: Band[]): Band[] {
  let best: Band[] = [];
  for (const row of rows) {
    const same = rows.filter((r) => Math.abs(r.right - row.right) <= 6);
    if (same.length > best.length) best = same;
  }
  return best.length >= 3 ? best : [];
}

/** Where a row that ends at `right` begins: leftwards until a gap. */
function leftEnd(ink: Uint8Array, width: number, top: number, bottom: number, right: number): number {
  let left = right;
  for (let x = right, gap = 0, most = Math.max(24, GAP * (bottom - top)); x >= 0 && gap <= most; x--, gap++) {
    for (let y = top; y < bottom; y++) {
      if (!ink[y * width + x]) continue;
      left = x;
      gap = 0;
      break;
    }
  }
  return left;
}

/** The block's rows: found by their right ends, each then followed to the left on its own. */
function textRows(ink: Uint8Array, width: number, height: number): Band[] {
  const edge = Math.min(EDGE, width), side = new Uint8Array(edge * height);
  for (let y = 0; y < height; y++) side.set(ink.subarray((y + 1) * width - edge, (y + 1) * width), y * edge);
  return block(bands(side, edge, height)).map((b) => {
    const right = b.right + width - edge;
    return { top: b.top, bottom: b.bottom, right, left: leftEnd(ink, width, b.top, b.bottom, right) };
  });
}

/** One row as text. `score`: how many of its cells look nearly exactly like a glyph, and how closely. */
function readLine(pic: Picture, band: Band, cells: Cells): { text: string; score: number } {
  const set = templatesFor(cells);
  const { width: tw, height: th } = set;
  const x0 = Math.max(0, band.left - Math.ceil(cells.advance)), x1 = Math.min(pic.width, band.right + Math.ceil(cells.advance) + 1);
  const w = x1 - x0;
  if (w < cells.advance) return { text: '', score: 0 };
  // as coverage: 0 at the row's background (block by block, the sky changes along a line), 1 at white.
  // Two rows more above and below than a cell needs, for the glyphs that sit higher or lower than the row's ink says
  const top = band.top - 2, rows = th + 5;
  const cover = new Float32Array(w * rows);
  for (let bx = 0; bx < w; bx += 48) {
    const end = Math.min(w, bx + 48), seen: number[] = [];
    for (let y = band.top; y < Math.min(pic.height, band.top + cells.cap); y++) for (let x = bx; x < end; x++) seen.push(pic.data[y * pic.width + x0 + x]);
    seen.sort((a, b) => a - b);
    const bg = seen[Math.floor(seen.length * 0.55)] ?? 0;
    for (let y = 0; y < rows; y++) {
      if (top + y < 0 || top + y >= pic.height) continue;
      for (let x = bx; x < end; x++) cover[y * w + x] = Math.max(0, pic.data[(top + y) * pic.width + x0 + x] - bg) / Math.max(40, 255 - bg);
    }
  }
  const column = new Float32Array(w);
  for (let y = 2; y < 2 + Math.round(cells.cap); y++) for (let x = 0; x < w; x++) column[x] += cover[y * w + x];
  // where the cell borders fall: there the columns are darkest
  const end = band.right - x0 + 1;
  let phase = 0, least = Infinity;
  for (let o = 0; o < cells.advance / 2; o += 0.25) {
    let on = 0, n = 0;
    for (let at = end + o; at >= 0; at -= cells.advance, n++) on += column[Math.min(w - 1, Math.round(at))] ?? 0;
    if (n && on / n < least) (least = on / n), (phase = o);
  }
  const patch = new Float32Array(tw * th);
  const cut = (at: number, dy: number) => {
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) patch[y * tw + x] = at + x >= 0 && at + x < w ? cover[(y + 2 + dy) * w + at + x] : 0;
    return normalise(patch);
  };
  const places: number[] = [];
  for (let right = end + phase; right - cells.advance > -cells.advance / 2; right -= cells.advance) places.push(Math.round(right - cells.advance));
  // the whole row sits at one height: taken from a handful of its characters
  const sample = places.filter((at) => {
    let ink = 0;
    for (let x = Math.max(0, at); x < Math.min(w, at + tw); x++) ink += column[x];
    return ink >= cells.cap * 0.5;
  }).slice(0, 8);
  let height = 0, best = -Infinity;
  for (const dy of [-1, 0, 1, 2]) {
    let sum = 0;
    for (const at of sample) if (cut(at, dy)) sum += Math.max(...set.plain.map((t) => likeness(patch, t.pixels)));
    if (sum > best) (best = sum), (height = dy);
  }
  const inked = places.map((at) => {
    let ink = 0;
    // down to the baseline and a little below, wherever the row sits: a point is all at the bottom
    for (let x = Math.max(0, at); x < Math.min(w, at + tw); x++) for (let y = 2 + height; y < Math.min(rows, 2 + height + Math.round(cells.cap) + 1); y++) ink += cover[y * w + x];
    return ink >= cells.cap * 0.1;
  });
  /** The likeliest glyph of one cell: the few likeliest as they sit, then those few nudged about until one fits. */
  const hot: number[] = [];
  const match = (at: number): [char: string, score: number] => {
    let score = -1, char = '?';
    // a row shares its sub-pixel position: the placements that fitted last, against every glyph, settle most cells
    for (const code of hot) {
      const dx = (code % 3) - 1, k = Math.floor(code / 3);
      if (!cut(at + dx, height)) continue;
      for (const variants of set.nudged) {
        const t = variants[k];
        const s = likeness(patch, t.pixels);
        if (s > score) (score = s), (char = t.char);
      }
      if (score > 0.955) return [char, score];
    }
    // otherwise: a glyph may sit a pixel or two either side of its cell, so rank them wherever they fit best
    const likely = new Float64Array(set.plain.length).fill(-1);
    for (const dx of [0, -1, 1]) if (cut(at + dx, height)) for (let n = 0; n < likely.length; n++) likely[n] = Math.max(likely[n], likeness(patch, set.plain[n].pixels));
    const order = [...likely.keys()].sort((a, b) => likely[b] - likely[a]);
    // the runners-up only while they are near the best
    const ranked = order.slice(0, 4).filter((n) => likely[n] > likely[order[0]] - 0.2);
    let found = -1;
    for (const dx of [0, -1, 1]) {
      if (!cut(at + dx, height)) continue;
      for (const n of ranked) {
        for (let k = 0; k < set.nudged[n].length; k++) {
          const s = likeness(patch, set.nudged[n][k].pixels);
          if (s > score) (score = s), (char = set.nudged[n][k].char), (found = k * 3 + dx + 1);
        }
      }
      if (score > 0.95) break;
    }
    if (found >= 0 && !hot.includes(found)) (hot.unshift(found), hot.length > 4 && hot.pop());
    return [score >= MIN_SCORE ? char : '?', score];
  };
  const chars: string[] = [];
  let total = 0, read = 0;
  for (let i = 0; i < places.length; i++) {
    if (!inked[i]) {
      chars.push(' ');
      continue;
    }
    const [char, score] = match(places[i]);
    chars.push(char);
    total += Math.max(0, score - 0.85);
    read++;
  }
  return { text: chars.reverse().join('').trim(), score: read ? total / read : 0 };
}

/** The step from one character to the next: the period in the columns of a row (the font is fixed width). */
function pitch(ink: Uint8Array, width: number, rows: Band[]): number | null {
  const long = rows.map((b) => ({ ...b, left: Math.max(b.left, b.right - EDGE) })).sort((a, b) => b.right - b.left - (a.right - a.left)).slice(0, 3);
  const columns = long.map((b) => {
    const c = new Float32Array(b.right - b.left + 1);
    for (let y = b.top; y < b.bottom; y++) for (let x = b.left; x <= b.right; x++) c[x - b.left] += ink[y * width + x];
    return c;
  });
  const h = long.reduce((m, b) => Math.max(m, b.bottom - b.top), 0);
  let best: number | null = null, top = 0;
  // the gap between two glyphs repeats at the advance; a single glyph's strokes repeat faster, so start above half a row
  for (let a = Math.max(4, h * 0.55); a <= h * 1.15; a += 0.01) {
    let sum = 0;
    for (const c of columns) {
      let re = 0, im = 0, total = 0;
      for (let x = 0; x < c.length; x++) (re += c[x] * Math.cos((2 * Math.PI * x) / a)), (im += c[x] * Math.sin((2 * Math.PI * x) / a)), (total += c[x]);
      if (total) sum += Math.hypot(re, im) / total;
    }
    if (sum > top) (top = sum), (best = a);
  }
  return best;
}

/** The size on screen depends on the player's resolution: the advance from the rows, the height the one that reads best. */
function measure(pic: Picture, ink: Uint8Array, rows: Band[]): Cells | null {
  const advance = pitch(ink, pic.width, rows);
  if (!advance) return null;
  const long = [...rows].sort((a, b) => b.right - b.left - (a.right - a.left)).slice(0, 2);
  let best: Cells | null = null, top = 0.02;
  // as high as the font's own shape says, or lower: the game sets 8 px capitals 8 px apart
  for (const ratio of [1, 1.08, 1.15, 1.21, 1.27]) {
    const cells = { cap: Math.round(advance * ratio * 4) / 4, advance };
    const score = long.reduce((sum, band) => sum + readLine(pic, band, cells).score, 0) / long.length;
    if (score > top) (top = score), (best = cells);
  }
  return best;
}

// labels are matched loosely (a letter may be misread: R as F, C as l, Z as 2 at large sizes), numbers exactly: a number with a doubtful digit is no number.
// The one exception is O for 0: the two look alike and a number has no O. A unit is two characters for km, one for m.
const NUM = '(-?[0-9O]+\\.[0-9O]+)([a-z?]{1,2})';
const ZONE = new RegExp(`[Z2]\\S{1,4}\\s*(.*?)\\s*P[o0]s[:;.?]{0,2}\\s*${NUM}\\s+${NUM}\\s+${NUM}`);
/** The rows that give the position in the system's own frame. */
const SYSTEM = /[o0][l1i]ar|[RF][ro0][o0]t/;
/** Large frames of their own that are neither a planet's nor the system's: nothing is read from them. */
const OTHER_FRAME = /[s5]e[co0]t[o0]r|[l1i]uster/i;
const CAM_DIR = /(?:C\S|la)\S{3,4}:\s*(-?[0-9O]{1,3})\s+(-?[0-9O]{1,3})\s+(-?[0-9O]{1,3})/;
const number = (t: string) => Number(t.replace(/O/g, '0'));

export function parseHud(lines: string[]): Pick<Hud, 'root' | 'zones' | 'camDir'> {
  const out: Pick<Hud, 'root' | 'zones' | 'camDir'> = { root: null, zones: [], camDir: null };
  for (const line of lines) {
    const z = ZONE.exec(line), d = CAM_DIR.exec(line);
    if (z) {
      const [x, y, height] = [2, 4, 6].map((i) => number(z[i]) * (z[i + 1].length === 2 ? 1000 : 1));
      const p = { x, y, z: height };
      if (SYSTEM.test(z[1])) out.root ??= p;
      else if (!OTHER_FRAME.test(z[1])) out.zones.push(p);
    }
    if (d) out.camDir = [number(d[1]), number(d[2]), number(d[3])];
  }
  return out;
}

/** The rows last read, to know an unchanged one. Held in memory only, like the picture itself. */
const seen = new Map<string, { pixels: Uint8Array; text: string }>();

/** The last reading's rows, read straight: where each now starts and ends is all that is looked for. */
function straight(pic: Picture, known: Known): Hud | null {
  if (!known.tops?.length) return null;
  const ink = new Uint8Array(pic.width * pic.height);
  const lines = known.tops.map(([top, bottom]) => {
    inkMap(pic, ink, top, bottom);
    const end = Math.min(bottom, pic.height);
    let right = -1;
    for (let y = top; y < end; y++) for (let x = pic.width - 1; x > right; x--) if (ink[y * pic.width + x]) right = x;
    if (right < 0) return '';
    const left = leftEnd(ink, pic.width, top, end, right);
    const pixels = pic.data.subarray(Math.max(0, top - 2) * pic.width, Math.min(pic.height, bottom + 4) * pic.width);
    const key = `${pic.width}:${top}`, before = seen.get(key);
    if (before && before.pixels.length === pixels.length && before.pixels.every((v, i) => v === pixels[i])) return before.text;
    const text = readLine(pic, { top, bottom, left, right }, known).text;
    seen.set(key, { pixels: pixels.slice(), text });
    return text;
  });
  return { ...parseHud(lines), lines, cells: known };
}

/** `known`: what the last reading found; it is tried first, and everything is searched when it does not read. */
export function readHud(pic: Picture, known: Known | null = null): Hud {
  const none: Hud = { root: null, zones: [], camDir: null, lines: [], cells: null };
  if (known) {
    const hud = straight(pic, known);
    if (hud?.root) return hud;
  }
  const ink = inkMap(pic);
  const rows = textRows(ink, pic.width, pic.height);
  if (!rows.length) return none;
  const attempt = (cells: Cells): Hud => {
    const lines: string[] = [], tops: [number, number][] = [];
    for (const band of rows) {
      const text = readLine(pic, band, cells).text;
      if (!text) continue;
      lines.push(text);
      // the rows with a position or the camera's direction are all the next reading looks at (processor)
      const has = parseHud([text]);
      // of the places only the large ones: a planet's row is tens of kilometres from its centre or more
      if (has.root || has.camDir || has.zones.some((z) => Math.hypot(z.x, z.y, z.z) > 50_000)) tops.push([band.top, band.bottom]);
    }
    return { ...parseHud(lines), lines, cells: { cap: cells.cap, advance: cells.advance, tops } };
  };
  // the size is known: searching the rows again is enough, measuring it anew is costly (the caller lets `known` go)
  if (known) return attempt(known);
  const cells = measure(pic, ink, rows);
  return cells ? attempt(cells) : none;
}
