/**
 * The ship dial of each maker: how its shield sides, its scale and its frame are drawn. Pure numbers and paths, so the
 * big dial, the small cards and the overlay can share them. Default and makers without a drawing here keep the plain ring.
 *
 * Units: the ship stands at 100,100; the ring of Default is at 84; the compass letters are at about 107; the picture ends
 * at 117. Angles run clockwise from the nose. A side's strength is always there twice: its colour, and how much of it is
 * filled (seen without colour). A side at 0 is only its outline.
 */
export interface Line {
  d: string;
  /** what it is painted with: the side's own colour, or one of the theme's */
  ink: 'side' | 'line' | 'soft' | 'acc' | 'acc2' | 'ground';
  /** line width; without it the shape is filled */
  w?: number;
  /** 0 to 1 */
  o?: number;
}
export interface Dial {
  /** the ship's size against Default */
  ship: number;
  /** stands still */
  still: Line[];
  /** turns with the compass */
  turn: Line[];
  side(i: number, n: number, level: number): Line[];
  /** the middle of a side's number */
  at(i: number, n: number): { x: number; y: number };
}

const C = 100;
const f = (n: number) => Number(n.toFixed(2));
export const point = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: f(C + r * Math.sin(a)), y: f(C - r * Math.cos(a)) };
};
const at = (deg: number, r: number) => { const p = point(deg, r); return `${p.x} ${p.y}`; };
/** An arc from one angle to another; a whole turn is drawn as two halves. */
const arc = (a: number, b: number, r: number, start = 'M'): string =>
  Math.abs(b - a) >= 359.9 ? `${start}${at(a, r)}${turnTo(a + (b - a) / 2, r, b > a)}${turnTo(b, r, b > a)}` : `${start}${at(a, r)}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${at(b, r)}`;
const turnTo = (deg: number, r: number, clockwise: boolean) => `A${r} ${r} 0 0 ${clockwise ? 1 : 0} ${at(deg, r)}`;
/** A piece of a ring between two radii. */
const band = (a: number, b: number, inner: number, outer: number) =>
  b - a >= 359.9 ? `${arc(a, b, outer)}Z${arc(b, a, inner)}Z` : `${arc(a, b, outer)}${arc(b, a, inner, 'L')}Z`;
/** The same with soft corners. */
const softBand = (a: number, b: number, inner: number, outer: number, k = 3) => {
  if (b - a >= 359.9) return band(a, b, inner, outer);
  const o = (k / outer) * 57.3, i = (k / inner) * 57.3;
  return `${arc(a + o, b - o, outer)}Q${at(b, outer)} ${at(b, outer - k)}L${at(b, inner + k)}Q${at(b, inner)} ${at(b - i, inner)}${arc(b - i, a + i, inner, 'L')}Q${at(a, inner)} ${at(a, inner + k)}L${at(a, outer - k)}Q${at(a, outer)} ${at(a + o, outer)}Z`;
};
const spread = (from: number, step: number, count: number) => Array.from({ length: count }, (_, i) => from + i * step);
const rays = (degs: number[], inner: number, outer: number) => degs.map((d) => `M${at(d, inner)}L${at(d, outer)}`).join('');

/** Where side i of n starts and ends, with a gap between two sides. */
const reach = (i: number, n: number, gap: number): [number, number] => (n === 1 ? [0, 360] : [(i * 360) / n - 180 / n + gap / 2, (i * 360) / n + 180 / n - gap / 2]);
/** The filled part of a side: front and rear from the left, the two flanks from the bottom, like a glass. */
const filled = (i: number, n: number, gap: number, level: number): [number, number] => {
  const [a, b] = reach(i, n, gap);
  const long = ((b - a) * Math.max(0, Math.min(100, level))) / 100;
  return n > 1 && i >= n / 4 && i < (3 * n) / 4 ? [b - long, b] : [a, a + long];
};

