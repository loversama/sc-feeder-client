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
  /** Strength of the light round a fine drawing; less for a pale ship, or the light covers its lines. Without it 1.15. */
  glow?: number;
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
    const flank = n === 4 && i % 2 === 1, [inner, outer] = flank ? [28, 68] : [48, 78], all = short(i, n, 41), [a, b] = all, m = (a + b) / 2;
    const wedge = n === 1 ? band(a, b, inner, outer) : `${arc(a, m - 4, outer)}L${at(m, outer + 5)}L${at(m + 4, outer)}${turnTo(b, outer, true)}${arc(b, a, inner, 'L')}Z`;
    const r = inner + ((outer - inner) * Math.max(0, Math.min(100, level))) / 100;
    return [
      { d: wedge, ink: 'side', o: level > 0 ? 0.12 : 0.26 },
      ...(level > 0 ? [{ d: band(a, b, inner, r), ink: 'side' as const, o: 0.42 }, { d: arc(a, b, r - 0.8), ink: 'side' as const, w: 1.8 }] : []),
      { d: wedge, ink: 'side', w: 1.2 },
    ];
  },
  at: (i, n) => middle(i, n, n === 4 && i % 2 === 1 ? 53 : 68.5),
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

/* ---- Origin: many short round strokes close together, nothing else on the ring ---- */
const origin: Dial = {
  ship: 0.98,
  fine: true,
  glow: 0.72,
  still: [],
  turn: [],
  side: (i, n, level) => {
    const count = Math.max(12, Math.round(92 / n)), [a, b] = reach(i, n, 13), on = lit(i, n, count, level), step = (b - a) / count;
    const stroke = (k: number) => rays([a + (k + 0.5) * step], 80, 88);
    const all = pieces(count);
    return [
      { d: all.filter((k) => !on(k)).map(stroke).join(''), ink: 'side', w: 2.9, o: level > 0 ? 0.27 : 0.6, round: true },
      { d: all.filter(on).map(stroke).join(''), ink: 'side', w: 2.9, round: true },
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

/* ---- Crusader: slim lit troughs, the flanks close to the ship, front and rear further out; two short wings on the ring ---- */
const crusader: Dial = {
  ship: 0.96,
  fine: true,
  glow: 0.72,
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

/* ---- Consolidated Outland: each side three clean plates, the middle one stepped out; lime strokes in the gaps and on one thin closed ring ---- */
/** where each plate begins and ends along its side, and its two edges */
const STEPS = [[0, 0.27, 74, 86], [0.27, 0.73, 78, 90.5], [0.73, 1, 74, 86]] as const;
const co: Dial = {
  ship: 0.94,
  fine: true,
  glow: 0.72,
  still: [
    { d: spread(0, 7.5, 48).map((d) => arc(d, d + 4.6, 52)).join(''), ink: 'acc2', w: 0.8, o: 0.75 },
    { d: BETWEEN.map((m) => [-1.7, 1.7].map((x) => `M${at(m + x, 77)}L${at(m + x, 85.5)}`).join('')).join(''), ink: 'acc2', w: 1.8 },
  ],
  turn: [
    { d: rays(spread(0, 6, 60).filter((d) => d % 30), 94, 96.8), ink: 'acc2', w: 0.9 },
    { d: rays(spread(0, 30, 12).filter((d) => d % 90), 92.8, 97.2), ink: 'acc2', w: 1.5 },
  ],
  side: (i, n, level) => {
    const all = reach(i, n, 15), c = part(all, i, n, level), deg = (k: number) => all[0] + (all[1] - all[0]) * k;
    const plates = (from: number, to: number) => STEPS.map(([a, b, inner, outer]) => {
      const x = Math.max(deg(a) + 0.6, from), y = Math.min(deg(b) - 0.6, to);
      return y - x > 0.2 ? band(x, y, inner, outer) : '';
    }).join('');
    return [
      { d: plates(...all), ink: 'side', o: level > 0 ? 0.2 : 0.3 },
      ...(level > 0 ? [{ d: plates(...c), ink: 'side' as const, o: 0.9 }] : []),
      { d: plates(...all), ink: 'side', w: 1.1 },
    ];
  },
  at: (i, n) => middle(i, n, 67.5),
};

/* ---- Greycat: a workshop drawing. Bold sides inside a fine closed scale, long marks on the diagonals, crosses where it is measured ---- */
const cross = (x: number, y: number, r: number) => `M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}`;
/** not at the upper left: the heading stands there */
const CORNER = [[194, 6], [194, 194], [6, 194]];
const greycat: Dial = {
  ship: 0.97,
  fine: true,
  glow: 0.72,
  still: [
    { d: CORNER.map(([x, y]) => cross(x, y, 6)).join(''), ink: 'line', w: 0.9 },
    { d: [40, 54].flatMap((r) => [cross(100 - r, 100, 3), cross(100 + r, 100, 3)]).join(''), ink: 'line', w: 0.8 },
    { d: rays(BETWEEN, 58, 98), ink: 'line', w: 0.9 },
    { d: rays(BETWEEN, 78, 88), ink: 'acc', w: 1.4 },
  ],
  turn: [
    { d: rays(spread(0, 2, 180).filter((d) => d % 10), 93.5, 97.5), ink: 'line', w: 0.7 },
    { d: rays(spread(0, 10, 36).filter((d) => d % 30), 92.5, 97.5), ink: 'acc2', w: 0.9 },
    { d: rays(spread(0, 30, 12).filter((d) => d % 90), 90.5, 98), ink: 'acc', w: 1.3 },
  ],
  side: (i, n, level) => {
    const all = reach(i, n, 14), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 79.5, 87.5), ink: 'side', o: level > 0 ? 0.12 : 0.32 },
      ...(level > 0 ? [{ d: band(c, d, 79.5, 87.5), ink: 'side' as const, o: 0.9 }] : []),
      { d: band(all[0], all[1], 79.5, 87.5), ink: 'side', w: 0.9 },
    ];
  },
  at: (i, n) => middle(i, n, 69.5),
};

/* ---- Grey's Market: sides patched from whatever was there. No two alike: crooked cuts, plates that overlap, stitches over the joints ---- */
/** per side: where a plate begins and ends (0 to 1), its two edges, and how far its cuts lean (degrees at the inner edge) */
const PATCHES: [number, number, number, number, number, number][][] = [
  [[0, 0.34, 77, 88, 2, -2.5], [0.3, 0.62, 74, 92, -2, 1.5], [0.6, 1, 79, 89, 1.5, -3]],
  [[0, 0.52, 76, 91, 3, 1], [0.5, 0.71, 79, 86, 1, -2], [0.69, 1, 75, 89, -2, -1]],
  [[0, 0.24, 78, 87, 1, 2], [0.22, 0.55, 75, 90, 2, -1.5], [0.53, 0.8, 78, 92, -1.5, 2], [0.78, 1, 76, 87, 2, -2]],
  [[0, 0.4, 75, 87, 1, -2], [0.38, 1, 77, 91, -2, -3]],
];
const greys: Dial = {
  ship: 0.92,
  fine: true,
  glow: 0.72,
  still: [
    // the gaps held together with wire
    { d: BETWEEN.map((d) => `M${at(d - 4, 79)}L${at(d + 4, 83)}L${at(d - 4, 86)}L${at(d + 4, 89)}`).join(''), ink: 'acc2', w: 1.3 },
    { d: arc(-52, 74, 95) + arc(81, 168, 95) + arc(172, 297, 95), ink: 'line', w: 0.9 },
  ],
  turn: [{ d: rays(spread(0, 10, 36).filter((d) => d % 30 && d % 70), 95, 98), ink: 'line', w: 1 }, { d: rays(spread(0, 30, 12).filter((d) => d % 90), 94, 100), ink: 'line', w: 2 }],
  side: (i, n, level) => {
    const all = reach(i, n, 15), [c, d] = part(all, i, n, level), deg = (k: number) => all[0] + (all[1] - all[0]) * k, set = PATCHES[i % 4];
    const plates = (from: number, to: number) => set.map(([a, b, inner, outer, lean, tilt]) => {
      const x = Math.max(deg(a), from), y = Math.min(deg(b), to);
      if (y - x < 0.4) return '';
      // a cut made by the strength is straight; only the plate's own ends lean
      const p = x > deg(a) ? x : x + lean, q = y < deg(b) ? y : y + tilt;
      return q - p > 0.2 ? `${arc(x, y, outer)}${arc(q, p, inner, 'L')}Z` : '';
    }).join('');
    const seams = set.slice(1).map(([a], k) => { const m = deg(a) + 0.6; return [79.5 + k, 83.5 + k].map((r) => `M${at(m - 2.6, r - 0.8)}L${at(m + 2.6, r + 0.8)}`).join(''); }).join('');
    return [
      { d: plates(...all), ink: 'side', o: level > 0 ? 0.17 : 0.28 },
      ...(level > 0 ? [{ d: plates(c, d), ink: 'side' as const, o: 0.82 }] : []),
      { d: plates(...all), ink: 'side', w: 1.1 },
      { d: seams, ink: 'ground', w: 2.6 },
      { d: seams, ink: 'side', w: 1.1 },
    ];
  },
  at: (i, n) => middle(i, n, 66),
};

/* ---- Tumbril: four plain solid arcs with bolts between them, a rust circle inside ---- */
const tumbril: Dial = {
  ship: 0.97,
  fine: true,
  still: [{ d: BETWEEN.map((d) => dot(d, 83.5, 1.9)).join(''), ink: 'acc2' }],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 9), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 80, 87), ink: 'side', o: level > 0 ? 0.24 : 0.4 },
      ...(level > 0 ? [{ d: band(c, d, 80, 87), ink: 'side' as const }] : [{ d: band(all[0], all[1], 80, 87), ink: 'side' as const, w: 1.1 }]),
    ];
  },
  at: (i, n) => middle(i, n, 70.5),
};

