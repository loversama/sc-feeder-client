/** What is taken from the screen, and when typing takes over again. Made-up positions. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { HudCheck, planetRow } from '../../shared/location/hud-check';
import { ALL_BODIES, spotOn } from '../../shared/location/geo';
import { HudWatch, HUD_LOST_MS, HUD_STANDING_MS, LOOK_MS, LOOK_LATE_MS, LOOK_AGAIN_MS, HUD_SLOWER_MS, type HudDeps } from '../../electron/modules/location/hud-watch';
import { viewOf, forwardOf } from '../../shared/location/hud-view';
import { cornerScript } from '../../electron/modules/capture-page';
import { loadGrab, unreadable } from '../../electron/modules/location/hud-grab';
import { namesDisplayInfo } from '../../electron/modules/telemetry/user-cfg';
import { parseHud, readHud, type Picture } from '../../shared/location/hud-read';

const body = ALL_BODIES[0];
const at = (dx: number) => ({ x: body.centre.x + dx, y: body.centre.y + body.radius, z: body.centre.z + 1000 });
/** The same place in the planet's own frame, `turn` degrees on from the system's. */
const local = (dx: number, turn = 30) => {
  const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
  return { x: c * dx - s * body.radius, y: s * dx + c * body.radius, z: 1000 };
};

test('the planet\'s row is known by where it is, whatever it is called', () => {
  assert.ok(planetRow(at(0), [{ x: 0, y: 8, z: 0 }, local(0)], body));
  assert.equal(planetRow(at(0), [{ ...local(0), z: 9000 }], body), null, 'a wrong digit in the height');
  assert.equal(planetRow({ ...at(0), y: at(0).y + 50_000 }, [local(0)], body), null, 'a wrong digit in the system row');
});

test('a reading is taken only when the one before supports it', () => {
  const c = new HudCheck();
  const read = (dx: number, ms: number, speed: number | null) => c.accept({ root: at(dx), sure: true, zones: [local(dx)] }, ms, speed, body.system);
  assert.equal(read(0, 0, 0), null, 'the first alone proves nothing');
  const taken = read(10, 1000, 10)!;
  assert.ok(taken.at && Math.abs(spotOn(body, taken.p, 1000).lon - (Math.atan2(local(10).y, local(10).x) * 180) / Math.PI) < 1e-6, 'the spot is the planet row\'s, by no sum of ours');
  assert.equal(read(5000, 2000, 10), null, 'further than the speed allows');
  assert.equal(c.why, 'too far');
  assert.ok(read(20, 3000, 10), 'one that can be reached from the last one taken needs no second');
  assert.ok(read(30, 4000, 10));
  assert.equal(read(40, 40_000, 10), null, 'too long ago');
  assert.equal(c.why, 'first');
  // open space: the system's row, printed twice, and the speed decide
  const space = (x: number) => ({ root: { x, y: 9e11, z: 0 }, sure: true, zones: [] });
  assert.equal(c.accept(space(1000), 21_000, 1000, body.system), null);
  assert.ok(c.accept(space(2000), 22_000, 1000, body.system));
});

test('a ship standing on a turning planet: the system\'s row races, the reading is still taken', () => {
  const c = new HudCheck();
  const read = (ms: number, turn: number) => {
    const a = (turn * Math.PI) / 180, p = local(0, 0);
    const root = { x: body.centre.x + p.x * Math.cos(a) - p.y * Math.sin(a), y: body.centre.y + p.x * Math.sin(a) + p.y * Math.cos(a), z: body.centre.z + p.z };
    return c.accept({ root, sure: true, zones: [p] }, ms, 0, body.system);
  };
  assert.equal(read(0, 0), null);
  assert.ok(read(1000, 0.04 * 20), 'kilometres on in the system, nowhere on the ground');
});

test('far under the ground is a misread, however steady', () => {
  const c = new HudCheck();
  const under = (depth: number, ms: number) => c.accept({ sure: true, root: { x: body.centre.x, y: body.centre.y + body.radius - depth, z: body.centre.z }, zones: [{ x: body.radius - depth, y: 0, z: 0 }] }, ms, 0, body.system);
  assert.equal(under(100_000, 0), null);
  assert.equal(under(100_000, 1000), null, 'twice the same wrong value is still wrong');
  assert.equal(under(1000, 2000), null, 'and no pair for the next');
  assert.ok(under(1000, 3000), 'a cave or a valley is fine');
});

