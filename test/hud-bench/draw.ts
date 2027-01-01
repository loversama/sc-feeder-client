/** Draws the game's text block over made-up backgrounds, and the rows as the game prints them. Made-up values only. */
import { readFileSync } from 'node:fs';
import type { Picture } from '../../shared/location/hud-read';

type Font = { adv: number; px: number; w: number; h: number; glyphs: Uint8Array[] };
const fonts = new Map<string, Font>();

export function loadAtlas(file = 'test/hud-bench/.out/atlas.json'): void {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Omit<Font, 'glyphs'> & { glyphs: string[] }>;
  for (const [key, f] of Object.entries(raw)) fonts.set(key, { ...f, glyphs: f.glyphs.map((g) => new Uint8Array(Buffer.from(g, 'base64'))) });
}

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BACKGROUNDS = ['space', 'lights', 'sky', 'clouds', 'snow', 'washed', 'noise', 'scenery'] as const;
export type Background = (typeof BACKGROUNDS)[number];

/** Smooth noise, 0..1, on a grid `cell` pixels wide. */
function smooth(out: Float32Array, width: number, height: number, cell: number, rnd: () => number): void {
  const gw = Math.ceil(width / cell) + 2, gh = Math.ceil(height / cell) + 2;
  const grid = Float32Array.from({ length: gw * gh }, rnd);
  for (let y = 0; y < height; y++) {
    const fy = y / cell, iy = fy | 0, ty = fy - iy;
    for (let x = 0; x < width; x++) {
      const fx = x / cell, ix = fx | 0, tx = fx - ix;
      const a = grid[iy * gw + ix], b = grid[iy * gw + ix + 1], c = grid[(iy + 1) * gw + ix], d = grid[(iy + 1) * gw + ix + 1];
      out[y * width + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
}

/** The smallest of red, green and blue of the scene behind the text. */
export function background(kind: Background, width: number, height: number, rnd: () => number): Float32Array {
  const out = new Float32Array(width * height);
  const range = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const noisy = (base: (x: number, y: number) => number, grain: number) => {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = base(x, y) + (rnd() - 0.5) * grain;
  };
  const blobs = (n: number, r0: number, r1: number, v0: number, v1: number) => {
    for (let i = 0; i < n; i++) {
      const cx = rnd() * width, cy = rnd() * height * 0.6, r = range(r0, r1), v = range(v0, v1);
      for (let y = Math.max(0, (cy - r) | 0); y < Math.min(height, cy + r); y++)
        for (let x = Math.max(0, (cx - r) | 0); x < Math.min(width, cx + r); x++) {
          const d = Math.hypot(x - cx, y - cy) / r;
          if (d < 1) out[y * width + x] += (v - out[y * width + x]) * Math.min(1, (1 - d) * 3);
        }
    }
  };
  const clouds = (lo: number, hi: number, cell: number) => {
    const n = new Float32Array(width * height), m = new Float32Array(width * height);
    smooth(n, width, height, cell, rnd);
    smooth(m, width, height, cell / 5, rnd);
    for (let i = 0; i < out.length; i++) out[i] = lo + (hi - lo) * Math.max(0, Math.min(1, n[i] * 1.2 - 0.2 + (m[i] - 0.5) * 0.35));
  };
  if (kind === 'space') {
    const base = range(3, 30);
    noisy(() => base, 4);
    blobs(60, 0.7, 1.6, 120, 255);
  } else if (kind === 'lights') {
    const base = range(8, 60);
    noisy(() => base, 8);
    blobs(25, 4, 40, 180, 255);
  } else if (kind === 'sky') {
    const a = range(80, 170), b = range(90, 200);
    noisy((x, y) => a + (b - a) * (x / width * 0.4 + y / height), 4);
  } else if (kind === 'clouds') clouds(range(90, 150), range(200, 250), range(60, 220));
  else if (kind === 'snow') {
    clouds(range(165, 205), range(215, 240), range(30, 120));
    for (let i = 0; i < out.length; i++) out[i] += (rnd() - 0.5) * 14;
    blobs(40, 2, 12, 120, 240);
  } else if (kind === 'washed') clouds(range(205, 225), range(230, 250), range(80, 250));
  else if (kind === 'noise') {
    const size = 2 + ((rnd() * 6) | 0), hi = range(90, 210);
    const gw = Math.ceil(width / size) + 1, grid = Float32Array.from({ length: gw * (Math.ceil(height / size) + 1) }, () => rnd() * hi);
    noisy((x, y) => grid[((y / size) | 0) * gw + ((x / size) | 0)], 10);
  } else {
    clouds(range(10, 60), range(90, 190), range(40, 160));
    // hulls, beams and windows sliding past
    for (let i = 0; i < 40; i++) {
      const x0 = rnd() * width, y0 = rnd() * height * 0.7, w = range(2, 160), h = range(1, 40), v = range(0, 255), tilt = range(-0.4, 0.4);
      for (let x = Math.max(0, x0 | 0); x < Math.min(width, x0 + w); x++) {
        const top = (y0 + (x - x0) * tilt) | 0;
        for (let y = Math.max(0, top); y < Math.min(height, top + h); y++) out[y * width + x] = v;
      }
    }
  }
  return out;
}

export type Style = { advance: number; hinted: boolean; text: number; shadow: number };

/** The rows right-aligned with a dark shadow over `back`, one byte a pixel. `rows`: a null is a row of coloured text (all but gone here). */
export function draw(back: Float32Array, width: number, height: number, rows: string[], style: Style, rnd: () => number): Picture {
  const font = fonts.get(`${Number.isInteger(style.advance) ? style.advance.toFixed(1) : style.advance}:${style.hinted ? 'hinted' : 'soft'}`)!;
  const pixels = Float32Array.from(back);
  const pitch = style.advance * 1.75, shift = Math.max(1, Math.round(font.px / 12));
  const right = width - 4 - rnd() * 3, top = 4 + rnd() * 3;
  rows.forEach((line, i) => {
    const y0 = Math.round(top + i * pitch), x = right - style.advance * line.length;
    for (const [dx, dy, value, strength] of [[shift, shift, 0, style.shadow], [0, 0, style.text, 1]]) {
      for (let k = 0; k < line.length; k++) {
        const code = line.charCodeAt(k) - 32;
        if (code <= 0) continue;
        const at = x + k * style.advance + dx - 1, ix = Math.floor(at), sub = Math.min(3, Math.floor((at - ix) * 4));
        const glyph = font.glyphs[sub], base = code * font.w * font.h;
        for (let gy = 0; gy < font.h; gy++) {
          const py = y0 + gy + dy;
          if (py < 0 || py >= height) continue;
          for (let gx = 0; gx < font.w; gx++) {
            const px = ix + gx, a = glyph[base + gy * font.w + gx] / 255;
            if (!a || px < 0 || px >= width) continue;
            const j = py * width + px;
            pixels[j] += (value - pixels[j]) * a * strength;
          }
        }
      }
    }
  });
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(pixels[i])));
  return { width, height, data };
}

type Vec = { x: number; y: number; z: number };
const km = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(4)}km` : `${v.toFixed(2)}m`);
const pos = (p: Vec) => `${km(p.x)} ${km(p.y)} ${km(p.z)}`;

/** What is printed: `local` only near a body that the game lists (not at a station in orbit, not in open space). */
export function rows(root: Vec, local: Vec | null, cam: [number, number, number], extra = 0): string[] {
  const out = [
    'Client: Test_Ava Id: 100000000001',
    `CamDir: ${cam.map((v) => String(v).padStart(4)).join(' ')} FOV: 68 Focal: 3.00 FStop: 64.0`,
    'Zone: TEST_Ship_1045745 Pos: -0.00m 8.26m 0.30m',
  ];
  for (let i = 0; i < extra; i++) out.push(`Zone: test_hub_00${i} (Test Rest) Pos: 1954.06m -1606.97m -38.95m`);
  if (local) out.push(`Zone: testmoon1 Pos: ${pos(local)}`);
  out.push(`Zone: SolarSystem_989351295 Pos: ${pos(root)}`, `Zone: Root Pos: ${pos(root)}`, '', 'Session: 6f75ff09-0000-4000-9918-000000000000', 'ShardId: pub_test_00000000_020', '', 'Server: pub-test-game-00, restarts 0, pop. [shard 10, srv 5]', 'Net: ping 118.1ms, loss 0.0% BwIn 953.020kbps, BwOut 75.548kbps', 'ServerTime: Sun Jan  3 22:33:41 2027');
  return out;
}
