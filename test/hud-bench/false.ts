/**
 * Disturbed pictures, as many as asked: is a wrong position ever taken? `node false.mjs <looks> [shard]`.
 * Runs of eight looks at a moving place, through the reader and the check, as the app strings them together.
 */
import { readHud, type Hud, type Known } from '../../shared/location/hud-read';
import { HudCheck } from '../../shared/location/hud-check';
import { ALL_BODIES, pointOf, spotOn } from '../../shared/location/geo';
import { background, BACKGROUNDS, draw, loadAtlas, random, rows } from './draw';
import type { Picture } from '../../shared/location/hud-read';

loadAtlas();
const LOOKS = Number(process.argv[2] ?? 2000);
const SHARD = Number(process.argv[3] ?? 0);
const WIDTH = 820, HEIGHT = 150, RUN = 8;
const body = ALL_BODIES.find((b) => b.id === 'daymar')!;
const T0 = Date.UTC(2027, 0, 1, 12);

/** What can go wrong with a picture: none of it may turn one digit into another that is then taken. */
function disturb(pic: Picture, how: number, rnd: () => number): void {
  const { width: w, height: h, data } = pic;
  const line = (x0: number, y0: number, dx: number, dy: number, n: number, v: number, thick: number) => {
    for (let i = 0; i < n; i++) for (let t = 0; t < thick; t++) {
      const x = Math.round(x0 + dx * i) + t, y = Math.round(y0 + dy * i);
      if (x >= 0 && x < w && y >= 0 && y < h) data[y * w + x] = v;
    }
  };
  if (how === 1) for (let i = 0; i < 40; i++) line(w - rnd() * 550, 0, (rnd() - 0.5) * 0.6, 1, h, rnd() < 0.5 ? 250 : 20, 1 + ((rnd() * 2) | 0));
  else if (how === 2) for (let i = 0; i < 60; i++) line(w - rnd() * 550, rnd() * h, 1, rnd() - 0.5, 3 + rnd() * 20, rnd() < 0.6 ? 245 : 40, 1);
  else if (how === 3) for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, data[i]! + (rnd() - 0.5) * 140));
  else if (how === 4 || how === 5) {
    // out of focus (a scaled or compressed picture)
    const copy = data.slice(), reach = how === 4 ? 0.35 : 0.65;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const at = y * w + x;
      data[at] = (copy[at]! + reach * (copy[at - 1]! + copy[at + 1]! + copy[at - w]! + copy[at + w]!)) / (1 + 4 * reach);
    }
  } else if (how === 6) for (let i = 0; i < 25; i++) {
    const x0 = (w - rnd() * 500) | 0, y0 = (rnd() * h) | 0, bw = 2 + ((rnd() * 10) | 0), bh = 2 + ((rnd() * 10) | 0), v = (rnd() * 256) | 0;
    for (let y = y0; y < Math.min(h, y0 + bh); y++) for (let x = x0; x < Math.min(w, x0 + bw); x++) data[y * w + x] = v;
  } else if (how === 7) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = 150 + (data[y * w + x]! * 0.4);
}

let looks = 0, taken = 0, wrong = 0, wrongRead = 0, most = 0;
const check = new HudCheck();
for (let run = 0; looks < LOOKS; run++) {
  if (run % 250 === 0 && run) console.log(`shard ${SHARD} so far: ${looks} looks, ${taken} taken, wrong ${wrong}, wrong rows read ${wrongRead}`);
  const rnd = random(7_000_000 + SHARD * 1_000_000 + run);
  const advance = [6.6, 7.5, 7.5, 11.25][run % 4]!;
  const kind = BACKGROUNDS[(rnd() * BACKGROUNDS.length) | 0]!;
  const how = (rnd() * 8) | 0;
  const where = ['planet', 'planet', 'station', 'space'][(run >> 2) % 4]!;
  const speed = where === 'space' ? 900 : where === 'station' ? 20 : 250;
  const r = body.radius + (where === 'station' ? 120_000 : 200 + rnd() * 20_000);
  const lat0 = (rnd() - 0.5) * 2.4, lon0 = (rnd() - 0.5) * 6;
  const digit = () => (rnd() - 0.5) * 1.8e10;
  const start = { x: digit(), y: digit(), z: digit() / 20 };
  check.forget();
  let known: Known | null = null;
  // the first pictures of half the runs are clean, so that the rows are known and the reader goes straight to them
  const clean = rnd() < 0.5;
  for (let s = 0; s < RUN; s++, looks++) {
    // every other run: minutes without a look after the clean ones, then one look can be enough
    const t = s >= 2 && run % 2 ? s + [30, 180, 780][run % 3]! : s;
    const at = T0 + run * 1_000_000 + t * 1000;
    const angle = (t * speed) / r, lat = lat0 + angle * 0.3, lon = lon0 + angle * 0.9;
    const local = { x: r * Math.cos(lat) * Math.cos(lon), y: r * Math.cos(lat) * Math.sin(lon), z: r * Math.sin(lat) };
    const spot = { lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI, height: r - body.radius };
    const root = where === 'space' ? { x: start.x + t * speed, y: start.y, z: start.z } : pointOf(body, spot, where === 'station' ? T0 + run * 1_000_000 : at);
    const first = clean && s < 2;
    const pic = draw(background(first ? 'space' : kind, WIDTH, HEIGHT, rnd), WIDTH, HEIGHT, rows(root, where === 'planet' ? local : null, [-117, 38, 104]).slice(0, 8),
      { advance, hinted: run % 2 === 1, text: 232 + rnd() * 23, shadow: 0.6 + rnd() * 0.4 }, random(run));
    if (!first) disturb(pic, how, rnd);
    const hud: Hud = readHud(pic, known);
    if (hud.cells) known = hud.cells;
    if (hud.root && Math.hypot(hud.root.x - root.x, hud.root.y - root.y, hud.root.z - root.z) > 1) wrongRead++;
    const got = check.accept(hud, at, speed, body.system, { altitude: where === 'space' ? null : r - body.radius, climb: 0, fastest: speed });
    if (!got) continue;
    taken++;
    const off = where === 'space' ? Math.hypot(got.p.x - root.x, got.p.y - root.y, got.p.z - root.z) : (() => {
      const a = spotOn(body, got.p, at), b = spotOn(body, root, at);
      const k = (Math.PI / 180) * r;
      return Math.hypot((a.lat - b.lat) * k, (a.lon - b.lon) * k * Math.cos(lat), a.height - b.height);
    })();
    if (off > 5) (wrong++, (most = Math.max(most, off)), console.error(`wrong: ${where} ${advance} ${kind} disturbance ${how}: ${Math.round(off)} m, ${got.bare ? 'system row' : 'planet row'}, ${hud.sure ? 'sure' : 'one row'}`));
  }
}
console.log(`shard ${SHARD}: ${looks} disturbed looks, ${taken} taken, wrong positions taken ${wrong} (furthest ${Math.round(most)} m), wrong system rows read (before the check) ${wrongRead}`);
