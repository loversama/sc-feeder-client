/**
 * Org and Party with one to three people: where each Pilot-page panel stands. Every ship or person is a column
 * with the same rows, so what is the same kind lines up across them. One alone on a wide page gets three lanes.
 * Pure, in pixels; no Vue in here.
 */
export const FEW = 3;
export const GAP = 8;

export type Kind = 'cam' | 'vitals' | 'ship' | 'gear' | 'flight' | 'weapons' | 'fuel' | 'systems' | 'log' | 'foot';
/** What one column has to show. `crew`: how many cam and vitals panels; `vitals`: which of them share any. */
export type Unit = { crew: number; vitals: number[]; has: ReadonlySet<Kind>; /** which aboard have no picture to show */ dark: number[]; /** rows in its Weapons panel */ guns: number };
export type Block = { unit: number; kind: Kind; /** which aboard, for cam and vitals */ n: number; x: number; y: number; w: number; h: number };
export type Page = { height: number; blocks: Block[] };

export const VITALS_H = 150;
const LOW_VITALS = 126;
/** A name over NO SIGNAL: header and one line. */
const STRIP = 56;
const FOOT_H = 46, LOG_MIN = 110, NAME_H = 74, FUEL_H = 112;
/** A crew member's own camera and vitals, side by side with the others', are no narrower than this. */
const MATE_MIN = 170;
/** Weapons never scrolls: every row of guns has its room, the countermeasures under them. */
const dim = (u: Unit) => u.dark.length === u.crew;
const gunsHigh = (u: Unit) => Math.max(150, 96 + 38 * u.guns);
/** A column narrower than this cannot stand beside another one. */
const COLUMN_MIN = 340;

type Range = [min: number, max: number];
/** Under this width Flight puts its cells in two lines. */
const FLIGHT_NARROW = 280, FLIGHT_HIGH = 290;
/** The lowest the ring and Flight stay readable. */
const SQUEEZED = 198;
const RANGE: Record<Exclude<Kind, 'cam' | 'vitals'>, Range> = {
  ship: [230, 440], gear: [330, 600], flight: [230, 390], weapons: [130, 230], fuel: [90, 230], systems: [130, 300], log: [LOG_MIN, 4000], foot: [FOOT_H, FOOT_H],
};
const camRange = (w: number, across: number, filmed: boolean): Range => {
  if (!filmed) return [STRIP, STRIP];
  const whole = Math.round(((w - (across - 1) * GAP) / across) * (9 / 16)) + 30;
  return [Math.min(170, whole), Math.min(400, whole)];
};

/**
 * Rows of kinds, top to bottom, for a column this wide. Where Fuel is named in no row, it stands under Weapons.
 * `aboard`: the largest crew; theirs stand side by side, each one's vitals under their camera.
 * `walks`: somebody is on foot. Their figure reaches down from the ship's row, so no name or vitals may stand there.
 */
function rowsFor(w: number, h: number, aboard: number, walks: boolean, blind: boolean): Kind[][] {
  // nobody has a picture: the names are low strips across the column, and the room is everything else's
  if (blind && !(aboard > 1 && w / aboard >= MATE_MIN) && w >= 480) {
    if (w >= 880 && h > 0 && h < 900 && !walks) return [['cam'], ['vitals', 'ship', 'flight'], ['weapons', 'fuel', 'systems']];
    if (w >= 540 && h < 700) return [['cam'], ['vitals', 'systems'], ['ship', 'flight'], ['weapons', 'fuel']];
    return [['cam'], ['vitals'], ['ship', 'flight'], w < 720 ? ['weapons', 'systems'] : ['weapons', 'fuel', 'systems']];
  }
  if (aboard > 1 && w / aboard >= MATE_MIN) return [['cam'], ['vitals'], ...(w >= 720 ? [['ship', 'flight'], ['weapons', 'fuel', 'systems']] : w >= 480 ? [['ship', 'flight'], ['weapons', 'systems']] : [['ship'], ['flight'], ['weapons', 'fuel'], ['systems']]) as Kind[][]];
  // (`h` 0: one of several standing one after another; their vitals belong at the top)
  if (w >= 880 && h > 0 && h < 900 && !walks) return [['cam', 'ship', 'flight'], ['vitals', 'weapons', 'fuel', 'systems']];
  if (w >= 540 && h < 700) return [['cam', 'vitals', 'systems'], ['ship', 'flight'], ['weapons', 'fuel']];
  // under 720 wide, three side by side would cut the guns' names: Fuel goes under Weapons
  if (w >= 480 && w < 720) return [['cam', 'vitals'], ['ship', 'flight'], ['weapons', 'systems']];
  if (w >= 480) return [['cam', 'vitals'], ['ship', 'flight'], ['weapons', 'fuel', 'systems']];
  return [['cam'], ['vitals'], ['ship'], ['flight'], ['weapons', 'fuel'], ['systems']];
}