test('near a body without its own row (a station in orbit): the system\'s two rows give the position', () => {
  const zones = [{ x: 1, y: 2, z: 3 }];
  const c = new HudCheck();
  const read = (dx: number, ms: number, sure: boolean) => c.accept({ root: at(dx), sure, zones }, ms, 0, body.system);
  assert.equal(read(0, 0, false), null, 'one printing alone proves nothing');
  assert.equal(c.why, 'one row');
  assert.equal(read(0, 1000, true), null, 'the first');
  const taken = read(0, 2000, true)!;
  assert.deepEqual(taken.p, at(0), 'the system row itself, as /showlocation says it');
  assert.ok(taken.bare && taken.at);
});

test('the age of the picture counts, and the same picture twice proves nothing', async () => {
  const taken: number[] = [];
  let pictureAt = 0;
  const { run } = rig({ read: async () => ({ ...readHud(picture), at: pictureAt }), take: (_p, when) => taken.push(when) });
  pictureAt = 100;
  await run(10_000);
  assert.deepEqual(taken, [], 'one picture, read again and again');
  pictureAt = 2100;
  await run(3000);
  assert.deepEqual(taken, [2100]);
});

const sample = fixture.pictures.find((x) => x.name === 'game')!;
const picture: Picture = { width: sample.width, height: sample.height, data: new Uint8Array(inflateSync(Buffer.from(sample.gray, 'base64'))) };
const blank: Picture = { ...picture, data: new Uint8Array(sample.width * sample.height) };

/** A watch with a stand-in screen; `run(ms)` ticks it twice a second for that long. */
function rig(over: Partial<HudDeps> = {}) {
  const r = { now: 0, shown: picture as Picture | 'away', looks: [] as number[], taken: [] as unknown[], released: 0, wanted: true, inGame: true, named: false };
  const watch = new HudWatch({
    wanted: () => r.wanted,
    inGame: () => r.inGame,
    named: () => r.named,
    read: async (known) => (r.looks.push(r.now), r.shown === 'away' ? 'away' : readHud(r.shown, known)),
    release: () => r.released++,
    motion: () => ({ speed: 0, quantum: false }),
    // the sample's two rows are made up; in a system where no body is near them only the pair of readings decides
    system: () => 'nyx',
    take: (v) => r.taken.push(v),
    log: () => {},
    now: () => r.now,
    ...over,
  });
  const run = async (ms: number) => {
    for (const end = r.now + ms; r.now < end; r.now += 500) await watch.tick();
  };
  return { r, watch, run };
}

test('finds the text by itself, reads once a second, and gives way when it goes', async () => {
  const { r, watch, run } = rig();
  await run(5000);
  assert.equal(r.looks[0], 0, 'looked at once');
  assert.ok(r.taken.length >= 2 && watch.working, `${r.taken.length} taken`);
  assert.ok(watch.view, 'the direction is there too');
  r.shown = blank;
  await run(HUD_LOST_MS + 1000);
  assert.ok(!watch.working && watch.view === null);
  r.wanted = false;
  await watch.tick();
  assert.equal(r.released, 1);
});

test('sitting down or getting up is looked at straight away', async () => {
  let aboard = false;
  const { r, run } = rig({ motion: () => ({ speed: 0, quantum: false, aboard }) });
  r.shown = blank;
  await run(LOOK_MS * 2 + 5000);
  const before = r.looks.length;
  await run(1000);
  assert.equal(r.looks.length, before, 'the next look is a while off');
  aboard = true;
  await run(500);
  assert.equal(r.looks.length, before + 1);
});

test('flying, with the text read before: looked for every few seconds for twenty minutes', async () => {
  let speed = 200;
  const { r, run } = rig({ motion: () => ({ speed, quantum: false }) });
  await run(3000);
  r.shown = blank;
  await run(15 * 60_000);
  const late = () => r.looks.filter((t) => t > r.now - 60_000).length;
  assert.equal(late(), 60_000 / HUD_SLOWER_MS);
  await run(15 * 60_000);
  assert.equal(late(), 60_000 / LOOK_AGAIN_MS, 'after that still every ten seconds');
  speed = 0;
  await run(2 * 60_000);
  assert.equal(late(), 60_000 / LOOK_MS, 'standing: as before');
});

