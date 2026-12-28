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
  ink: 'side' | 'line' | 'soft' | 'acc' | 'acc2' | 'data' | 'ground';
  /** line width; without it the shape is filled */
  w?: number;
  /** round ends */
  round?: true;
  /** 0 to 1 */
  o?: number;
}
export interface Dial {
  /** the ship's size against Default */
  ship: number;
  /** the ship as a dark hull with thin bright lines and a soft light around it */
  fine?: true;
  /** stands still */
  still: Line[];
  /** turns with the compass */
  turn: Line[];
  side(i: number, n: number, level: number): Line[];
  /** the middle of a side's number */
  at(i: number, n: number): { x: number; y: number };
  /** where the compass letters run; without it outside everything, at 107 */
  letters?: number;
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

/* ---- Banu: a still frame with a lookout at every quarter; the letters run inside it; each side a wedge that opens outward ---- */
const LOOKOUT = [0, 90, 180, 270];
const lookouts = (r: number, tall: number) =>
  `${LOOKOUT.map((p, k) => `${k ? 'L' : 'M'}${at(p - 9, r)}L${at(p - 4, r + tall)}L${at(p + 4, r + tall)}L${at(p + 9, r)}${turnTo(p + 37, r, true)}L${at(p + 40, r + tall / 2)}L${at(p + 50, r + tall / 2)}L${at(p + 53, r)}${turnTo(p + 81, r, true)}`).join('')}Z`;
const banu: Dial = {
  ship: 0.9,
  fine: true,
  letters: 90.5,
  still: [
    { d: lookouts(102.5, 10), ink: 'acc2', w: 1.6 },
    { d: LOOKOUT.map((p) => arc(p + 14, p + 34, 105.5) + arc(p + 56, p + 76, 105.5)).join(''), ink: 'line', w: 0.8, o: 0.8 },
    { d: arc(0, 360, 98), ink: 'soft', w: 1.6 },
    { d: spread(0, 6, 60).map((d) => arc(d, d + 3.4, 83.5)).join(''), ink: 'soft', w: 1.1 },
  ],
  turn: [
    { d: rays(spread(0, 15, 24).filter((d) => d % 90 && d % 45), 94, 98), ink: 'soft', w: 1.4 },
    { d: rays([45, 135, 225, 315], 92, 98), ink: 'soft', w: 2.2 },
  ],
  side: (i, n, level) => {
    const flank = n === 4 && i % 2 === 1, [inner, outer] = flank ? [36, 65] : [56, 78], all = short(i, n, 36), [a, b] = all, m = (a + b) / 2;
    const wedge = n === 1 ? band(a, b, inner, outer) : `${arc(a, m - 4, outer)}L${at(m, outer + 5)}L${at(m + 4, outer)}${turnTo(b, outer, true)}${arc(b, a, inner, 'L')}Z`;
    const r = inner + ((outer - inner) * Math.max(0, Math.min(100, level))) / 100;
    return [
      { d: wedge, ink: 'side', o: level > 0 ? 0.12 : 0.26 },
      ...(level > 0 ? [{ d: band(a, b, inner, r), ink: 'side' as const, o: 0.3 }, { d: arc(a, b, r - 0.8), ink: 'side' as const, w: 1.6 }] : []),
      { d: wedge, ink: 'side', w: 1.2 },
    ];
  },
  at: (i, n) => middle(i, n, n === 4 && i % 2 === 1 ? 55 : 68.5),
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

/* ---- shared by the makers below ---- */
const RIGHT = [0, 90, 180, 270], BETWEEN = [45, 135, 225, 315];
/** A side shorter than its quarter: at most `half` degrees to each end. */
const short = (i: number, n: number, half: number): [number, number] => {
  if (n === 1) return [0, 360];
  const h = Math.min(half, 180 / n - 4), m = (i * 360) / n;
  return [m - h, m + h];
};
const fromBottom = (i: number, n: number) => n > 1 && i >= n / 4 && i < (3 * n) / 4;
const part = ([a, b]: [number, number], i: number, n: number, level: number): [number, number] => {
  const long = ((b - a) * Math.max(0, Math.min(100, level))) / 100;
  return fromBottom(i, n) ? [b - long, b] : [a, a + long];
};
/** Which of `count` pieces of a side are lit. At least one while it holds. */
const lit = (i: number, n: number, count: number, level: number) => {
  const on = level > 0 ? Math.max(1, Math.round((level / 100) * count)) : 0;
  return (k: number) => (fromBottom(i, n) ? count - 1 - k : k) < on;
};
const pieces = (count: number) => Array.from({ length: count }, (_, k) => k);
const middle = (i: number, n: number, r: number) => point((i * 360) / n, r);
/** Light that grows towards the outside of a ring, in five steps. */
const glowIn = (from: number, to: number, ink: Line['ink'], o: number): Line[] =>
  pieces(5).map((k) => ({ d: band(0, 360, from + ((to - from) * k) / 5, to), ink, o: f(o / 5) }));
/** An outline whose radius may change along the way. */
const shape = (a: number, b: number, inner: (d: number) => number, outer: (d: number) => number, step = 3) => {
  const degs = [...spread(a, step, Math.max(1, Math.ceil((b - a) / step))), b];
  return `M${degs.map((d) => at(d, outer(d))).join('L')}L${[...degs].reverse().map((d) => at(d, inner(d))).join('L')}Z`;
};
const dot = (deg: number, r: number, size: number) => { const p = point(deg, r); return `M${f(p.x - size)} ${p.y}a${size} ${size} 0 1 0 ${2 * size} 0a${size} ${size} 0 1 0 ${-2 * size} 0Z`; };
/** An arrowhead that points outward. */
const arrow = (deg: number, from: number, to: number, half: number) => `M${at(deg - half, from)}L${at(deg, to)}L${at(deg + half, from)}L${at(deg, from + (to - from) * 0.3)}Z`;

/* ---- Drake: a terminal. Degree scale and crosshair, each number in brackets, each side a thin line between two stops ---- */
const drake: Dial = {
  ship: 0.8,
  still: [
    { d: rays(BETWEEN, 50, 80), ink: 'line', w: 1 },
    { d: arc(0, 360, 50), ink: 'line', w: 0.9 },
    { d: arc(0, 360, 88), ink: 'acc2', w: 1.2 },
  ],
  turn: [{ d: rays(spread(0, 5, 72), 90.5, 94), ink: 'acc2', w: 0.9 }, { d: rays(spread(0, 30, 12), 90.5, 98), ink: 'acc', w: 1.4 }],
  side: (i, n, level) => {
    const all = short(i, n, 38), [c, d] = part(all, i, n, level), p = middle(i, n, 66);
    return [
      { d: arc(all[0], all[1], 82), ink: 'side', w: 1, o: 0.55 },
      ...(n > 1 ? [{ d: rays(all, 78, 86), ink: 'side' as const, w: 1.6 }] : []),
      ...(level > 0 ? [
        { d: arc(c, d, 82), ink: 'side' as const, w: 4.5 },
        ...(n > 1 && n <= 4 ? [{ d: `M${p.x - 9} ${p.y - 6}H${p.x - 12}V${p.y + 6}H${p.x - 9}M${p.x + 9} ${p.y - 6}H${p.x + 12}V${p.y + 6}H${p.x + 9}`, ink: 'side' as const, w: 1.1 }] : []),
      ] : []),
    ];
  },
  at: (i, n) => middle(i, n, 66),
};

/* ---- Origin: a ring of short upright strokes ---- */
const origin: Dial = {
  ship: 0.88,
  still: [],
  turn: [],
  side: (i, n, level) => {
    const count = Math.max(6, Math.round(52 / n)), [a, b] = reach(i, n, 12), on = lit(i, n, count, level), step = (b - a) / count;
    const stroke = (k: number) => rays([a + (k + 0.5) * step], 81.5, 90);
    return [
      { d: pieces(count).filter((k) => !on(k)).map(stroke).join(''), ink: 'side', w: 2.8, o: 0.28, round: true },
      { d: pieces(count).filter(on).map(stroke).join(''), ink: 'side', w: 2.8, round: true },
    ];
  },
  at: (i, n) => middle(i, n, 70),
};

/* ---- Aegis: a thin scale outside, short brackets inside; a side that is down opens into a wedge ---- */
const aegis: Dial = {
  ship: 0.84,
  still: [{ d: arc(0, 360, 88), ink: 'soft', w: 1 }],
  turn: [],
  side: (i, n, level) => {
    const all = short(i, n, 29), [c, d] = part(all, i, n, level);
    if (level <= 0 && n > 1) return [{ d: band(all[0], all[1], 56, 82), ink: 'side', o: 0.3 }, { d: `${rays(all, 74, 82)}${arc(all[0], all[1], 82)}`, ink: 'side', w: 1.8 }];
    return [
      { d: band(all[0], all[1], 77, 82), ink: 'side', o: 0.25 },
      ...(level > 0 ? [{ d: band(c, d, 77, 82), ink: 'side' as const }] : []),
      { d: `${n > 1 ? rays(all, 72, 84.5) : ''}${arc(all[0], all[1], 84.5)}`, ink: 'side', w: 1.3 },
    ];
  },
  at: (i, n) => middle(i, n, 67),
};

/* ---- RSI: a large ship on a fine scale with long diagonals; four short trays far apart, the numbers outside them ---- */
const rsi: Dial = {
  ship: 1,
  fine: true,
  letters: 71,
  still: [
    { d: arc(0, 360, 38), ink: 'line', w: 0.8, o: 0.8 },
    { d: rays(BETWEEN, 38, 65), ink: 'line', w: 0.8 },
    { d: rays(BETWEEN, 85, 99), ink: 'line', w: 1 },
  ],
  turn: [
    { d: rays(spread(0, 3, 120).filter((d) => d % 15), 79.5, 83), ink: 'line', w: 0.8 },
    { d: rays(spread(0, 15, 24).filter((d) => d % 45), 77.5, 83), ink: 'acc', w: 0.9 },
    { d: rays(spread(0, 45, 8), 76.5, 84), ink: 'acc', w: 1.4 },
  ],
  side: (i, n, level) => {
    const all = short(i, n, 24), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 89.5, 96.5), ink: 'side', o: level > 0 ? 0.12 : 0.28 },
      ...(level > 0 ? [{ d: arc(c, d, 93), ink: 'side' as const, w: 9, o: 0.12 }, { d: band(c, d, 91.2, 94.8), ink: 'side' as const }] : []),
      { d: band(all[0], all[1], 89.5, 96.5), ink: 'side', w: 0.9 },
    ];
  },
  at: (i, n) => middle(i, n, n === 1 ? 70 : i % (n / 2) === 0 ? 104 : 105),
};

