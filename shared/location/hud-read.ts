/**
 * Reads the game's own position text (`r_DisplayInfo 2`, top right) from a small picture of that corner. The text is
 * one fixed-width font, right-aligned, so each cell is matched against that font's glyphs: no OCR library. Pure.
 * The picture is only read here: it is never stored or sent.
 */
import type { Loose } from './hud-fill';
import { GLYPHS, SMALL } from './hud-glyphs';

/** `data`: one byte per pixel, the smallest of red, green and blue (white text stays, coloured scenery darkens). */
export type Picture = { width: number; height: number; data: Uint8Array };
/** Height of a capital and the step from one character to the next, pixels. */
export type Cells = { cap: number; advance: number };
/** What was found last time: the size, and the rows that held what is needed (read straight, without searching). */
/** What a known row held: the system's position or a planet's. */
export type Holds = 'system' | 'planet';
export type Known = Cells & {
  tops?: [top: number, bottom: number, right: number, holds?: Holds][];
  /** From one row to the next, pixels. */
  pitch?: number;
  /** Only the known rows are read: nothing is searched for (processor, while the text can not be read for a moment). */
  only?: boolean;
};
type Vec = { x: number; y: number; z: number };
/**
 * `root`: the system's frame. `sure`: the game prints it twice, and both rows were read whole and say the same.
 * `zones`: the other places printed with a position, each in its own frame (metres).
 */
export type Hud = { loose?: Loose; root: Vec | null; sure: boolean; zones: Vec[]; camDir: [number, number, number] | null; lines: string[]; cells: Known | null };

/** A cell this unlike every glyph is not read. */
const MIN_SCORE = 0.55;
/** Rows are found in this much of the right side, where only they are; further left other things of the game show. */
const EDGE = 300;
/** This much without ink, in row heights, ends a row on the left: the widest gap inside one is two spaces. */
const GAP = 3;
/** Brighter than its neighbourhood by this much: ink. */
const INK = 45;
/** Brighter than the pixel down and right of it (where its shadow falls) by this much: ink, on a bright background. */
const SHADOW_INK = 55;
/**
 * How strongly the text's dark shadow counts against its white, by how bright the row's background is: over dark space
 * the shadow is invisible, over snow it is most of what can be seen.
 */
const SHADOWS: [under: number, weight: number][] = [[110, 0], [165, 0.5], [210, 1.6], [256, 3.5], [165, 0.3], [210, 1], [256, 2.2]];
/** The levels of the first try, and of the second, which counts the shadow less. */
const levelOf = (bg: number, close: boolean) => (bg < 110 ? 0 : (bg < 165 ? 1 : bg < 210 ? 2 : 3) + (close ? 3 : 0));
/** The second likeliest digit closer to the likeliest than this: which of the two it is, is not known. */
const DOUBT = 0.012;
/** More blank cells than this in a row: the row of text has ended. */
const BLANKS = 5;
/** A row of the block is never longer than this many characters. */
const MOST_CELLS = 90;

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