test('without the text: a look every minute for five, then every five', async () => {
  const { r, run } = rig();
  r.shown = blank;
  await run(16 * 60_000);
  const gaps = r.looks.slice(1).map((t, i) => t - r.looks[i]);
  assert.deepEqual(gaps, [...Array(5).fill(LOOK_MS), LOOK_LATE_MS, LOOK_LATE_MS]);
});

test('once read, a text that is gone for minutes is found again within seconds of coming back', async () => {
  const { r, watch, run } = rig();
  await run(5000);
  const there = r.shown;
  r.shown = blank;
  await run(4 * 60_000);
  assert.ok(!watch.working);
  r.shown = there;
  await run(LOOK_AGAIN_MS + 3000);
  assert.ok(watch.working);
});

test('looks when the loading ends, and at once when the settings file names the text', async () => {
  const { r, run } = rig();
  r.inGame = false;
  r.shown = blank;
  await run(20_000);
  assert.equal(r.looks.length, 0);
  r.inGame = true;
  await run(1000);
  assert.deepEqual(r.looks, [20_000]);
  r.named = true;
  await run(1000);
  assert.equal(r.looks.length, 2);
});

test('a few soon looks after the text goes: a menu over it costs little time', async () => {
  const { r, watch, run } = rig();
  await run(4000);
  r.shown = blank;
  await run(8000);
  r.shown = picture;
  await run(12_000);
  assert.ok(watch.working);
});

test('out of the game: nothing counts, and back in it there is time to read before anything is typed', async () => {
  const { r, watch, run } = rig();
  await run(4000);
  r.shown = 'away';
  await run(120_000);
  assert.ok(!watch.working);
  r.shown = picture;
  await run(1000);
  assert.ok(watch.working);
});

test('stopped while a look is under way: the answer counts for nothing', async () => {
  let answer!: () => void;
  const { r, watch } = rig({ read: () => new Promise((done) => (answer = () => done(readHud(picture)))) });
  const under = watch.tick();
  r.wanted = false;
  await watch.tick();
  answer();
  await under;
  assert.ok(!watch.working);
  assert.equal(r.released, 1);
});

test('the body cam\'s corner: the newest frame\'s top right at its own size, nothing when old', () => {
  const drawn: number[][] = [];
  const ctx = { drawImage: (_: unknown, ...a: number[]) => drawn.push(a), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8Array(w * h * 4).fill(7) }) };
  const frame = { displayWidth: 100, displayHeight: 50 };
  const window = { __bc: { frame, at: 1000, ended: false } };
  const run = (now: number) => new Function('window', 'document', 'performance', 'btoa', `return ${cornerScript(40, 20, 1500)}`)(window, { createElement: () => ({ getContext: () => ctx }) }, { now: () => now }, btoa);
  const got = run(2000);
  assert.deepEqual([got.width, got.height, got.full, atob(got.data).length], [40, 20, [100, 50], 800]);
  assert.deepEqual(drawn[0], [60, 0, 40, 20, 0, 0, 40, 20]);
  assert.equal(run(2600), null);
});

test('one colour or washed out is unreadable', () => {
  assert.ok(unreadable(new Uint8Array(100)) && unreadable(new Uint8Array(100).fill(128)) && unreadable(Uint8Array.from({ length: 100 }, (_, i) => 210 + (i % 40))));
  assert.ok(!unreadable(picture.data));
});

test('the settings file switches the text on with 1 to 3 only', () => {
  for (const t of ['r_DisplayInfo=2', 'con_x=1\r\n  r_displayinfo = 3 ; note', 'r_DisplayInfo = 1']) assert.ok(namesDisplayInfo(t), t);
  for (const t of ['r_DisplayInfo=0', 'r_DisplayInfo=4', 'r_DisplayInfo=20', '; r_DisplayInfo=2', '']) assert.ok(!namesDisplayInfo(t), t);
});