/** Hands out `spare` pixels up to each one's most. Returns what is left. */
function grow(sizes: number[], ranges: Range[], spare: number): number {
  let left = Math.max(0, spare);
  const want = ranges.reduce((a, r, i) => a + Math.max(0, r[1] - sizes[i]), 0);
  if (!want) return left;
  const part = Math.min(1, left / want);
  ranges.forEach((r, i) => {
    const more = Math.floor(Math.max(0, r[1] - sizes[i]) * part);
    sizes[i] += more;
    left -= more;
  });
  return left;
}

/**
 * No picture beside people who have one: a low strip with the name, never a grey box. Their vitals move up under it,
 * or take the room beside and under it.
 */
function strips(blocks: Block[], u: Unit, unit: number) {
  const of = (kind: Kind, n: number) => blocks.find((b) => b.unit === unit && b.kind === kind && b.n === n);
  for (const n of u.dark) {
    const cam = of('cam', n), v = of('vitals', n);
    if (!cam || !v || cam.h <= STRIP) continue;
    const y = cam.y + STRIP + GAP;
    if (v.x === cam.x && v.y > cam.y && !blocks.some((b) => b.unit === unit && b.x === cam.x && b.y > cam.y && b.y < v.y)) {
      v.h += v.y - y;
    } else if (v.y === cam.y && u.crew === 1) {
      const x = Math.min(cam.x, v.x);
      cam.w = v.w = Math.max(cam.x + cam.w, v.x + v.w) - x;
      cam.x = v.x = x;
      v.h -= STRIP + GAP;
    } else continue;
    v.y = y;
    cam.h = STRIP;
  }
}