function templatesFor(cells: Cells, level = 0): Set {
  const width = Math.round(cells.advance), height = Math.round((cells.cap * GLYPHS.height) / GLYPHS.cap);
  const key = `${cells.cap}x${cells.advance}x${level}`;
  const weight = SHADOWS[level][1], cast = Math.max(1, Math.round(cells.cap / 9));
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
    if (weight) {
      // the shadow: the same glyph in dark, down and right, where the glyph itself does not cover it
      for (let y = height - 1; y >= cast; y--) {
        for (let x = width - 1; x >= cast; x--) {
          const at = y * width + x, own = Math.max(0, pixels[at]);
          pixels[at] -= weight * Math.max(0, pixels[(y - cast) * width + x - cast]) * (1 - own / 255);
        }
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

/** 1 where a pixel is much brighter than the one its shadow would fall on: finds white text over a bright background. */
function shadowMap({ width, height, data }: Picture): Uint8Array {
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const at = y * width + x;
      if (data[at] - data[at + width + 1] > SHADOW_INK && data[at] > 150) ink[at] = 1;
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
function readLine(pic: Picture, band: Band, cells: Cells, close = false): { text: string; score: number } {
  const tw = Math.round(cells.advance), th = Math.round((cells.cap * GLYPHS.height) / GLYPHS.cap);
  const x0 = Math.max(0, band.left - Math.ceil(cells.advance)), x1 = Math.min(pic.width, band.right + Math.ceil(cells.advance) + 1);
  const w = x1 - x0;
  if (w < cells.advance) return { text: '', score: 0 };
  // as coverage: 0 at the row's background (block by block, the sky changes along a line), 1 at white, and below 0
  // where a shadow darkens a bright background.
  // Two rows more above and below than a cell needs, for the glyphs that sit higher or lower than the row's ink says
  const top = band.top - 2, rows = th + 5;
  const cover = new Float32Array(w * rows);
  // the background: block by block from the row itself, or `close`: column by column from the gap above and below,
  // which follows the edge of a bright thing behind the row
  const behind = new Float32Array(w);
  if (close) {
    const gap: number[] = [];
    for (const y of [band.top - 4, band.top - 3, band.top - 2, band.top + th, band.top + th + 1]) if (y >= 0 && y < pic.height) gap.push(y);
    const column = new Float32Array(w);
    const few: number[] = [];
    for (let x = 0; x < w; x++) {
      few.length = 0;
      for (const y of gap) few.push(pic.data[y * pic.width + x0 + x]);
      few.sort((a, b) => a - b);
      column[x] = few[few.length >> 1] ?? 0;
    }
    for (let x = 0; x < w; x++) {
      few.length = 0;
      for (let i = Math.max(0, x - 3); i < Math.min(w, x + 4); i++) few.push(column[i]);
      few.sort((a, b) => a - b);
      behind[x] = few[few.length >> 1];
    }
  } else {
    for (let bx = 0; bx < w; bx += 48) {
      const end = Math.min(w, bx + 48), seen: number[] = [];
      for (let y = band.top; y < Math.min(pic.height, band.top + cells.cap); y++) for (let x = bx; x < end; x++) seen.push(pic.data[y * pic.width + x0 + x]);
      seen.sort((a, b) => a - b);
      behind.fill(seen[Math.floor(seen.length * 0.55)] ?? 0, bx, end);
    }
  }
  const level = levelOf([...behind].sort((a, b) => a - b)[w >> 1], close);
  for (let x = 0; x < w; x++) {
    const own = levelOf(behind[x], close), span = Math.max(own ? 20 : 40, 255 - behind[x]), lowest = own ? -6 : 0;
    for (let y = 0; y < rows; y++) {
      if (top + y < 0 || top + y >= pic.height) continue;
      cover[y * w + x] = Math.max(lowest, (pic.data[(top + y) * pic.width + x0 + x] - behind[x]) / span);
    }
  }
  let set = templatesFor(cells, level);
  const column = new Float32Array(w);
  for (let y = 2; y < 2 + Math.round(cells.cap); y++) for (let x = 0; x < w; x++) column[x] += Math.max(0, cover[y * w + x]);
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
  for (let right = end + phase; right - cells.advance > -cells.advance / 2 && places.length < MOST_CELLS; right -= cells.advance) places.push(Math.round(right - cells.advance));
  /** How much stands in the middle of a cell, from its top to a little below the baseline: the neighbours' edges do not count. */
  const inkAt = (at: number, dy: number) => {
    let ink = 0;
    for (let x = Math.max(0, at + 1); x < Math.min(w, at + tw - 1); x++) {
      for (let y = 2 + dy; y < Math.min(rows, 2 + dy + Math.round(cells.cap) + 1); y++) ink += Math.max(0, cover[y * w + x]);
    }
    return ink;
  };
  // the whole row sits at one height: taken from a handful of its characters
  const sample = places.filter((at) => inkAt(at, 0) >= cells.cap * (level ? 0.15 : 0.5)).slice(0, 8);
  let height = 0, best = -Infinity;
  for (const dy of [-1, 0, 1, 2]) {
    let sum = 0;
    for (const at of sample) if (cut(at, dy)) sum += Math.max(...set.plain.map((t) => likeness(patch, t.pixels)));
    if (sum > best) (best = sum), (height = dy);
  }
  const inks = places.map((at) => inkAt(at, height));
  // a blank is judged against the row's own characters: over a bright background all of them are faint
  const strong = [...inks].sort((a, b) => b - a)[Math.floor(inks.length * 0.15)] ?? 0;
  const blank = Math.max(level ? 0.05 : cells.cap * 0.06, Math.min(cells.cap * 0.15, strong * 0.05));
  /** The likeliest glyph of one cell: the few likeliest as they sit, then those few nudged about until one fits. */
  const hot: number[] = [];
  const match = (at: number): [char: string, score: number] => {
    // what stands behind this very cell decides how much its shadow counts
    set = templatesFor(cells, levelOf(behind[Math.max(0, Math.min(w - 1, at + (tw >> 1)))], close));
    let score = -1, char = '?', other = -1;
    const weigh = (s: number, c: string) => {
      if (s > score) {
        if (c !== char) other = score;
        (score = s), (char = c);
        return true;
      }
      if (c !== char && s > other) other = s;
      return false;
    };
    /** A digit with another one nearly as likely is no digit: better no number than a wrong one. */
    const said = (): [string, number] => [score < MIN_SCORE || (char >= '0' && char <= '9' && score - other < DOUBT) ? '?' : char, score];
    // a row shares its sub-pixel position: the placements that fitted last, against every glyph, settle most cells
    for (const code of hot) {
      const dx = (code % 3) - 1, k = Math.floor(code / 3);
      if (!cut(at + dx, height)) continue;
      for (const variants of set.nudged) {
        const t = variants[k];
        weigh(likeness(patch, t.pixels), t.char);
      }
      if (score > 0.955) return said();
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
        for (let k = 0; k < set.nudged[n].length; k++) if (weigh(likeness(patch, set.nudged[n][k].pixels), set.nudged[n][k].char)) found = k * 3 + dx + 1;
      }
      if (score > 0.95) break;
    }
    if (found >= 0 && !hot.includes(found)) (hot.unshift(found), hot.length > 4 && hot.pop());
    return said();
  };
  const chars: string[] = [];
  let total = 0, read = 0, gap = 0, lost = 0;
  for (let i = 0; i < places.length; i++) {
    if (inks[i] < blank) {
      if (++gap > BLANKS && read) break;
      chars.push(' ');
      continue;
    }
    gap = 0;
    const [char, score] = match(places[i]);
    chars.push(char);
    total += Math.max(0, score - 0.85);
    read++;
    // nothing but shapes that are no letters: scenery, not a row
    lost = score < MIN_SCORE ? lost + 1 : 0;
    if (lost > 6) break;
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
// The one exception is O for 0: the two look alike and a number has no O. The game prints km with four decimals and
// metres with two, with one space between two numbers: anything else has lost or gained a character.
const ZONE = /[Z2]\S{1,4}\s*(.*?)\s*P[o0]s[:;.]{0,2}(.*)$/;
const KM = '(-?[0-9O]+\\.[0-9O]{4})(?:km|k\\?|\\?m)';
const M = '(-?[0-9O]{1,3}\\.[0-9O]{2})m';
const ONE = `(?:${KM}|${M})`;
/** Between the label and the first number one cell, between two numbers one cell: a lost sign or digit leaves two. */
const THREE = new RegExp(`^[ ?]?${ONE}[ ?]${ONE}[ ?]${ONE}(?![0-9a-zO.])`);
/** The rows that give the position in the system's own frame. */
const SYSTEM = /[o0][l1i]ar|[RF][ro0][o0]t/;
/** Large frames of their own that are neither a planet's nor the system's: nothing is read from them. */
const OTHER_FRAME = /[s5]e[co0]t[o0]r|[l1i]uster/i;
const CAM_DIR = /(?:C\S|la)\S{3,4}:\s*(-?[0-9O]{1,3})\s+(-?[0-9O]{1,3})\s+(-?[0-9O]{1,3})/;
const number = (t: string) => Number(t.replace(/O/g, '0'));

function triple(text: string): Vec | null {
  const m = THREE.exec(text);
  if (!m) return null;
  const [x, y, z] = [1, 3, 5].map((i) => (m[i] !== undefined ? number(m[i]) * 1000 : number(m[i + 1])));
  return { x, y, z };
}

/** Characters only one of the two rows could give, up to which the other still vouches for the row. */
const ONE_SIDED = 2;
const digit = (c: string) => c >= '0' && c <= '9';

/**
 * The two rows' tails laid over each other from the right, where both end alike. A digit one row has lost is taken from
 * the other; where two digits differ there is none. `alone`: digits only one row gave.
 */
function overlay(rows: string[]): { text: string; alone: number; differ: boolean } {
  const [a, b] = rows.map((r) => [...r].reverse());
  const out: string[] = [];
  let alone = 0, differ = false;
  for (let i = 0; i < Math.max(a!.length, b!.length); i++) {
    const p = a![i] ?? '?', q = b![i] ?? '?';
    if (p === q) out.push(p);
    else if (digit(p) && digit(q)) (out.push('?'), (differ = true));
    else if (digit(p) || digit(q)) (out.push(digit(p) ? p : q), alone++);
    // of two other shapes the one a number can hold, else none
    else out.push('.-km '.includes(p) && !'.-km '.includes(q) ? p : '.-km '.includes(q) && !'.-km '.includes(p) ? q : '?');
  }
  return { text: out.reverse().join(''), alone, differ };
}

/**
 * The system's position is printed in two rows, over different pixels of the background. `sure`: both rows were read and
 * agree, all but a character or two of the one. A row read whole still counts when the other disagrees only in places
 * (the planet's row then has to bear it out); two whole rows that differ give nothing.
 */
function system(rows: string[]): { root: Vec | null; sure: boolean; tail: Loose['root'] } {
  const whole = rows.map(triple).filter((p) => !!p);
  if (rows.length < 2) return { root: whole[0] ?? null, sure: false, tail: rows.length ? { text: rows[0]!, alone: Infinity, differ: false } : null };
  const [one, two] = whole;
  if (two) {
    const same = one!.x === two.x && one!.y === two.y && one!.z === two.z;
    return { root: same ? one! : null, sure: same, tail: same ? null : overlay(rows) };
  }
  const { text, alone, differ } = overlay(rows);
  const joined = triple(text);
  const same = !!one && !!joined && joined.x === one.x && joined.y === one.y && joined.z === one.z;
  const root = one ?? joined;
  return { root, sure: !differ && (one ? same : !!joined) && alone <= ONE_SIDED, tail: { text, alone, differ } };
}

/** The numbers of a row whose label did not come out: they begin after its colon. Without one, no start is to be had. */
function tailOf(line: string): string {
  const at = /[:;] (?=-?[0-9O?]+\.[0-9O?]{2})(?!.*[:;] )/.exec(line);
  // two blanks in front: completed from the right end if at all, never read as it stands
  return at ? line.slice(at.index + 1) : `  ${line}`;
}

/** `holds`: what each row is known to hold from the reading before, whether or not its label comes out this time. */
export function parseHud(lines: string[], holds: (Holds | undefined)[] = []): Pick<Hud, 'root' | 'sure' | 'zones' | 'camDir' | 'loose'> {
  const out: Pick<Hud, 'root' | 'sure' | 'zones' | 'camDir'> = { root: null, sure: false, zones: [], camDir: null };
  /** Other places whose numbers did not come out. */
  const unread: string[] = [];
  const rows: string[] = [];
  const place = (tail: string) => {
    const p = triple(tail);
    if (p) out.zones.push(p);
    else unread.push(tail);
  };
  for (const [i, line] of lines.entries()) {
    const z = ZONE.exec(line), d = CAM_DIR.exec(line);
    if (z && SYSTEM.test(z[1])) rows.push(z[2]);
    else if (z) {
      if (!OTHER_FRAME.test(z[1])) place(z[2]);
    // the label did not come out, the row is where it was
    } else if (holds[i] === 'system' && /[0-9][km]/.test(line)) rows.push(tailOf(line));
    else if (holds[i] === 'planet' && /[0-9][km]/.test(line)) place(tailOf(line));
    if (d) out.camDir = [number(d[1]), number(d[2]), number(d[3])];
  }
  const { root, sure, tail } = system(rows);
  return { ...out, root, sure, ...(tail || unread.length ? { loose: { root: tail, zones: unread } } : {}) };
}

/** A row with a position: read a second way when its numbers did not come out. */
function readRow(pic: Picture, band: Band, cells: Cells): string {
  const text = readLine(pic, band, cells).text;
  const z = ZONE.exec(text);
  if (z ? triple(z[2]) : !/[0-9][km]/.test(text)) return text;
  const again = readLine(pic, band, cells, true).text, found = ZONE.exec(again);
  return found && triple(found[2]) ? again : text;
}

/** The rows last read, to know an unchanged one. Held in memory only, like the picture itself. */
const seen = new Map<string, { pixels: Uint8Array; text: string }>();

/** The last reading's rows, read straight where they were: nothing is searched for, whatever the background. */
function straight(pic: Picture, known: Known, shift = 0): Hud | null {
  if (!known.tops?.length) return null;
  const lines = known.tops.map(([top0, bottom0, right]) => {
    const top = top0 + shift, bottom = bottom0 + shift;
    if (top < 0 || bottom > pic.height || right >= pic.width) return '';
    const pixels = pic.data.subarray(Math.max(0, top - 2) * pic.width, Math.min(pic.height, bottom + 4) * pic.width);
    const key = `${pic.width}:${top}:${right}`, before = seen.get(key);
    if (before && before.pixels.length === pixels.length && before.pixels.every((v, i) => v === pixels[i])) return before.text;
    const text = readRow(pic, { top, bottom, right, left: Math.max(0, Math.floor(right - MOST_CELLS * known.advance)) }, known);
    seen.set(key, { pixels: pixels.slice(), text });
    return text;
  });
  // moved by whole rows, what each held says nothing
  return { ...parseHud(lines, shift ? [] : known.tops.map((t) => t[3])), lines, cells: known };
}

/** Everything searched: the rows by `ink`, then each read. `known`: the size, when already measured. */
function search(pic: Picture, ink: Uint8Array, known: Known | null): Hud | null {
  const rows = textRows(ink, pic.width, pic.height);
  if (!rows.length) return null;
  const cells = known ?? measure(pic, ink, rows);
  if (!cells) return null;
  const lines: string[] = [], tops: NonNullable<Known['tops']> = [];
  /** Where the system's rows are. */
  const own: NonNullable<Known['tops']> = [];
  for (const band of rows) {
    const text = readRow(pic, band, cells);
    if (!text) continue;
    lines.push(text);
    // the rows with a position or the camera's direction are all the next reading looks at (processor)
    const z = ZONE.exec(text), p = z && triple(z[2]);
    const holds: Holds | undefined = z && SYSTEM.test(z[1]) ? 'system' : p && Math.hypot(p.x, p.y, p.z) > 50_000 && !OTHER_FRAME.test(z![1]) ? 'planet' : undefined;
    if (holds === 'system') own.push([band.top, band.bottom, band.right, holds]);
    // of the places only the large ones: a planet's row is tens of kilometres from its centre or more
    // and those whose numbers did not come out this time: the next look may read them
    if (CAM_DIR.test(text) || (z && (SYSTEM.test(z[1]) || !p || Math.hypot(p.x, p.y, p.z) > 50_000))) tops.push([band.top, band.bottom, band.right, holds]);
  }
  const steps = rows.slice(1).map((r, i) => r.top - rows[i].top).filter((d) => d > cells.cap && d < cells.cap * 3).sort((a, b) => a - b);
  const pitch = steps[steps.length >> 1] ?? known?.pitch;
  // the block is right-aligned: one edge for all its rows, not what stands beside one of them
  const edges = rows.map((r) => r.right).sort((a, b) => a - b);
  const edge = edges[edges.length >> 1];
  for (const t of [...tops, ...own]) t[2] = edge;
  // the system's position stands in two rows, one above the other: the one not made out this time is read next time
  if (own.length === 1 && pitch) {
    const [top, bottom, right] = own[0];
    for (const d of [-pitch, pitch]) if (!tops.some((t) => Math.abs(t[0] - top - d) < pitch / 2)) tops.push([top + d, bottom + d, right]);
  }
  return { ...parseHud(lines), lines, cells: { cap: cells.cap, advance: cells.advance, tops, pitch } };
}

/** Which of the known rows held the camera's direction last. */
let cameraRow = 0;

/**
 * The camera's direction alone, from the row where the last full reading found it: cheap enough for several looks a
 * second. Null when it is not there; the next full reading finds it again.
 */
export function readCamera(pic: Picture, known: Known): Hud['camDir'] {
  // the rows with a position are not it
  const rows = (known.tops ?? []).filter((t) => !t[3]);
  for (let i = 0; i < rows.length; i++) {
    const at = (cameraRow + i) % rows.length, [top, bottom, right] = rows[at];
    if (top < 0 || bottom > pic.height || right >= pic.width) continue;
    const found = parseHud([readLine(pic, { top, bottom, right, left: Math.max(0, Math.floor(right - MOST_CELLS * known.advance)) }, known).text]).camDir;
    if (found) return (cameraRow = at), found;
  }
  return null;
}

/** `known`: what the last reading found; it is tried first, and everything is searched when it does not read. */
export function readHud(pic: Picture, known: Known | null = null): Hud {
  const none: Hud = { root: null, sure: false, zones: [], camDir: null, lines: [], cells: null };
  if (known) {
    const hud = straight(pic, known);
    if (hud?.root || (hud && known.only && hud.lines.some((l) => ZONE.test(l)))) return hud;
    // a row more or less above them (another zone one is in) moves the rows up or down by whole rows
    if (known.pitch) {
      for (const n of [1, -1, 2, -2]) {
        const moved = straight(pic, known, n * known.pitch);
        if (moved?.root) {
          const tops = known.tops!.map(([t, b, r, h]): NonNullable<Known['tops']>[number] => [t + n * known.pitch!, b + n * known.pitch!, r, h]);
          return { ...moved, cells: { ...known, only: false, tops } };
        }
      }
    }
    if (known.only) return hud ?? none;
  }
  // the size is known: searching the rows again is enough, measuring it anew is costly (the caller lets `known` go)
  const first = search(pic, inkMap(pic), known);
  if (first?.root) return first;
  // white on snow or a bright sky does not stand out from its neighbourhood; it still stands out from its shadow
  const second = search(pic, shadowMap(pic), known);
  return second?.root ? second : (first ?? second ?? none);
}