test('the camera direction: turn and tilt, and the compass heading on a body', () => {
  const near = (v: { x: number; y: number; z: number }, x: number, y: number, z: number) => assert.ok(Math.hypot(v.x - x, v.y - y, v.z - z) < 1e-9, JSON.stringify(v));
  near(forwardOf([0, 0, 0]), 0, 1, 0);
  near(forwardOf([90, 0, 0]), 0, 0, 1);
  near(forwardOf([0, 0, 90]), -1, 0, 0);
  // standing where the planet's frame and the system's are a quarter turn apart
  const at = { local: { x: body.radius, y: 0, z: 0 }, fromCentre: { x: 0, y: body.radius, z: 0 } };
  const north = viewOf([90, 0, 0], at);
  assert.ok(Math.abs(north.pitch!) < 0.01 && Math.min(north.heading!, 360 - north.heading!) < 0.1, `north: ${north.heading}`);
  // the system's +x is the planet's -y there: west
  assert.ok(Math.abs(viewOf([0, 0, -90], at).heading! - 270) < 0.1);
  const up = viewOf([0, 0, 0], at);
  assert.ok(up.pitch! > 89 && up.heading === null, 'straight up has no heading');
  assert.equal(viewOf([0, 0, 0], null).heading, null, 'out in space');
});

test('standing: a reading every three seconds is enough', async () => {
  const { r, run } = rig();
  await run(20_000);
  assert.deepEqual(new Set(r.looks.slice(3).map((t, i, a) => (i ? t - a[i - 1] : HUD_STANDING_MS))), new Set([HUD_STANDING_MS]));
});

test('never anything but one colour: three looks far enough apart, then not again this game start', async () => {
  const lines: string[] = [];
  let looks = 0;
  const { watch, run, r } = rig({ read: async () => (looks++, 'unreadable'), log: (l) => lines.push(l) });
  await run(30 * 60_000);
  assert.equal(looks, 3);
  assert.deepEqual(lines, ['display: unreadable']);
  r.wanted = false;
  await watch.tick();
  r.wanted = true;
  await run(10 * 60_000);
  assert.equal(looks, 6, 'the game closed and started again: looked at afresh');
});

test('a black screen after a reading never ends the reading, nor do quick looks count', async () => {
  let shown: 'picture' | 'black' = 'picture';
  const { watch, run } = rig({ read: async (known) => (shown === 'black' ? 'unreadable' : readHud(picture, known)) });
  await run(5000);
  shown = 'black';
  await run(30 * 60_000);
  shown = 'picture';
  await run(6 * 60_000);
  assert.ok(watch.working);
  let looks = 0;
  const fresh = rig({ named: () => (looks < 3 ? looks % 2 === 0 : false), read: async () => (looks++, 'unreadable') });
  await fresh.run(5000);
  fresh.r.named = false;
  await fresh.run(5 * 60_000);
  assert.ok(looks > 3, 'three looks within seconds are one');
});

test('a row that contradicts the system\'s: nothing is taken, however steady', () => {
  const zone = local(0);
  for (const [what, root, row] of [
    ['one wrong digit in the system row', { ...at(0), y: at(0).y + 100_000 }, zone],
    ['one wrong digit in the planet\'s row', at(0), { ...zone, y: zone.y + 10_000 }],
    ['a few metres off in the planet\'s row', at(0), { ...zone, y: zone.y + 20 }],
    ['a digit that throws the system row out of the planet\'s space', { ...at(0), y: at(0).y + 9e8 }, zone],
  ] as const) {
    const c = new HudCheck();
    for (const ms of [0, 1000, 2000]) assert.equal(c.accept({ root, zones: [row] }, ms, 0, body.system), null, what);
  }
  const space = { x: 9e11, y: 0, z: 0 };
  const c = new HudCheck();
  c.accept({ root: space, sure: true, zones: [space] }, 0, 0, body.system);
  assert.ok(c.accept({ root: space, sure: true, zones: [space] }, 1000, 0, body.system), 'the system\'s own row twice is no contradiction');
  // the planet's row misread while the system's two rows agree: the system's are taken, not the planet's
  const d = new HudCheck();
  const off = { root: at(0), sure: true, zones: [{ ...zone, y: zone.y + 10_000 }] };
  d.accept(off, 0, 0, body.system);
  assert.deepEqual(d.accept(off, 1000, 0, body.system)?.p, at(0));
  assert.deepEqual(parseHud(['Zone: sector_1 Pos: 90.0km 90.0km 0.0km', 'Zone: cluster_2 Pos: 90.0km 90.0km 0.0km']).zones, []);
});