/* ---- Crusader: slim lit troughs, the flanks close to the ship, front and rear further out; two short wings on the ring ---- */
const crusader: Dial = {
  ship: 0.96,
  fine: true,
  still: [
    { d: arc(0, 360, 95.5), ink: 'soft', w: 0.8 },
    { d: [90, 270].map((d) => arc(d - 21, d + 21, 101)).join(''), ink: 'line', w: 2.4 },
  ],
  turn: [{ d: rays(spread(0, 5, 72).filter((d) => d % 30), 89.5, 92.5), ink: 'line', w: 0.8 }, { d: rays(spread(30, 30, 11).filter((d) => d % 90), 86.5, 92.5), ink: 'acc2', w: 1.2 }],
  side: (i, n, level) => {
    const flank = n === 4 && i % 2 === 1, r = flank ? 63 : 81.5, all = short(i, n, flank ? 36 : 28), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], r - 7, r), ink: 'side', o: level > 0 ? 0.18 : 0.34 },
      ...(level > 0 ? [{ d: arc(c, d, r - 3.4), ink: 'side' as const, w: 11, o: 0.16 }, { d: band(c, d, r - 5.6, r - 1.4), ink: 'side' as const }] : []),
      { d: `${n > 1 ? rays(all, r - 8.5, r) : ''}${arc(all[0], all[1], r)}`, ink: 'side', w: 1.1 },
    ];
  },
  // the flanks' numbers outside their troughs, front and rear between trough and ship
  at: (i, n) => middle(i, n, n === 4 && i % 2 === 1 ? 74 : 67.5),
};

