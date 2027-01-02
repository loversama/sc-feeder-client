/**
 * The text is lost for minutes (a fight), then readable again, on every look or only on some: how long until there is a
 * position, and what the looking in between costs. Made-up place. `node gap.mjs <runs>`. Built before and after by run.sh.
 */
import { HudWatch } from '../../electron/modules/location/hud-watch';
import { readHud, type Hud, type Known } from '../../shared/location/hud-read';
import { ALL_BODIES, pointOf } from '../../shared/location/geo';
import { background, draw, loadAtlas, random, rows } from './draw';

loadAtlas();
const RUNS = Number(process.argv[2] ?? 200);
const body = ALL_BODIES.find((b) => b.id === 'daymar')!;
const T0 = Date.UTC(2027, 0, 1, 12);
const SPEED = 250, HEIGHT = 4000;

function place(s: number) {
  const r = body.radius + HEIGHT, angle = (s * SPEED) / r, lat = 0.3 * Math.sin(angle), lon = 0.7 + angle * 0.9;
  const local = { x: r * Math.cos(lat) * Math.cos(lon), y: r * Math.cos(lat) * Math.sin(lon), z: r * Math.sin(lat) };
  return { local, root: pointOf(body, { lat: (lat * 180) / Math.PI, lon: (Math.atan2(local.y, local.x) * 180) / Math.PI, height: HEIGHT }, T0 + s * 1000) };
}

/** What one look costs, ms of processor: the known rows alone, a search at the known size, a search for the size too. */
function costs() {
  const p = place(0), style = { advance: 7.5, hinted: false, text: 240, shadow: 0.8 };
  const pics = ['space', 'sky', 'scenery', 'lights', 'snow'].map((k, i) => draw(background(k as never, 820, 520, random(i)), 820, 520, rows(p.root, p.local, [-117, 38, 104]), style, random(3)));
  const known = readHud(pics[0]!).cells!;
  const time = (k: Known | null) => {
    for (const pic of pics) readHud(pic, k);
    const from = process.cpuUsage();
    for (let i = 0; i < 10; i++) for (const pic of pics) readHud(pic, k);
    return process.cpuUsage(from).user / 1000 / (10 * pics.length);
  };
  return { rows: time({ ...known, only: true }), search: time({ ...known, tops: undefined }), full: time(null) };
}

/** `gap` seconds without the text, then each look reads with chance `chance`. */
async function run(gap: number, chance: number, seed: number, cost: ReturnType<typeof costs>) {
  const rnd = random(seed);
  let now = T0, first = null as number | null, cpu = 0;
  const back = 30 + gap;
  const cells: Known = { cap: 11, advance: 7.5, tops: [[0, 11, 800]], pitch: 20 };
  const watch = new HudWatch({
    wanted: () => true,
    inGame: () => true,
    named: () => true,
    async read(known) {
      const s = (now - T0) / 1000;
      cpu += !known ? cost.full : known.only ? cost.rows : cost.search;
      const p = place(s);
      const readable = s < 30 || (s >= back && rnd() < chance);
      const hud: Hud = readable ? { root: p.root, sure: true, zones: [p.local], camDir: null, lines: ['x'], cells } : { root: null, sure: false, zones: [], camDir: null, lines: [], cells: null };
      return { ...hud, text: readable, at: now };
    },
    release: () => undefined,
    motion: () => ({ speed: SPEED, quantum: false, altitude: HEIGHT, climb: 0 }),
    system: () => body.system,
    take() {
      if (first === null && now - T0 >= back * 1000) first = (now - T0) / 1000 - back;
    },
    log: () => undefined,
    now: () => now,
  });
  let cpuGap = 0;
  for (let ms = 0; ms <= (back + 600) * 1000 && first === null; ms += 500) {
    now = T0 + ms;
    if (ms === back * 1000) cpuGap = cpu;
    await watch.tick();
  }
  return { wait: first ?? 600, cpu: cpuGap };
}

const cost = costs();
console.log(`a look: known rows ${cost.rows.toFixed(1)} ms, search ${cost.search.toFixed(1)} ms, search with size ${cost.full.toFixed(1)} ms of processor`);
console.log('lost for | readable on | wait for a position: median / 90% / longest | processor while lost');
for (const gap of [15, 120, 300, 780, 1800]) {
  for (const chance of [1, 0.3, 0.1]) {
    const all = [];
    // the gap is a few seconds longer in each run, so that the looks fall differently
    for (let i = 0; i < RUNS; i++) all.push(await run(gap + (i % 61), chance, 9000 + i, cost));
    const w = all.map((a) => a.wait).sort((a, b) => a - b), q = (x: number) => w[Math.min(w.length - 1, Math.floor(x * w.length))]!.toFixed(1);
    console.log(`${String(gap).padStart(5)} s  | ${String(chance * 100).padStart(3)}% looks  | ${q(0.5).padStart(6)} / ${q(0.9).padStart(6)} / ${q(1).padStart(6)} s | ${(all.reduce((s, a) => s + a.cpu, 0) / RUNS / ((gap + 30) / 60) / 1000).toFixed(2)} s a minute`);
  }
}
