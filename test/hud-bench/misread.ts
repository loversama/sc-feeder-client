/**
 * Misread digits, put straight into what the reader hands the check: how often is a wrong place taken, by how long the
 * gap before it was? One digit changed in the planet's row, in the system's (both printings alike) or in both rows.
 * `node misread.mjs <cases per gap>`. Made-up places. Built against the code before and after, by run.sh.
 */
import { HudCheck } from '../../shared/location/hud-check';
import { ALL_BODIES, pointOf, spotOn } from '../../shared/location/geo';
import { random } from './draw';

const CASES = Number(process.argv[2] ?? 100_000);
type Vec = { x: number; y: number; z: number };
const body = ALL_BODIES.find((b) => b.id === 'daymar')!;
const T0 = Date.UTC(2027, 0, 1, 12);
const AXES = ['x', 'y', 'z'] as const;

/** The place `s` seconds on: the system's row and the planet's. */
function place(lat0: number, lon0: number, height: number, speed: number, s: number) {
  const r = body.radius + height, angle = (s * speed) / r, lat = lat0 + angle * 0.3, lon = lon0 + angle * 0.9;
  const local = { x: r * Math.cos(lat) * Math.cos(lon), y: r * Math.cos(lat) * Math.sin(lon), z: r * Math.sin(lat) };
  const root = pointOf(body, { lat: (lat * 180) / Math.PI, lon: (Math.atan2(local.y, local.x) * 180) / Math.PI, height }, T0 + s * 1000);
  return { root, local, height };
}

/** One digit of one number, as the game prints it (km with four places), turned into another. */
function misread(v: Vec, rnd: () => number): Vec {
  const axis = AXES[(rnd() * 3) | 0]!, unit = 10 ** (((rnd() * 7) | 0) - 1);
  const size = Math.abs(v[axis]), digit = Math.floor(size / unit + 1e-6) % 10;
  const other = (digit + 1 + ((rnd() * 9) | 0)) % 10;
  return { ...v, [axis]: Math.sign(v[axis] || 1) * (size + (other - digit) * unit) };
}

console.log('gap      | wrong place taken from one look           | from the same wrong look twice            | true reading taken at once');
for (const gap of [10, 30, 180, 780]) {
  const one = { planet: 0, system: 0, both: 0 }, two = { planet: 0, system: 0, both: 0 };
  let right = 0, worst = 0, worstTwo = 0;
  const n = { planet: 0, system: 0, both: 0 };
  const rnd = random(4_100_000 + gap);
  for (let i = 0; i < CASES; i++) {
    const lat0 = (rnd() - 0.5) * 2, lon0 = (rnd() - 0.5) * 6, height = 100 + rnd() * 20_000, speed = 30 + rnd() * 900;
    const climb = 0;
    const check = new HudCheck();
    const look = (s: number, root: Vec, local: Vec) =>
      check.accept({ root, sure: true, zones: [local] }, T0 + s * 1000, speed, body.system, { altitude: height, climb, fastest: speed });
    for (const s of [0, 1]) {
      const p = place(lat0, lon0, height, speed, s);
      look(s, p.root, p.local);
    }
    const p = place(lat0, lon0, height, speed, 1 + gap);
    const kind = (['planet', 'system', 'both'] as const)[i % 3]!;
    const root = kind === 'planet' ? p.root : misread(p.root, rnd), local = kind === 'system' ? p.local : misread(p.local, rnd);
    n[kind]++;
    const count = (got: ReturnType<typeof look>, into: typeof one, wrong: (m: number) => void) => {
      if (!got) return;
      const a = spotOn(body, got.p, T0 + (1 + gap) * 1000), b = spotOn(body, p.root, T0 + (1 + gap) * 1000);
      const k = (Math.PI / 180) * (body.radius + height);
      const off = Math.hypot((a.lat - b.lat) * k, (a.lon - b.lon) * k * Math.cos((b.lat * Math.PI) / 180), a.height - b.height);
      if (off > 5) (into[kind]++, wrong(off));
    };
    count(look(1 + gap, root, local), one, (m) => (worst = Math.max(worst, m)));
    // the misread stays a second look long
    count(look(1.5 + gap, root, local), two, (m) => (worstTwo = Math.max(worstTwo, m)));
    check.forget();
    for (const s of [0, 1]) look(s, place(lat0, lon0, height, speed, s).root, place(lat0, lon0, height, speed, s).local);
    if (look(1 + gap, p.root, p.local)) right++;
  }
  const pc = (o: typeof one) => (['planet', 'system', 'both'] as const).map((k) => `${k} ${((100 * o[k]) / n[k]).toFixed(2)}%`).join(', ');
  console.log(`${String(gap).padStart(4)} s   | ${pc(one).padEnd(41)} | ${pc(two).padEnd(41)} | ${Math.round((100 * right) / CASES)}%   (furthest wrong: one look ${Math.round(worst)} m, twice ${Math.round(worstTwo)} m)`);
}