test('once a minute the log says how many readings came and how many brought the same point while flying', async () => {
  const lines: string[] = [];
  const { run } = rig({ motion: () => ({ speed: 400, quantum: false }), log: (l) => lines.push(l) });
  await run(65_000);
  const told = lines.filter((l) => l.startsWith('display in the last minute'));
  assert.equal(told.length, 1);
  const [looks, reads, same, ...rest] = told[0]!.match(/\d+/g)!.map(Number);
  // the picture never changes: every reading after the first is the same point
  assert.ok(reads! > 30 && same === reads! - 1 && looks === reads! + rest.reduce((a, b) => a + b, 0), told[0]);
  assert.ok(!/-?\d+\.\d/.test(told[0]!), 'counts only');
});

/** The Windows calls, made up: a game window (1) and what lies above it, nearest first. */
function desk(above: { rect: [number, number, number, number]; style?: number; ours?: boolean; cloaked?: boolean; alpha?: number }[], game: { front?: boolean; minimised?: boolean } = {}) {
  const win = (w: number) => above[w - 2]!;
  const calls: Record<string, (...a: any[]) => unknown> = {
    GetForegroundWindow: () => (game.front ? 1 : 99),
    IsWindow: () => 1,
    IsIconic: (w) => (w === 1 && game.minimised ? 1 : 0),
    IsWindowVisible: () => 1,
    GetWindow: (w) => (w - 1 < above.length ? w + 1 : 0),
    GetClientRect: (_w, r) => Object.assign(r, { left: 0, top: 0, right: 1920, bottom: 1080 }),
    ClientToScreen: () => 1,
    GetWindowRect: (w, r) => Object.assign(r, { left: win(w).rect[0], top: win(w).rect[1], right: win(w).rect[2], bottom: win(w).rect[3] }),
    GetWindowLongW: (w) => win(w).style ?? 0,
    GetWindowThreadProcessId: (w, pid) => (pid[0] = win(w).ours ? process.pid : process.pid + 1),
    GetLayeredWindowAttributes: (w, _k, alpha, flags) => (win(w).alpha === undefined ? 0 : ((alpha[0] = win(w).alpha), (flags[0] = 2))),
    DwmGetWindowAttribute: (w, _what, v) => ((v[0] = w > 1 && win(w).cloaked ? 1 : 0), 0),
    GetDC: () => 5, ReleaseDC: () => 1, CreateCompatibleDC: () => 6, CreateCompatibleBitmap: () => 7, SelectObject: () => 8,
    BitBlt: () => 1, DeleteObject: () => 1, DeleteDC: () => 1,
    GetDIBits: (_s, _b, _start, h, bits: Buffer) => (bits.forEach((_, i) => (bits[i] = i % 97)), h),
  };
  const koffi = { struct: () => 0, load: () => ({ func: (sig: string) => calls[/(\w+)\(/.exec(sig.replace('__stdcall ', ''))![1]!]! }) };
  return loadGrab(koffi);
}
const answer = (g: unknown) => (typeof g === 'string' ? g : g ? 'picture' : 'nothing');

test('not in front: the corner is read only with nothing over it', () => {
  const corner: [number, number, number, number] = [1500, 0, 1920, 300];
  const elsewhere: [number, number, number, number] = [1920, 0, 3840, 1080];
  assert.equal(answer(desk([]).grab(1)), 'picture');
  assert.equal(answer(desk([{ rect: elsewhere }]).grab(1)), 'picture', 'a window on the second screen');
  assert.equal(answer(desk([{ rect: elsewhere }, { rect: corner }]).grab(1)), 'covered', 'any window above, not only the nearest');
  assert.equal(answer(desk([{ rect: corner, style: 0x80020 }]).grab(1)), 'covered', 'another program\'s click-through overlay');
  assert.equal(answer(desk([{ rect: corner, ours: true }]).grab(1)), 'covered', 'one of our own real windows');
  assert.equal(answer(desk([{ rect: corner, ours: true, style: 0x80020 }]).grab(1)), 'picture', 'our own overlay');
  assert.equal(answer(desk([{ rect: corner, cloaked: true }, { rect: corner, style: 0x80000, alpha: 0 }]).grab(1)), 'picture', 'neither can be seen');
  assert.equal(answer(desk([], { minimised: true }).grab(1)), 'away');
  assert.equal(answer(desk([]).whole(1)), 'away', 'the whole window only while in front');
  assert.equal(answer(desk([{ rect: corner }], { front: true }).grab(1)), 'picture', 'in front: as before');
});

test('after a miss the next look is a second later, mostly at the known rows alone; a whole search every few', async () => {
  const asked: { at: number; only: boolean }[] = [];
  let shown: Picture = picture;
  let now = 0;
  const { run, r } = rig({
    read: async (known) => (asked.push({ at: now, only: !!known?.only }), readHud(shown, known)),
    now: () => now,
  });
  const go = async (ms: number) => {
    for (let i = 0; i < ms / 500; i++, now += 500) await run(500);
  };
  void r;
  await go(3000);
  shown = blank;
  asked.length = 0;
  await go(20_000);
  assert.ok(asked.length >= 19, `a look a second: ${asked.length} in 20 s`);
  const whole = asked.filter((a) => !a.only).length;
  assert.ok(whole >= 3 && whole <= 6, `${whole} searches`);
  shown = picture;
  asked.length = 0;
  await go(3000);
  assert.ok(asked.slice(3).every((a) => !a.only), 'read again: nothing stays limited');
});

test('a timer a few ms early still looks once a second', async () => {
  const { r, watch } = rig();
  for (let i = 0; i < 20; i++) {
    // the half-second timer, as timers are: a little early or late
    r.now = i * 500 - (i % 2 ? 0 : 3) + (i === 0 ? 3 : 0);
    await watch.tick();
  }
  const gaps = r.looks.slice(1).map((at, i) => at - r.looks[i]!);
  assert.ok(gaps.every((g) => g <= HUD_STANDING_MS + 10), `${gaps}`);
  assert.ok(gaps.filter((g) => g > 1100 && g < 1900).length === 0, `${gaps}`);
});

test('telemetry silent about the player: the text that was just read is still read', async () => {
  const { r, run } = rig();
  await run(5000);
  r.inGame = false;
  r.looks.length = 0;
  await run(30_000);
  assert.ok(r.looks.length >= 9, `${r.looks.length} looks in 30 s, standing`);
});

test('the row is there but not enough to go by: the rows are searched for again every few looks', async () => {
  const searches: boolean[] = [];
  let bare = false;
  const { r, run } = rig({
    system: () => 'stanton',
    read: async (known) => {
      searches.push(!!known && !known.tops);
      // a station: nothing but one printing of the system's row, which is not enough
      const hud = readHud(picture, known?.tops ? known : null);
      return bare ? { ...hud, root: { x: body.centre.x, y: body.centre.y + body.radius + 100_000, z: 0 }, sure: false, zones: [] } : hud;
    },
  });
  await run(3000);
  bare = true;
  searches.length = 0;
  await run(20_000);
  assert.ok(searches.filter(Boolean).length >= 2, `${searches.filter(Boolean).length} searches in ${searches.length} looks`);
  void r;
});

test('the planet\'s row is printed once: a wrong sign or digit that keeps its distance from the centre is never taken', () => {
  const round = (p: { x: number; y: number; z: number }, deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    return { x: c * p.x - s * p.y, y: s * p.x + c * p.y, z: p.z };
  };
  // as the game would print it: the planet's row here is our own sums' place, turned
  const c = new HudCheck();
  const s = spotOn(body, at(0), 0), r = body.radius + s.height, flat = r * Math.cos((s.lat * Math.PI) / 180);
  const here = { x: flat * Math.cos((s.lon * Math.PI) / 180), y: flat * Math.sin((s.lon * Math.PI) / 180), z: r * Math.sin((s.lat * Math.PI) / 180) };
  const read = (zones: typeof here[], ms: number, sure = true) => c.accept({ root: at(0), sure, zones }, ms, 0, body.system);
  // taken from the system's rows alone, then a planet's row a long way round the circle
  read([], 0, true);
  assert.ok(read([], 1000, true));
  assert.deepEqual(read([round(here, 60)], 2000)?.p, at(0), 'far round: the system\'s row is taken instead');
  assert.deepEqual(read([round(here, 1)], 3000)?.p, at(0), 'a few kilometres round, on its own');
  assert.ok(read([here], 4000)!.bare, 'the first of the planet\'s rows waits for a second');
  assert.ok(!read([here], 5000)!.bare);
  assert.equal(read([round(here, 1)], 6000, false), null, 'out of reach of the last one');
});

test('with nothing carried only rows that agree digit for digit count', () => {
  const c = new HudCheck();
  const space = (x: number, sure: boolean) => ({ root: { x, y: 9e11, z: 0 }, sure, zones: [] });
  for (const ms of [0, 1000, 2000]) assert.equal(c.accept(space(1000, false), ms, 100, body.system), null);
  assert.equal(c.accept({ ...space(1000, true), loose: { root: { text: '', alone: 1, differ: false, rows: [] } } }, 3000, 100, body.system), null, 'made up of two');
  assert.equal(c.accept(space(1000, true), 4000, 100, body.system), null);
  assert.ok(c.accept(space(1050, true), 5000, 100, body.system));
  c.forget();
  assert.equal(c.accept(space(1100, false), 6000, 100, body.system), null, 'after a jump as at the start');
});

test('the camera\'s row alone is looked at between the full looks, and only with its row known', async () => {
  let now = 0;
  const asked: boolean[] = [];
  const cells = { cap: 8, advance: 7, tops: [] };
  const watch = new HudWatch({
    wanted: () => true, inGame: () => true, named: () => true, release: () => undefined, log: () => undefined, take: () => undefined,
    motion: () => ({ speed: 100, quantum: false }), system: () => body.system, now: () => now,
    read: async (_, camera = false) => (asked.push(camera), { root: { x: 1000, y: 9e11, z: 0 }, sure: true, zones: [], camDir: [camera ? 5 : 1, 2, 3], cells, at: now }),
  });
  await watch.lookCamera();
  assert.deepEqual(asked, [], 'no row known yet');
  await watch.tick();
  assert.deepEqual(watch.camera, [1, 2, 3], 'a full look brings it even before its position is taken');
  now = 300;
  await watch.lookCamera();
  assert.deepEqual(watch.camera, [5, 2, 3]);
  now = 950;
  await watch.lookCamera();
  assert.deepEqual(asked, [false, true], 'not in the way of the full look that is due');
  now = 10_000;
  assert.equal(watch.camera, null, 'old');
});

test('what only one printing gave counts where the speed says the ship is; further, both must have it', () => {
  const c = new HudCheck();
  const y = -2_610_000_100, x = -18_930_923_000;
  const text = (v: number) => (v / 1000).toFixed(4) + 'km';
  const row = (a: number, b: number) => `${text(a)} ${text(b)} 7.50m`;
  const both = (px: number, ms: number) => c.accept({ root: { x: px, y, z: 7.5 }, sure: true, zones: [] }, ms, 100, body.system);
  both(x, 0);
  assert.ok(both(x - 100, 1000));
  assert.ok(both(x - 200, 2000));
  /** One printing whole as `px`, the other with the hundreds of metres of x unreadable. */
  const one = (px: number, ms: number) => {
    const full = row(px, y), holed = full.slice(0, full.indexOf('.') + 1) + '?' + full.slice(full.indexOf('.') + 2);
    return c.accept({ root: { x: px, y, z: 7.5 }, sure: true, zones: [], loose: { root: { text: holed, alone: 1, differ: false, rows: [full, holed] } } }, ms, 100, body.system);
  };
  // it should be near x - 300: a confident misread 900 m off is not
  assert.equal(one(x - 1200, 3000), null);
  assert.equal(one(x - 400, 3000), null, 'one step of the digit that only one had');
  assert.ok(one(x - 300, 3000));
});