/* ---- Kruger: every side in a slim ivory case, filled to its strength ---- */
const kruger: Dial = {
  ship: 0.95,
  fine: true,
  glow: 0.72,
  still: [],
  turn: [],
  side: (i, n, level) => {
    const all = short(i, n, 34.8), [c, d] = part(all, i, n, level);
    return [
      { d: band(all[0], all[1], 80, 88), ink: 'side', o: level > 0 ? 0.13 : 0.3 },
      ...(level > 0 ? [{ d: band(c, d, 81.6, 86.4), ink: 'side' as const }] : []),
      { d: band(all[0], all[1], 80, 88), ink: 'acc2', w: 0.9 },
    ];
  },
  at: (i, n) => middle(i, n, 70.5),
};

/* ---- Gatac: eight sides, plates in layers, bright pieces on the corners ---- */
const eight = (flat: number) => (deg: number) => flat / Math.cos((((((deg + 22.5) % 45) + 45) % 45) - 22.5) * (Math.PI / 180));
/** A piece of an eight-sided ring; the corners at 22.5, 67.5 ... stay sharp. */
const octBand = (a: number, b: number, inner: number, outer: number) => {
  const corners = spread(-382.5, 45, 26).filter((d) => d > a + 0.01 && d < b - 0.01), degs = [a, ...corners, b], o = eight(outer), i = eight(inner);
  return `M${degs.map((d) => at(d, o(d))).join('L')}L${[...degs].reverse().map((d) => at(d, i(d))).join('L')}Z`;
};
const keystone = (m: number) => `M${at(m - 7.5, eight(77.5)(m - 7.5))}L${at(m, 95)}L${at(m + 7.5, eight(77.5)(m + 7.5))}Z`;
const gatac: Dial = {
  ship: 0.95,
  fine: true,
  glow: 0.72,
  still: [
    { d: octBand(0, 360, 73, 92.5), ink: 'ground' },
    // closed all round: the layers run on under the keystones and between the sides
    { d: octBand(0, 360, 76.5, 88), ink: 'line', o: 0.34 },
    { d: octBand(0, 360, 89.5, 92.5), ink: 'line', o: 0.8 },
    { d: octBand(0, 360, 73.5, 75), ink: 'line' },
    { d: RIGHT.map((m) => keystone(m)).join(''), ink: 'ground' },
    { d: RIGHT.map((m) => keystone(m)).join(''), ink: 'line', o: 0.55 },
    { d: RIGHT.map((m) => keystone(m)).join(''), ink: 'acc', w: 1 },
  ],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 7), m = (all[0] + all[1]) / 2, c = part(all, i, n, level);
    // two plates to a side, left and right of its keystone; other counts have no keystone of their own
    const plates = (inner: number, outer: number, from = all[0], to = all[1]) => (n === 4 ? [[all[0], m - 8.4], [m + 8.4, all[1]]] : [all])
      .map(([a, b]) => (Math.min(b, to) - Math.max(a, from) > 0.2 ? octBand(Math.max(a, from), Math.min(b, to), inner, outer) : '')).join('');
    const lit = n === 4 ? plates(78.5, 86.5, ...litPart(all, i, level)) : plates(78.5, 86.5, ...c);
    return [
      { d: plates(78.5, 86.5), ink: 'side', o: level > 0 ? 0.24 : 0.4 },
      ...(level > 0 ? [{ d: lit, ink: 'side' as const, w: 5, o: 0.16 }, { d: lit, ink: 'side' as const }] : []),
      { d: plates(78.5, 86.5), ink: 'side', w: 0.9 },
    ];
  },
  at: (i, n) => middle(i, n, 66.5),
};
/** The lit stretch of a side of two plates: the keystone between them doesn't count as strength. */
function litPart([a, b]: [number, number], i: number, level: number): [number, number] {
  const m = (a + b) / 2, half = m - 8.4 - a, long = (2 * half * Math.max(0, Math.min(100, level))) / 100, all = long > half ? long + 16.8 : long;
  return fromBottom(i, 4) ? [b - all, b] : [a, a + all];
}