/* ---- Aopoa: a thick ring of glass in pieces, its number inside each piece, a gold seal in every gap ---- */
const SEAL = 'M94.5 17.5H105.5V28.5H94.5ZM97 20H103V26H97ZM100 17.5V20M100 26V28.5M94.5 23H97M103 23H105.5';
const seal = (deg: number) => {
  // the seal is drawn over the nose and turned to its gap
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turn = (x: number, y: number) => `${f(C + (x - C) * cos - (y - C) * sin)} ${f(C + (x - C) * sin + (y - C) * cos)}`;
  let x = 0, y = 0;
  return SEAL.replace(/([MHVLZ])([\d. ]*)/g, (_, k: string, v: string) => {
    if (k === 'Z') return 'Z';
    if (k === 'H') x = Number(v); else if (k === 'V') y = Number(v); else [x, y] = v.trim().split(' ').map(Number);
    return `${k === 'M' ? 'M' : 'L'}${turn(x, y)}`;
  });
};
const aopoa: Dial = {
  ship: 0.9,
  still: [{ d: [45, 135, 225, 315].map(seal).join(''), ink: 'acc2', w: 1.1 }],
  turn: [],
  side: (i, n, level) => {
    const [a, b] = reach(i, n, 15), [c, d] = filled(i, n, 15, level);
    return [
      { d: softBand(a, b, 66, 88), ink: 'ground' },
      { d: softBand(a, b, 66, 88), ink: 'side', o: 0.2 },
      ...(level > 0 ? [{ d: d - c > 6 ? softBand(c, d, 66, 88) : band(c, d, 66, 88), ink: 'side' as const, o: 0.62 }] : []),
      { d: softBand(a, b, 66, 88), ink: 'side', w: 1.5 },
    ];
  },
  at: (i, n) => point((i * 360) / n, 77),
};

/* ---- Banu: a frame with a lookout at every compass point; each side a wedge that opens outward ---- */
const LOOKOUT = [0, 90, 180, 270];
const banu: Dial = {
  ship: 0.74,
  still: [{ d: arc(0, 360, 89), ink: 'soft', w: 1 }],
  turn: [
    { d: `${LOOKOUT.map((p, k) => `${k ? 'L' : 'M'}${at(p - 8, 96)}L${at(p - 5.5, 113)}L${at(p, 117)}L${at(p + 5.5, 113)}L${at(p + 8, 96)}${turnTo(p + 41, 96, true)}L${at(p + 43, 100)}L${at(p + 47, 100)}L${at(p + 49, 96)}${turnTo(p + 82, 96, true)}`).join('')}Z`, ink: 'acc2', w: 1.6 },
    { d: rays([45, 135, 225, 315], 84, 94), ink: 'acc2', w: 1.6 },
  ],
  side: (i, n, level) => {
    const [a, b] = reach(i, n, 18), r = 48 + (36 * Math.max(0, Math.min(100, level))) / 100, m = (a + b) / 2;
    const wedge = n === 1 ? band(a, b, 48, 84) : `${arc(a, m - 4, 84)}L${at(m, 90)}L${at(m + 4, 84)}${turnTo(b, 84, true)}${arc(b, a, 48, 'L')}Z`;
    return [
      { d: wedge, ink: 'side', o: 0.16 },
      ...(level > 0 ? [{ d: band(a, b, 48, r), ink: 'side' as const, o: 0.42 }] : []),
      { d: wedge, ink: 'side', w: 1.4 },
    ];
  },
  at: (i, n) => point((i * 360) / n, 68),
};

/* ---- Anvil: a measuring instrument. Fine scale, crosshair, a small ship, ten blocks to a side ---- */
const anvil: Dial = {
  ship: 0.72,
  still: [
    { d: rays([45, 135, 225, 315], 50, 83), ink: 'line', w: 1 },
    { d: arc(0, 360, 50), ink: 'soft', w: 0.8 },
    { d: arc(0, 360, 86), ink: 'line', w: 1.4 },
  ],
  turn: [
    { d: rays(spread(0, 5, 72).filter((d) => d % 15), 88.5, 92), ink: 'line', w: 0.9 },
    { d: rays(spread(0, 15, 24), 88.5, 95.5), ink: 'acc', w: 1.1 },
  ],
  side: (i, n, level) => {
    const count = n === 1 ? 36 : Math.round(40 / n), [a, b] = reach(i, n, 12), step = (b - a) / count;
    // at least one block while the side holds
    const lit = level > 0 ? Math.max(1, Math.round((level / 100) * count)) : 0;
    const fromEnd = n > 1 && i >= n / 4 && i < (3 * n) / 4;
    const block = (k: number) => band(a + k * step + 0.9, a + (k + 1) * step - 0.9, 75, 82.5);
    const all = Array.from({ length: count }, (_, k) => k), on = (k: number) => (fromEnd ? count - 1 - k : k) < lit;
    return [
      { d: all.filter((k) => !on(k)).map(block).join(''), ink: 'side', o: 0.22 },
      { d: all.filter(on).map(block).join(''), ink: 'side' },
    ];
  },
  at: (i, n) => point((i * 360) / n, 64),
};

const DIALS: Record<string, Dial> = { aopoa, banu, anvil };
export const dialOf = (theme: string): Dial | null => DIALS[theme] ?? null;