/** One column of rows, or several side by side that share the rows' heights. */
function columns(units: Unit[], w: number, h: number, filmed: boolean): Page {
  const cw = Math.floor((w - (units.length - 1) * GAP) / units.length);
  const aboard = Math.max(...units.map((u) => u.crew));
  const rows = rowsFor(cw, h, aboard, units.some((u) => u.has.has('gear')), !filmed);
  const mates = aboard > 1 && cw / aboard >= MATE_MIN;
  // one narrow column (not the strips over two columns that a page without pictures has)
  const stacked = rows[0].length === 1 && (filmed || mates || cw < 480);
  const abreast = cw / aboard >= MATE_MIN && stacked;
  const paired = !rows.some((row) => row.includes('fuel'));
  const many = (u: Unit) => (abreast ? VITALS_H : u.vitals.length * VITALS_H + Math.max(0, u.vitals.length - 1) * GAP);
  const kindsIn = (u: Unit, row: Kind[]) =>
    row.flatMap((k): Kind[] => {
      if (k === 'cam') return ['cam'];
      if (k === 'vitals') return u.vitals.length ? ['vitals'] : [];
      if (k === 'ship') return u.has.has('ship') ? ['ship'] : u.has.has('gear') ? ['gear'] : [];
      if (k === 'weapons' && paired) return u.has.has('weapons') || u.has.has('fuel') ? [k] : [];
      return u.has.has(k) ? [k] : [];
    });
  const used = rows.filter((row) => units.some((u) => kindsIn(u, row).length));
  // the figure of somebody on foot reaches over the rows where a ship has its ring and Flight
  const half = units.some((u) => u.dark.length);
  const range = used.map((row): Range => {
    const each = units.flatMap((u) =>
      kindsIn(u, row).filter((k) => k !== 'gear').map((k): Range => {
        if (k === 'cam') return camRange(cw / row.length, u.crew, filmed);
        // without pictures the bars may stand lower, so that the page needn't scroll
        if (k === 'vitals') return [!filmed && !stacked && u.vitals.length === 1 ? LOW_VITALS : many(u), many(u)];
        if (k === 'weapons') {
          const under = paired && u.has.has('fuel') ? FUEL_H + GAP : 0;
          const least = u.has.has('weapons') ? gunsHigh(u) + under : FUEL_H;
          return [least, Math.max(least, RANGE.weapons[1] + under)];
        }
        if (k === 'flight' && cw / row.length < FLIGHT_NARROW) return [FLIGHT_HIGH, RANGE.flight[1]];
        if (k === 'systems' && !filmed && !stacked) return [LOW_VITALS, RANGE.systems[1]];
        return RANGE[k as keyof typeof RANGE];
      }),
    );
    if (!each.length) each.push([230, RANGE.gear[1]]); // the figure shrinks before the page scrolls
    // somebody without a picture beside others with one: their strip stands over their vitals, in the same room
    const least = filmed && half && row.includes('cam') && row.includes('vitals') ? STRIP + GAP + LOW_VITALS : 0;
    return [Math.max(least, ...each.map((r) => r[0])), Math.max(least, ...each.map((r) => r[1]))];
  });
  const sizes = range.map((r) => r[0]);
  const logs = units.some((u) => u.has.has('log'));
  const foot = units.some((u) => u.has.has('foot')) ? FOOT_H + GAP : 0;
  const fixed = () => sizes.reduce((a, s) => a + s + GAP, 0) + foot;
  // the camera gets its whole picture first, then the others grow, and what happened has the rest: without room
  // for a few lines of it, it is left out before the page scrolls
  const cam = used.findIndex((row) => row.includes('cam'));
  if (cam >= 0) sizes[cam] += Math.max(0, Math.min(range[cam][1] - sizes[cam], h - fixed() - (logs ? LOG_MIN : 0)));
  grow(sizes, range, h - fixed() - (logs ? LOG_MIN : 0));
  // too little left for what happened: the panels take it, so that no hole stays
  // (`fixed` counts one gap more than there are)
  const rest = h - fixed() + GAP;
  if (rest > 0 && (!logs || rest < LOG_MIN + GAP)) {
    // a strip of names stays one
    const names = filmed ? -1 : used.findIndex((row) => row.length === 1 && row[0] === 'cam');
    const all = sizes.reduce((a, s, i) => a + (i === names ? 0 : s), 0);
    sizes.forEach((s, i) => (sizes[i] += i === names ? 0 : Math.floor((rest * s) / all)));
  }
  // a little too high (the names row above the wall takes its room): the ring's row gives way rather than the page scrolling
  const over = fixed() - GAP - h;
  const ring = used.findIndex((row) => row.includes('ship'));
  if (over > 0 && ring >= 0 && sizes[ring] - over >= SQUEEZED) sizes[ring] -= over;
  const height = Math.max(h, fixed() - GAP);
  const top = sizes.map((_, i) => sizes.slice(0, i).reduce((a, s) => a + s + GAP, 0));
  const blocks: Block[] = [];
  units.forEach((u, unit) => {
    // somebody without a foot has its room too: all columns end on one line
    const end = height - (u.has.has('foot') ? foot : 0);
    const x0 = unit * (cw + GAP);
    const put = (kind: Kind, x: number, y: number, bw: number, bh: number, n = 0) => blocks.push({ unit, kind, n, x: x0 + x, y, w: bw, h: bh });
    const walks = u.has.has('gear');
    const gearRow = walks ? used.findIndex((row) => row.includes('ship')) : -1;
    let next = 0;
    used.forEach((row, r) => {
      if (walks && gearRow >= 0 && r >= gearRow) return;
      const kinds = kindsIn(u, row);
      if (!kinds.length) return;
      const each = Math.floor((cw - (kinds.length - 1) * GAP) / kinds.length);
      kinds.forEach((kind, i) => {
        const x = i * (each + GAP), bw = i === kinds.length - 1 ? cw - x : each;
        if (kind === 'cam') {
          const one = Math.floor((bw - (u.crew - 1) * GAP) / u.crew);
          for (let n = 0; n < u.crew; n++) put(kind, x + n * (one + GAP), top[r], one, sizes[r], n);
        } else if (kind === 'vitals' && abreast) {
          const one = Math.floor((bw - (u.crew - 1) * GAP) / u.crew);
          u.vitals.forEach((n) => put(kind, x + n * (one + GAP), top[r], one, sizes[r], n));
        } else if (kind === 'weapons' && paired && u.has.has('fuel')) {
          if (!u.has.has('weapons')) put('fuel', x, top[r], bw, sizes[r]);
          else {
            put('weapons', x, top[r], bw, sizes[r] - FUEL_H - GAP);
            put('fuel', x, top[r] + sizes[r] - FUEL_H, bw, FUEL_H);
          }
        } else if (kind === 'vitals') {
          // beside the camera they share its height, else each has its own
          const one = stacked ? VITALS_H : Math.floor((sizes[r] - (u.vitals.length - 1) * GAP) / u.vitals.length);
          u.vitals.forEach((n, j) => put(kind, x, top[r] + j * (one + GAP), bw, one, n));
        }
        else put(kind, x, top[r], bw, sizes[r]);
      });
      next = top[r] + sizes[r] + GAP;
    });
    if (gearRow >= 0) {
      // figure beside what happened where the column has the width, over it where it has not
      const y = top[gearRow];
      const beside = cw >= 620 && u.has.has('log');
      const half = Math.floor((cw - GAP) / 2);
      const room = end - y;
      const under = u.has.has('log') && room - RANGE.gear[0] - GAP >= LOG_MIN;
      const high = beside || !under ? room : Math.min(RANGE.gear[1], room - LOG_MIN - GAP);
      put('gear', 0, y, beside ? half : cw, high);
      if (beside) put('log', half + GAP, y, cw - half - GAP, high);
      else if (under) put('log', 0, y + high + GAP, cw, room - high - GAP);
    } else if (u.has.has('log') && end - next >= LOG_MIN) put('log', 0, next, cw, end - next);
    // somebody who shares little: their last row reaches down to the others' foot, no hole stays under it
    if (filmed) strips(blocks, u, unit);
    const own = blocks.filter((b) => b.unit === unit);
    const low = Math.max(...own.map((b) => b.y + b.h));
    if (end > low) for (const b of own) if (b.y + b.h === low && !(b.kind === 'cam' && u.dark.includes(b.n))) b.h = end - b.y;
    if (u.has.has('foot')) put('foot', 0, height - FOOT_H, cw, FOOT_H);
  });
  return { height, blocks };
}