/* ---- MISC: gold. Slim troughs outside, two scales, the letters between them, a ring with four points, a sight behind the ship ---- */
const misc: Dial = {
  ship: 0.95,
  fine: true,
  letters: 88.5,
  still: [
    // in the corners, outside everything that turns
    { d: BETWEEN.map((d) => arrow(d, 118.5, 128.5, 2.9)).join(''), ink: 'acc2' },
    { d: arc(0, 360, 98), ink: 'line', w: 1.4 },
    { d: BETWEEN.map((m) => `${arc(m - 39, m - 5, 77)}L${at(m, 82.5)}${arc(m + 5, m + 39, 77, 'L')}`).join(''), ink: 'acc2', w: 1.7, o: 0.62 },
    { d: arc(0, 360, 73.5), ink: 'line', w: 0.8, o: 0.8 },
    { d: rays(spread(0, 5, 72).filter((d) => d % 90), 70.5, 73.5), ink: 'line', w: 0.8 },
    { d: rays(BETWEEN, 24, 54), ink: 'line', w: 0.6, o: 0.6 },
    { d: rays([90, 270], 24, 58), ink: 'line', w: 0.6, o: 0.6 },
    { d: rays(BETWEEN, 55, 62), ink: 'acc2', w: 1.3 },
  ],
  turn: [
    { d: rays(spread(0, 5, 72).filter((d) => d % 30), 94, 97), ink: 'line', w: 0.9 },
    { d: rays([30, 60, 120, 150, 210, 240, 300, 330], 91.5, 97), ink: 'acc2', w: 1.2, o: 0.8 },
  ],
  side: (i, n, level) => {
    const all = short(i, n, 32), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 100.5, 108), ink: 'side', o: level > 0 ? 0.13 : 0.24 },
      ...(level > 0 ? [{ d: band(c, d, 102.4, 106.1), ink: 'side' as const }] : []),
      { d: band(all[0], all[1], 100.5, 108), ink: 'side', w: 0.8, o: 0.85 },
    ];
  },
  at: (i, n) => middle(i, n, 65.5),
};

