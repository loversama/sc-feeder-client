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
const SLIDE = 400;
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
  // for `WHY=1`: what stood in the way of each second without a position
  let lastLook = null as null | { hud: Hud & { sure?: boolean; loose?: { root: { text: string } | null } }; local: Vec | null; root: Vec; kind: Background };
  const why = new Map<string, number>();
  const near = (a: Vec | null | undefined, b: Vec) => !!a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 12;
  // the text is the game's: drawn the same way at the same place for a whole flight, only the scene changes
  const style = { advance: ADVANCE, hinted: seed % 2 === 1, text: 232 + random(seed)() * 23, shadow: 0.6 + random(seed + 1)() * 0.4 };
  let scene = null as null | { second: number; behind: Float32Array };
  /** How fast the scene goes by, pixels a second; 0 while standing. */
  let pace = 0;
  const watch = new HudWatch({
    wanted: () => true,
    inGame: () => true,
    named: () => true,
    async read(known) {
      const second = Math.floor((now - T0) / 1000);
      const p = place(c, (now - T0) / 1000);
      // the scene slides on by: a look half a second later has much the same behind the text, a little further
      if (scene?.second !== second) scene = { second, behind: background(kind, 820 + SLIDE, 520, rnd) };
      const shift = Math.round(((now - T0) / 1000 - second) * pace), behind = new Float32Array(820 * 520);
      for (let y = 0; y < 520; y++) behind.set(scene.behind.subarray(y * (820 + SLIDE) + shift, y * (820 + SLIDE) + shift + 820), y * 820);
      const pic = draw(behind, 820, 520, rows(p.root, p.local, [-117, 38, 104]), style, random(3));
      const before = process.cpuUsage();
      const hud = readHud(pic, known) as Hud & { sure?: boolean };
      cpu += process.cpuUsage(before).user / 1000;
      looks++;
      lastLook = { hud, local: p.local, root: p.root, kind };
      return { ...hud, text: hud.lines.length > 0, at: now };
    },
    release: () => undefined,
    motion: () => ({ speed: c.speed, quantum: false, altitude: c.where === 'planet' ? 4000 : null, climb: 0 }),
    system: () => body.system,
    take(p) {
      got = true;
      // against where the ship was when this picture was taken
      truth = place(c, (now - T0) / 1000).root;
      // as the app takes it: a spot on the body, or the point itself
      const off = c.where === 'space' ? Math.hypot(p.x - truth.x, p.y - truth.y, p.z - truth.z) : (() => {
        const a = spotOn(body, p, now), b = spotOn(body, truth, now);
        return Math.hypot((a.lat - b.lat) * 5000, ((a.lon - b.lon) * 5000) * Math.cos((b.lat * Math.PI) / 180), a.height - b.height);
      })();
      if (off > 5) (wrong++, process.env.WHY && console.log(`      wrong by ${off.toFixed(1)} m at second ${Math.floor((now - T0) / 1000)}, ${lastLook?.kind}; zones ${lastLook?.hud.zones.length}, sure ${lastLook?.hud.sure}`));
    },
    log(line) {
      for (const m of line.matchAll(/, ([a-z ]+): (\d+)/g)) told.set(m[1]!, (told.get(m[1]!) ?? 0) + Number(m[2]));
    },
    now: () => now,
  });
  for (let s = 0; s < SECONDS; s++) {
    // the scene behind the text changes every few seconds
    if (s >= until) (kind = c.kinds[(rnd() * c.kinds.length) | 0]!), (until = s + 3 + ((rnd() * 25) | 0)), (pace = rnd() < 0.3 ? 0 : rnd() * SLIDE * 1.5);
    now = T0 + s * 1000;
    truth = place(c, s).root;
    got = false;
    lastLook = null;
    // the app's timer comes twice a second
    await watch.tick();
    now += 500;
    await watch.tick();
    if (got) (good++, (dry = 0));
    else {
      worst = Math.max(worst, ++dry);
      const l = lastLook as Exclude<typeof lastLook, null> | null;
      let reason = 'no look';
      if (l) {
        const planet = !!l.local && l.hud.zones.some((z) => near(z, l.local!));
        const system = near(l.hud.root, l.root);
        if (!l.hud.root && !l.hud.loose?.root) reason = `no system row found (${l.hud.lines.length ? 'other rows are' : 'nothing is'})`;
        else if (!l.hud.root) reason = 'system rows: a digit open in both';
        else if (!system) reason = 'system row misread';
        else if (l.local && !planet) reason = l.hud.sure ? 'planet row unread, system sure: check' : 'planet row unread, system from one row';
        else if (!l.local && !l.hud.sure) reason = 'no planet row here, system from one row';
        else reason = 'read well, check waits or refuses';
        reason += ` [${l.kind}]`;
      }
      if (process.env.ROWS && l && !reason.startsWith('no look')) console.log(`-- ${reason} sure ${l.hud.sure}\n${l.hud.lines.filter((x) => /[0-9?](km|m) /.test(x)).join('\n')}\ntruth ${JSON.stringify(l.root)}`);
      why.set(reason, (why.get(reason) ?? 0) + 1);
    }
  }
  const lost = [...told].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
  return { good, wrong, worst, looks, cpu, lost, why: [...why].sort((a, b) => b[1] - a[1]) };
}

console.log(`advance ${ADVANCE}, ${SECONDS} s a case`);
for (const [i, c] of CASES.entries()) {
  if (process.env.ONLY && !c.name.startsWith(process.env.ONLY)) continue;
  const r = await fly(c, 500 + i);
  console.log(`${c.name.padEnd(34)} position in ${String(Math.round((r.good / SECONDS) * 100)).padStart(3)}% of the seconds, longest gap ${String(r.worst).padStart(3)} s, wrong ${r.wrong}, looks ${r.looks}, ${Math.round(r.cpu / (SECONDS / 60) / 100) / 10} s processor a minute  ${r.lost}`);
  if (process.env.WHY) for (const [reason, n] of r.why.slice(0, 8)) console.log(`      ${String(n).padStart(3)} ${reason}`);
}
