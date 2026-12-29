import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StickWatch } from '../../shared/location/sticks';
import { busyWith, Steady, type ShipSample } from '../../shared/location/good-moment';
import { AutoAsk, type AutoDeps } from '../../electron/modules/location/auto-ask';
import { SCAN } from '../../electron/modules/location/typer';

const cruise: ShipSample = { heading: 90, speed: 200, climb: 0, radar: 5000, gear: 'up', landed: false };

test('steady: three seconds of the same course, not a turn, a change of speed or a hole in the readings', () => {
  const run = (change: (t: number) => Partial<ShipSample> | null) => {
    const s = new Steady();
    let last = false;
    for (let t = 0; t <= 6000; t += 50) {
      const c = change(t);
      last = s.next(c === null ? undefined : { ...cruise, ...c }, t);
    }
    return last;
  };
  assert.equal(run(() => ({})), true);
  assert.equal(run((t) => ({ heading: (359.5 + t / 10_000) % 360 })), true, 'a tenth of a degree a second is the way round a planet');
  assert.equal(run((t) => ({ heading: 90 + t / 500 })), false, 'turning');
  assert.equal(run((t) => ({ speed: 200 + t / 100 })), false, 'speeding up');
  assert.equal(run((t) => ({ climb: t > 4000 ? 20 : 0 })), false, 'pulling up');
  assert.equal(run((t) => ({ gear: t > 4000 ? 'down' : 'up' })), false);
  assert.equal(run((t) => (t > 4000 && t < 5500 ? null : {})), false, 'a hole starts it again');
});

test('busy: turret, gun, fight, low flight and steering', () => {
  const at = { now: 100_000, aboard: true, ship: cruise, steady: true };
  assert.equal(busyWith(at), null);
  assert.equal(busyWith({ ...at, turret: true }), 'turret');
  assert.equal(busyWith({ ...at, steady: false }), 'steering');
  assert.equal(busyWith({ ...at, ship: { ...cruise, radar: 100 } }), 'low');
  assert.equal(busyWith({ ...at, ship: { ...cruise, radar: 2, speed: 0, landed: true } }), null);
  assert.equal(busyWith({ ...at, lastFightAt: 85_000 }), 'in a fight');
  assert.equal(busyWith({ ...at, lastShotAt: 85_000 }), 'in a fight');
  assert.equal(busyWith({ ...at, lastFightAt: 70_000 }), null);
  const foot = { now: 100_000, aboard: false, steady: false };
  assert.equal(busyWith(foot), null);
  assert.equal(busyWith({ ...foot, gunInHand: true }), 'gun in hand');
  assert.equal(busyWith({ ...foot, lastFightAt: 45_000 }), 'in a fight');
});

/** Half an hour of play, second by second. Each part says what the player is doing and whether a try would disturb. */
type Part = { name: string; s: number; active: boolean; aboard: boolean; key?: (t: number) => boolean; mouse?: (t: number) => boolean; ship?: (t: number) => Partial<ShipSample>; gun?: boolean; hit?: (t: number) => boolean; turret?: boolean; menu?: boolean };
const every = (ms: number, down: number) => (t: number) => t % ms < down;
const PARTS: Part[] = [
  { name: 'walking to the ship', s: 90, active: true, aboard: false, key: every(3000, 2600) },
  { name: 'take-off', s: 60, active: true, aboard: true, key: every(2000, 1500), ship: (t) => ({ speed: t / 500, climb: 10, radar: t / 400 }) },
  { name: 'flying by hand, keys', s: 120, active: true, aboard: true, key: every(4000, 700), ship: (t) => ({ heading: (t / 100) % 360 }) },
  { name: 'flying by stick, no keys at all', s: 120, active: true, aboard: true, ship: (t) => ({ heading: (90 + 30 * Math.sin(t / 2000) + 360) % 360, speed: 200 + 40 * Math.sin(t / 1500) }) },
  { name: 'long steady cruise', s: 300, active: false, aboard: true },
  { name: 'fight', s: 120, active: true, aboard: true, hit: every(8000, 50), ship: (t) => ({ speed: 150 + (t % 3000) / 50 }) },
  { name: 'low over the ground', s: 90, active: true, aboard: true, ship: () => ({ radar: 80 }) },
  { name: 'landed, sitting', s: 180, active: false, aboard: true, ship: () => ({ speed: 0, radar: 1, landed: true, gear: 'down' }) },
  { name: 'walking and looking about', s: 240, active: true, aboard: false, key: every(5000, 3000), mouse: every(700, 100) },
  { name: 'shooting', s: 120, active: true, aboard: false, gun: true, key: every(9000, 200), hit: every(40_000, 50) },
  { name: 'typing', s: 90, active: true, aboard: false, key: every(400, 120) },
  // looking around counts for nothing once a reading is due
  { name: 'looting, mouse only', s: 120, active: false, aboard: false, mouse: every(2500, 1200) },
  { name: 'menu open', s: 60, active: true, aboard: false, menu: true },
  { name: 'turret', s: 90, active: true, aboard: true, turret: true },
];