/* ---- Mirai: slim troughs outside, the letters run in a band of light between the scale and a ring with four points ---- */
const mirai: Dial = {
  ship: 0.95,
  fine: true,
  letters: 89.5,
  still: [
    // in the corners, outside everything that turns
    { d: BETWEEN.map((d) => arrow(d, 118.5, 129, 3.4)).join(''), ink: 'data' },
    ...glowIn(81, 97.5, 'line', 0.42),
    { d: arc(0, 360, 97.5), ink: 'line', w: 1.1 },
    { d: BETWEEN.map((m) => `${arc(m - 40, m - 5, 76)}L${at(m, 82.5)}${arc(m + 5, m + 40, 76, 'L')}`).join(''), ink: 'acc', w: 1.8 },
    { d: rays(spread(0, 5, 72).filter((d) => d % 90), 71.5, 74), ink: 'line', w: 0.8, o: 0.8 },
    { d: rays(BETWEEN, 28, 56), ink: 'line', w: 0.6, o: 0.45 },
    { d: rays(BETWEEN, 57, 64), ink: 'data', w: 1.3 },
  ],
  // the eastern half of the scale in the second colour, so the turn shows at a glance
  turn: [
    { d: rays(spread(185, 5, 35).filter((d) => d % 90 && d % 30), 94.3, 97), ink: 'acc', w: 0.9 },
    { d: rays([210, 240, 300, 330], 91.5, 97), ink: 'acc', w: 1.6 },
    { d: rays(spread(5, 5, 35).filter((d) => d % 90 && d % 30), 94.3, 97), ink: 'acc2', w: 0.9 },
    { d: rays([30, 60, 120, 150], 91.5, 97), ink: 'acc2', w: 1.6 },
  ],
  side: (i, n, level) => {
    const all = short(i, n, 32), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 100.5, 108), ink: 'side', o: 0.14 },
      ...(level > 0 ? [{ d: band(c, d, 102.4, 106.1), ink: 'side' as const }] : []),
      { d: band(all[0], all[1], 100.5, 108), ink: 'side', w: 0.8, o: 0.85 },
    ];
  },
  at: (i, n) => middle(i, n, 66),
};