const PAIR = 440;

/** One alone on a wide page: cam and vitals | ship or figure and its guns | Flight and systems. */
function lanes(u: Unit, w: number, h: number, filmed: boolean): Page {
  const foot = u.has.has('foot') ? FOOT_H + GAP : 0;
  const walks = u.has.has('gear');
  // one item of a lane: panels side by side
  type Item = Kind[];
  const one = (k: Kind): Item[] => (u.has.has(k) ? [[k]] : []);
  const crew: Item[] = [['cam'], ...(u.vitals.length ? [['vitals'] as Item] : [])];
  const arms: Kind[] = (['weapons', 'fuel'] as const).filter((k) => u.has.has(k));
  const plan: Item[][] = walks
    ? [crew, [['gear']], one('log')]
    : [[...crew, ...one('log')], [...one('ship'), ...(arms.length > 1 && w / 3 < PAIR ? arms.map((k): Item => [k]) : arms.length ? [arms] : [])], [...one('flight'), ...one('systems')]];
  const there = plan.filter((l) => l.length);
  const width = Math.floor((w - (there.length - 1) * GAP) / there.length);
  const across = Math.min(u.crew, Math.max(1, Math.floor(width / MATE_MIN)));
  const lines = (n: number) => Math.ceil(n / across);
  const stack = (n: number, high: number) => lines(n) * high + (lines(n) - 1) * GAP;
  const rangeOf = (item: Item): Range => {
    const k = item[0];
    if (k === 'cam') {
      const each = camRange(width, across, filmed);
      return [stack(u.crew, each[0]), stack(u.crew, each[1])];
    }
    if (k === 'vitals') return [stack(u.vitals.length, VITALS_H), stack(u.vitals.length, VITALS_H)];
    if (k === 'weapons') return [gunsHigh(u), Math.max(gunsHigh(u), RANGE.weapons[1])];
    return RANGE[k as keyof typeof RANGE];
  };
  const need = (lane: Item[]) => lane.reduce((a, i) => a + rangeOf(i)[0] + GAP, -GAP);
  // without room for a few lines of it, what happened is left out before the page scrolls
  const fits = there.map((lane) => (lane.length > 1 && need(lane) + foot > h ? lane.filter(([k]) => k !== 'log') : lane));
  const height = Math.max(h, ...fits.map((l) => need(l) + foot));
  const blocks: Block[] = [];
  fits.forEach((lane, i) => {
    const x = i * (width + GAP), bw = i === fits.length - 1 ? w - x : width;
    const ranges = lane.map(rangeOf);
    const sizes = ranges.map((r) => r[0]);
    const left = grow(sizes, ranges.map((r, j): Range => (lane[j][0] === 'log' ? [r[0], r[0]] : r)), height - foot - need(lane));
    // what is left goes to the one that can use it: what happened, else the ring or figure, else the last
    const filler = ['log', 'ship', 'gear', 'flight', 'systems', filmed ? 'cam' : 'vitals'].map((k) => lane.findIndex(([x]) => x === k)).find((j) => j >= 0) ?? lane.length - 1;
    sizes[filler] += left;
    let y = 0;
    lane.forEach((item, j) => {
      const [kind] = item;
      const put = (k: Kind, n: number, px: number, py: number, pw: number, ph: number) => blocks.push({ unit: 0, kind: k, n, x: px, y: py, w: pw, h: ph });
      if (kind === 'cam' || kind === 'vitals') {
        const who = kind === 'cam' ? [...Array(u.crew).keys()] : u.vitals;
        const high = Math.floor((sizes[j] - (lines(who.length) - 1) * GAP) / lines(who.length));
        who.forEach((n, m) => {
          const inLine = Math.min(across, who.length - Math.floor(m / across) * across);
          const each = Math.floor((bw - (inLine - 1) * GAP) / inLine);
          put(kind, n, x + (m % across) * (each + GAP), y + Math.floor(m / across) * (high + GAP), each, high);
        });
      } else {
        const each = Math.floor((bw - (item.length - 1) * GAP) / item.length);
        item.forEach((k, m) => put(k, 0, x + m * (each + GAP), y, m === item.length - 1 ? bw - m * (each + GAP) : each, sizes[j]));
      }
      y += sizes[j] + GAP;
    });
  });
  if (u.has.has('foot')) blocks.push({ unit: 0, kind: 'foot', n: 0, x: 0, y: height - FOOT_H, w, h: FOOT_H });
  if (filmed) strips(blocks, u, 0);
  return { height, blocks };
}

export function fewPage(units: Unit[], w: number, h: number, filmed: boolean): Page {
  if (!units.length || w <= 0) return { height: h, blocks: [] };
  filmed &&= !units.every(dim);
  if (units.length === 1 && w >= 1100) return lanes(units[0], w, h, filmed);
  if (units.length === 1 || (w - (units.length - 1) * GAP) / units.length >= COLUMN_MIN) return columns(units, w, h, filmed);
  // too narrow for them side by side: one after the other, the page scrolls
  let y = 0;
  const blocks: Block[] = [];
  units.forEach((u, unit) => {
    const page = columns([u], w, 0, filmed && !dim(u));
    blocks.push(...page.blocks.map((b) => ({ ...b, unit, y: b.y + y })));
    y += page.height + 2 * GAP;
  });
  return { height: Math.max(h, y - 2 * GAP), blocks };
}
