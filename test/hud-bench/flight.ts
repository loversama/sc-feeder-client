/**
 * A simulated flight, a look whenever the watcher asks for one, a second of the scene's time at a step: what share of
 * the seconds give a position, which rule gave none, and whether a wrong one was ever taken.
 * `node flight.mjs <seconds per case> [advance]`. Built against the code before and after, by run.sh.
 */
import { HudWatch } from '../../electron/modules/location/hud-watch';
import { readHud, type Hud } from '../../shared/location/hud-read';
import { ALL_BODIES, pointOf, spotOn } from '../../shared/location/geo';
import { background, draw, loadAtlas, random, rows, type Background } from './draw';

loadAtlas();
const SECONDS = Number(process.argv[2] ?? 120);
const ADVANCE = Number(process.argv[3] ?? 7.5);
type Vec = { x: number; y: number; z: number };
const body = ALL_BODIES.find((b) => b.id === 'daymar')!;
const T0 = Date.UTC(2027, 0, 1, 12);

type Case = { name: string; kinds: Background[]; speed: number | null; where: 'planet' | 'space' | 'station' | 'ground' };
const CASES: Case[] = [
  { name: 'open space, 1200 m/s', kinds: ['space', 'space', 'lights'], speed: 1200, where: 'space' },
  { name: 'low over snow, 300 m/s', kinds: ['snow', 'snow', 'clouds', 'washed'], speed: 300, where: 'planet' },
  { name: 'daytime sky, 600 m/s', kinds: ['sky', 'clouds', 'sky', 'scenery'], speed: 600, where: 'planet' },
  { name: 'night, dunes and lights, 300 m/s', kinds: ['space', 'scenery', 'lights'], speed: 300, where: 'planet' },
  { name: 'station in orbit, 50 m/s', kinds: ['space', 'lights', 'scenery'], speed: 50, where: 'station' },
  { name: 'on foot on a moon', kinds: ['sky', 'snow', 'scenery', 'lights', 'space'], speed: null, where: 'ground' },
];

/** The place at second `s`: in the planet's own frame (metres), and what that is in the system's. */
function place(c: Case, s: number): { root: Vec; local: Vec | null } {
  const at = T0 + s * 1000;
  if (c.where === 'space') return { root: { x: -9e9 + s * (c.speed ?? 0), y: 7e9, z: 1e8 }, local: null };
  const height = c.where === 'station' ? 120_000 : c.where === 'ground' ? 200 : 4000;
  const r = body.radius + height, angle = (s * (c.speed ?? 1.5)) / r;
  const lat = 0.3 * Math.sin(angle), lon = 0.7 + angle * 0.9;
  const local = { x: r * Math.cos(lat) * Math.cos(lon), y: r * Math.cos(lat) * Math.sin(lon), z: r * Math.sin(lat) };
  const root = pointOf(body, { lat: (lat * 180) / Math.PI, lon: (Math.atan2(local.y, local.x) * 180) / Math.PI, height }, at);
  // a station stands in the system: the planet turns under it
  if (c.where === 'station') return { root: pointOf(body, { lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI, height }, T0), local: null };
  return { root, local };
}

async function fly(c: Case, seed: number) {
  const rnd = random(seed);
  let now = T0, kind: Background = c.kinds[0]!, until = 0;
  let good = 0, wrong = 0, cpu = 0, looks = 0, worst = 0, dry = 0;
  const told = new Map<string, number>();
  let got = false, truth: Vec = { x: 0, y: 0, z: 0 };
  // the text is the game's: drawn the same way at the same place for a whole flight, only the scene changes
  const style = { advance: ADVANCE, hinted: seed % 2 === 1, text: 232 + random(seed)() * 23, shadow: 0.6 + random(seed + 1)() * 0.4 };
  const watch = new HudWatch({
    wanted: () => true,
    inGame: () => true,
    named: () => true,
    async read(known) {
      const second = Math.floor((now - T0) / 1000);
      const p = place(c, second);
      const pic = draw(background(kind, 820, 520, rnd), 820, 520, rows(p.root, p.local, [-117, 38, 104]), style, random(3));
      const before = process.cpuUsage();
      const hud = readHud(pic, known) as Hud & { sure?: boolean };
      cpu += process.cpuUsage(before).user / 1000;
      looks++;
      return { ...hud, text: hud.lines.length > 0, at: now };
    },
    release: () => undefined,
    motion: () => ({ speed: c.speed, quantum: false }),
    system: () => body.system,
    take(p) {
      got = true;
      // as the app takes it: a spot on the body, or the point itself
      const off = c.where === 'space' ? Math.hypot(p.x - truth.x, p.y - truth.y, p.z - truth.z) : (() => {
        const a = spotOn(body, p, now), b = spotOn(body, truth, now);
        return Math.hypot((a.lat - b.lat) * 5000, ((a.lon - b.lon) * 5000) * Math.cos((b.lat * Math.PI) / 180), a.height - b.height);
      })();
      if (off > 5) wrong++;
    },
    log(line) {
      for (const m of line.matchAll(/, ([a-z ]+): (\d+)/g)) told.set(m[1]!, (told.get(m[1]!) ?? 0) + Number(m[2]));
    },
    now: () => now,
  });
  for (let s = 0; s < SECONDS; s++) {
    // the scene behind the text changes every few seconds
    if (s >= until) (kind = c.kinds[(rnd() * c.kinds.length) | 0]!), (until = s + 3 + ((rnd() * 25) | 0));
    now = T0 + s * 1000;
    truth = place(c, s).root;
    got = false;
    await watch.tick();
    if (got) (good++, (dry = 0));
    else worst = Math.max(worst, ++dry);
  }
  const lost = [...told].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
  return { good, wrong, worst, looks, cpu, lost };
}

console.log(`advance ${ADVANCE}, ${SECONDS} s a case`);
for (const [i, c] of CASES.entries()) {
  const r = await fly(c, 500 + i);
  console.log(`${c.name.padEnd(34)} position in ${String(Math.round((r.good / SECONDS) * 100)).padStart(3)}% of the seconds, longest gap ${String(r.worst).padStart(3)} s, wrong ${r.wrong}, looks ${r.looks}, ${Math.round(r.cpu / (SECONDS / 60) / 100) / 10} s processor a minute  ${r.lost}`);
}