/* ---- Consolidated Outland: no ring at all, only strokes and dots ---- */
const co: Dial = {
  ship: 0.94,
  still: [],
  turn: [{ d: rays(spread(0, 6, 60).filter((d) => d % 90), 93, 97), ink: 'acc2', w: 1.2 }],
  side: (i, n, level) => {
    const count = Math.max(5, Math.round(44 / n)), [a, b] = reach(i, n, 14), on = lit(i, n, count, level), step = (b - a) / (count - (n === 1 ? 0 : 1));
    return [
      { d: pieces(count).filter((k) => !on(k)).map((k) => dot(a + k * step, 85, 1.5)).join(''), ink: 'side', w: 1, o: 0.6 },
      { d: pieces(count).filter(on).map((k) => dot(a + k * step, 85, 3)).join(''), ink: 'side' },
    ];
  },
  at: (i, n) => middle(i, n, 72),
};

/* ---- Greycat: a workshop drawing. Short hatched arcs, crosses at the corners ---- */
/** not at the upper left: the heading stands there */
const CORNER = [[196, 4], [196, 196], [4, 196]];
const greycat: Dial = {
  ship: 0.9,
  still: [{ d: CORNER.map(([x, y]) => `M${x - 6} ${y}H${x + 6}M${x} ${y - 6}V${y + 6}`).join(''), ink: 'acc', w: 1.1 }],
  turn: [{ d: rays(spread(0, 3, 120).filter((d) => d % 15), 79, 82), ink: 'line', w: 0.8 }, { d: rays(spread(0, 15, 24), 77, 82), ink: 'acc', w: 1 }],
  side: (i, n, level) => {
    const all = short(i, n, 31), [c, d] = part(all, i, n, level), lines = Math.max(1, Math.floor((d - c) / 2.6));
    return [
      { d: band(all[0], all[1], 88, 97), ink: 'side', o: 0.1 },
      ...(level > 0 ? [{ d: pieces(lines).map((k) => `M${at(c + 0.6 + k * 2.6, 89)}L${at(c + 1.6 + k * 2.6, 96)}`).join(''), ink: 'side' as const, w: 2.3 }] : []),
      { d: band(all[0], all[1], 88, 97), ink: 'side', w: 1.3 },
    ];
  },
  at: (i, n) => middle(i, n, 69),
};

/* ---- Grey's Market: each side patched together from three plates that don't match, riveted at the joints ---- */
/** where each plate ends along its side, and the edges it was cut to */
const SCRAP = [[0, 0.29, 75, 90], [0.29, 0.71, 78, 94], [0.71, 1, 76, 88]] as const;
const greys: Dial = {
  ship: 0.86,
  still: [{ d: BETWEEN.map((d) => `M${at(d - 3, 80)}L${at(d + 2.5, 82)}M${at(d - 2.5, 85)}L${at(d + 3, 87)}`).join(''), ink: 'acc2', w: 2 }],
  turn: [{ d: rays(spread(0, 30, 12), 97, 101), ink: 'line', w: 1.6 }],
  side: (i, n, level) => {
    const all = reach(i, n, 14), [c, d] = part(all, i, n, level), deg = (k: number) => all[0] + (all[1] - all[0]) * k;
    const plates = (from: number, to: number) => SCRAP.map(([a, b, inner, outer]) => {
      const x = Math.max(deg(a) + 0.7, from), y = Math.min(deg(b) - 0.7, to);
      return y - x > 0.2 ? band(x, y, inner, outer) : '';
    }).join('');
    return [
      { d: plates(all[0], all[1]), ink: 'side', o: 0.18 },
      ...(level > 0 ? [{ d: plates(c, d), ink: 'side' as const, o: 0.85 }] : []),
      { d: plates(all[0], all[1]), ink: 'side', w: 1.2 },
      { d: SCRAP.map(([a, b, , outer]) => dot(deg((a + b) / 2), outer - 3, 1.1)).join(''), ink: 'ground' },
    ];
  },
  at: (i, n) => middle(i, n, 66),
};