test('half an hour of play: not one try while the player is doing something', async () => {
  let now = 1_000_000;
  let part = PARTS[0];
  let into = 0;
  let lastInput = 0;
  let seq = 1;
  let text = 'note';
  let lastFightAt: number | null = null;
  const tries: { part: string; into: number }[] = [];
  const held = () => !!part.key?.(into);
  const deps: AutoDeps = {
    keys: {
      send: (scan, up) => {
        if (scan === 0x1c && !up && text === '/showlocation') {
          text = 'Coordinates: x:1000000.0 y:2000000.0 z:3000000.0';
          seq++;
        }
        return true;
      },
      paste(scan) { return [this.send(SCAN.ctrl, false), this.send(scan, false), this.send(scan, true), this.send(SCAN.ctrl, true)].every(Boolean); },
      chat: async () => ({ learned: true, seen: async () => true, missed: () => undefined }),
      pasteScan: () => 0x2f,
      down: () => false,
      anyHeld: held,
      capsLock: () => false,
      clipboardSeq: () => seq,
      writeClipboard: (t) => ((text = t), void seq++),
      gameInFront: () => true,
      sleep: async (ms) => void (now += ms),
      inputIdleMs: () => now - lastInput,
    },
    now: () => now,
    chatLearned: () => true,
    chatLesson: () => undefined,
    on: () => true,
    gameRunning: () => true,
    situation: () => {
      const landed = !!part.ship?.(into).landed;
      return { situation: !part.aboard ? 'foot' : landed ? 'standing' : 'flying', fixAt, position: { error: 3000, height: 1000 }, standingSince: landed ? now - into : null, arrivedAt: null, liveSince: 0, gapS: 30, inTown: false, footFixes: null };
    },
    moment: () => ({ menu: !!part.menu, down: false, lastFightAt, landing: false, jumping: false, seated: part.aboard, gunInHand: !!part.gun, turret: !!part.turret, ship: part.aboard ? { ...cruise, ...part.ship?.(into) } : undefined }),
    readClipboard: () => text,
    saveClipboard: () => ({ restore: () => ((text = 'note'), void seq++) }),
    clipboardPrivate: () => false,
    clipboardEmpty: () => false,
    take: () => ((fixAt = now), true),
    ignoreClipboard: () => undefined,
    status: () => undefined,
    log: (line) => void (line.startsWith('asked (') && tries.push({ part: part.name, into })),
  };
  let fixAt = 0;
  const auto = new AutoAsk(deps);
  auto.playerRead();
  for (part of PARTS) {
    const end = now + part.s * 1000;
    const start = now;
    while (now < end) {
      into = now - start;
      if (held() || part.mouse?.(into)) lastInput = now;
      if (part.hit?.(into)) lastFightAt = now;
      await auto.tick();
      now += 50;
    }
  }
  const bad = tries.filter((t) => PARTS.find((p) => p.name === t.part)!.active);
  assert.deepEqual(bad, []);
  assert.ok(tries.some((t) => t.part === 'long steady cruise'), JSON.stringify(tries));
  assert.ok(tries.some((t) => t.part === 'landed, sitting'), JSON.stringify(tries));
});

test('away from planets under way: right after a jump, or 20 s unchanged and untouched', () => {
  const away = { arrivedAt: null, steadyLong: true, lastInputAt: 50_000 };
  const at = { now: 100_000, aboard: true, ship: { ...cruise, heading: null, radar: null }, steady: true, away };
  assert.equal(busyWith(at), null);
  assert.equal(busyWith({ ...at, away: { ...away, steadyLong: false } }), 'steering');
  assert.equal(busyWith({ ...at, away: { ...away, lastInputAt: 90_000 } }), 'steering');
  assert.equal(busyWith({ ...at, away: { arrivedAt: 95_000, steadyLong: false, lastInputAt: 90_000 } }), null);
  assert.equal(busyWith({ ...at, ship: { ...at.ship, speed: 0 }, away: { ...away, steadyLong: false } }), null, 'standing as before');
});

test('sticks: a move or a held button is input; noise and a switch left on are left out', () => {
  const stick = (x: number, buttons = 0, pov = 0xffff) => [{ id: 0, axes: [x], buttons, pov }];
  const w = new StickWatch();
  assert.equal(w.look(stick(30_000), 0), false, 'where it rests');
  assert.equal(w.look(stick(30_500), 100), false, 'noise');
  assert.equal(w.look(stick(33_000), 200), true);
  assert.equal(w.look(stick(33_000), 300), false, 'held still: the ship shows it');
  assert.equal(w.look(stick(33_000, 4), 400), true);
  assert.equal(w.look(stick(33_000, 0, 9000), 500), true);
  // a switch that stays on
  assert.equal(w.look(stick(33_000, 2), 1000), true);
  assert.equal(w.look(stick(33_000, 2), 61_000), false);
  assert.equal(w.ignored, true);
  assert.equal(w.look(stick(33_000, 3), 61_100), true, 'another button still counts');
  // an axis that never rests
  const n = new StickWatch();
  let used = true;
  for (let t = 0; t <= 61_000; t += 100) used = n.look(stick(t % 200 ? 10_000 : 20_000), t);
  assert.equal(used, false);
});