/* ---- Esperia: glowing line drawing on dark glass. Slim smooth sides, a second fine contour around each ---- */
const esperia: Dial = {
  ship: 0.97,
  fine: true,
  still: [{ d: arc(0, 360, 75), ink: 'soft', w: 0.8 }],
  turn: [],
  side: (i, n, level) => {
    const all = reach(i, n, 11), [c, d] = part(all, i, n, level), whole = band(all[0], all[1], 80, 85.5);
    // the contour: open towards the ship, its corners cut
    const line = n === 1 ? arc(0, 360, 88.5) : `M${at(all[0] - 1.2, 79)}L${at(all[0] - 1.2, 86)}L${at(all[0] + 1, 88.5)}${turnTo(all[1] - 1, 88.5, true)}L${at(all[1] + 1.2, 86)}L${at(all[1] + 1.2, 79)}`;
    return [
      { d: whole, ink: 'side', o: level > 0 ? 0.2 : 0.36 },
      ...(level > 0 ? [{ d: arc(c, d, 82.7), ink: 'side' as const, w: 12, o: 0.14 }, { d: band(c, d, 80, 85.5), ink: 'side' as const }] : []),
      { d: line, ink: 'side', w: 0.9, o: 0.8 },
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

const DIALS: Record<string, Dial> = { kruger, banu, origin, aegis, crusader, misc, mirai, co, greycat, greys, tumbril, gatac, esperia, vanduul };
/**
 * Makers that keep the plain ring: every side stays full and bold, what it has lost is dimmer. The number is how many pieces a side
 * has in that maker's drawing (0: one piece) and how wide the gap between two of them is, in degrees.
 */
const DIMMED: Record<string, [pieces: number, gap: number]> = { drake: [10, 1.34], anvil: [5, 1.77], rsi: [0, 0], aopoa: [0, 0], argo: [0, 0] };
export const LOST = 0.45;
/** The wedge in which side i of n still holds, as a clip in a dial's units. null: this look doesn't dim, or nothing is lost. `between`: degrees between two sides. */
export const holding = (theme: string, i: number, n: number, level: number, between = 5): string | null => {
  const d = DIMMED[theme];
  if (!d || n < 2 || level <= 0 || level >= 100) return null;
  const all = reach(i, n, between), [count, gap] = between !== 5 || n !== 4 ? [0, 0] : d, step = (all[1] - all[0] + gap) / (count || 1);
  let [a, b] = part(all, i, n, level);
  if (count) {
    const k = Math.min(count, Math.max(1, Math.round((level * count) / 100)));
    if (k === count) return null;
    if (fromBottom(i, n)) a = all[1] - k * step + gap / 2;
    else b = all[0] + k * step - gap / 2;
  }
  // a little past the side's own ends, never past the edge of what holds
  if (fromBottom(i, n)) b += 2.5;
  else a -= 2.5;
  return `M100 100L${spread(0, 1, 5).map((k) => at(a + ((b - a) * k) / 4, 150)).join('L')}Z`;
};

export const dialOf = (theme: string): Dial | null => DIALS[theme] ?? null;