/* ---- Tumbril: four thick plain arcs, bolted at their ends ---- */
const tumbril: Dial = {
  ship: 0.84,
  still: [{ d: BETWEEN.map((d) => dot(d, 84, 2.2)).join(''), ink: 'acc2' }],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 9), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 77, 91), ink: 'side', o: 0.26 },
      ...(level > 0 ? [{ d: band(c, d, 77, 91), ink: 'side' as const }] : [{ d: band(all[0], all[1], 77, 91), ink: 'side' as const, w: 1.5 }]),
    ];
  },
  at: (i, n) => middle(i, n, 67),
};

/* ---- Gatac: eight sides, plates in layers, bright pieces on the corners ---- */
const eight = (flat: number) => (deg: number) => flat / Math.cos((((((deg + 22.5) % 45) + 45) % 45) - 22.5) * (Math.PI / 180));
/** A piece of an eight-sided ring; the corners at 22.5, 67.5 ... stay sharp. */
const octBand = (a: number, b: number, inner: number, outer: number) => {
  const corners = spread(-382.5, 45, 26).filter((d) => d > a + 0.01 && d < b - 0.01), degs = [a, ...corners, b], o = eight(outer), i = eight(inner);
  return `M${degs.map((d) => at(d, o(d))).join('L')}L${[...degs].reverse().map((d) => at(d, i(d))).join('L')}Z`;
};
const keystone = (m: number) => `M${at(m - 9.5, eight(77.5)(m - 9.5))}L${at(m, 97)}L${at(m + 9.5, eight(77.5)(m + 9.5))}Z`;
const gatac: Dial = {
  ship: 0.95,
  fine: true,
  still: [
    { d: octBand(0, 360, 73, 92.5), ink: 'ground' },
    // the plate between two sides, and the keystone in the middle of each
    { d: RIGHT.map((m) => keystone(m)).join(''), ink: 'line', o: 0.55 },
    { d: RIGHT.map((m) => keystone(m)).join(''), ink: 'acc', w: 1 },
    { d: RIGHT.map((m) => octBand(m + 11.5, m + 41.5, 89.5, 92.5) + octBand(m + 48.5, m + 78.5, 89.5, 92.5)).join(''), ink: 'line', o: 0.8 },
    { d: RIGHT.map((m) => octBand(m + 11.5, m + 41.5, 73.5, 75) + octBand(m + 48.5, m + 78.5, 73.5, 75)).join(''), ink: 'line' },
  ],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 7), m = (all[0] + all[1]) / 2, c = part(all, i, n, level);
    // two plates to a side, left and right of its keystone; other counts have no keystone of their own
    const plates = (inner: number, outer: number, from = all[0], to = all[1]) => (n === 4 ? [[all[0], m - 10.5], [m + 10.5, all[1]]] : [all])
      .map(([a, b]) => (Math.min(b, to) - Math.max(a, from) > 0.2 ? octBand(Math.max(a, from), Math.min(b, to), inner, outer) : '')).join('');
    const lit = n === 4 ? plates(78, 87.5, ...litPart(all, i, level)) : plates(78, 87.5, ...c);
    return [
      { d: plates(78, 87.5), ink: 'side', o: level > 0 ? 0.18 : 0.3 },
      ...(level > 0 ? [{ d: lit, ink: 'side' as const, w: 5, o: 0.16 }, { d: lit, ink: 'side' as const }] : []),
      { d: plates(78, 87.5), ink: 'side', w: 0.9 },
    ];
  },
  at: (i, n) => middle(i, n, 66.5),
};
/** The lit stretch of a side of two plates: the keystone between them doesn't count as strength. */
function litPart([a, b]: [number, number], i: number, level: number): [number, number] {
  const m = (a + b) / 2, half = m - 10.5 - a, long = (2 * half * Math.max(0, Math.min(100, level))) / 100, all = long > half ? long + 21 : long;
  return fromBottom(i, 4) ? [b - all, b] : [a, a + all];
}

/* ---- Esperia: heavy arcs with stepped ends and wide gaps, a second ring outside ---- */
/** A stretch from c to d of an arc that gets thinner in two steps towards its ends a and b. */
const stepped = (a: number, b: number, c: number, d: number, r: number) => {
  const cuts: [number, number, number][] = [[a, a + 3, 1.7], [a + 3, a + 6.5, 3.4], [a + 6.5, b - 6.5, 5.2], [b - 6.5, b - 3, 3.4], [b - 3, b, 1.7]];
  const run = cuts.map(([x, y, h]) => [Math.max(x, c), Math.min(y, d), h] as const).filter(([x, y]) => y - x > 0.05);
  const out = run.map(([x, y, h], k) => arc(x, y, r + h, k ? 'L' : 'M')).join(''), back = [...run].reverse().map(([x, y, h]) => arc(y, x, r - h, 'L')).join('');
  return run.length ? `${out}${back}Z` : '';
};
const esperia: Dial = {
  ship: 0.86,
  still: [{ d: BETWEEN.map((d) => arc(d + 6, d + 84, 91)).join(''), ink: 'line', w: 1.4 }],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 13), [c, d] = part(all, i, n, level), whole = n === 1 ? band(0, 360, 77.5, 87) : stepped(all[0], all[1], all[0], all[1], 82);
    return [
      { d: whole, ink: 'side', o: 0.26 },
      ...(level > 0 ? [{ d: n === 1 ? band(c, d, 77.5, 87) : stepped(all[0], all[1], c, d, 82), ink: 'side' as const }] : [{ d: whole, ink: 'side' as const, w: 1.3 }]),
    ];
  },
  at: (i, n) => middle(i, n, 69),
};

/* ---- Vanduul: a slim split ring; in the middle of each side it grows into a spike, which fills with the side ---- */
const vanduul: Dial = {
  ship: 0.95,
  fine: true,
  still: [
    { d: arc(0, 360, 77), ink: 'soft', w: 0.9 },
    { d: BETWEEN.map((d) => `M${at(d, 66)}L${at(d + 1.7, 82)}L${at(d, 91)}L${at(d - 1.7, 82)}Z`).join(''), ink: 'acc2' },
  ],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 12), [c, d] = part(all, i, n, level), m = (i * 360) / n;
    // 1 on the spike's line, 0 where the plain ring begins
    const rise = (x: number) => (n === 1 ? 0 : Math.max(0, 1 - Math.abs(x - m) / 10) ** 3);
    const out = (x: number) => 88.5 + 16 * rise(x), inn = (x: number) => 82.5 - 8 * rise(x);
    return [
      { d: shape(all[0], all[1], inn, out, 1), ink: 'side', o: level > 0 ? 0.2 : 0.32 },
      ...(level > 0 ? [{ d: shape(c, d, inn, out, 1), ink: 'side' as const }] : []),
      { d: shape(all[0], all[1], inn, out, 1), ink: 'side', w: 0.8, o: 0.9 },
      ...(n > 1 ? [{ d: rays([m], 77, 97), ink: 'ground' as const, w: 1.2 }] : []),
    ];
  },
  at: (i, n) => middle(i, n, 67),
};

const DIALS: Record<string, Dial> = { aopoa, banu, anvil, drake, origin, aegis, rsi, crusader, misc, mirai, co, greycat, greys, tumbril, gatac, esperia, vanduul };
export const dialOf = (theme: string): Dial | null => DIALS[theme] ?? null;
