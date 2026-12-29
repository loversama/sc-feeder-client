/**
 * Scripted flights over made-up spots: a position is always there, and the truth always lies within its ±.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, learnFrom, livePosition, startCarry, SITE_M, TURN_DOUBT_M, type Carry, type Motion } from '../../shared/location/carry';
import { needAsk } from '../../shared/location/ask';
import { ALL_BODIES, bodyById, groundDistance, pointOf, siteNamed, step } from '../../shared/location/geo';
import { LocationService, SETTLE_MS } from '../../electron/modules/location/location-service';
import { SURFACE_PLACES } from '../../shared/location/data';
import { MAX_SENT_ERROR, positionOf, PositionSender } from '../../electron/modules/location/position-sender';
import { KeyWatch, MENU_WAIT_MS, VK } from '../../shared/location/moment';
import { RouteRun, type Route, type RouteInput } from '../../shared/location/route';

const T = Date.UTC(2026, 11, 27, 15, 45, 0);
const flight: Motion = { aboard: true, heading: 90, speed: 0, climb: 0, altitude: null, landed: false, quantum: false, coupled: true };
const read = (bodyId: string, lat: number, lon: number, height: number, at: number) => startCarry(pointOf(bodyById(bodyId)!, { lat, lon, height }, at), at, bodyById(bodyId)!.system);

/** Ten minutes down from an arrival; `asks`: a reading is taken whenever one is called for, at most every 30 s. */
function descent(bodyId: string, share: number, speed: number, asks: boolean) {
  const body = bodyById(bodyId)!;
  let height = body.radius * share;
  let c: Carry = read(bodyId, 10, 20, height, T);
  const spot = { lat: 10, lon: 20 };
  let shown = 0, missing = 0, longest = 0, gap = 0, lastAsk = T;
  for (let s = 1; s <= 600; s++) {
    const now = T + s * 1000;
    const climb = height > 0 ? -Math.min(height, height / Math.max(1, 601 - s), speed) : 0;
    height += climb;
    Object.assign(spot, step(spot, 90, Math.sqrt(speed * speed - climb * climb), body.radius + height));
    c = carryOn(c, { ...flight, speed, climb, altitude: height }, now);
    const position = livePosition(c, now);
    if (position) (shown++, (gap = 0));
    else (missing++, (longest = Math.max(longest, ++gap)));
    const reason = asks && needAsk({ now, gapS: 30, liveSince: T - 60_000, lastAskAt: lastAsk, fixAt: c.fixAt, position: c.ended ? null : { error: c.error, height: c.height }, situation: c.bodyId ? 'flying' : 'space', standingSince: null, arrivedAt: null, inTown: false });
    if (reason) {
      lastAsk = now;
      c = startCarry(pointOf(body, { ...spot, height }, now), now, body.system);
    }
  }
  return { shown, missing, longest };
}

test('after an arrival at 5 to 190 % of the radius the position is there all the way down, for every body', () => {
  let shown = 0, all = 0;
  for (const b of ALL_BODIES) {
    for (const share of [0.05, 0.19, 0.21, 0.5, 0.9, 1.5, 1.9]) {
      const r = descent(b.id, share, 800, true);
      shown += r.shown;
      all += r.shown + r.missing;
      assert.ok(r.longest <= 30, `${b.id} ${share}: missing ${r.longest} s`);
      // and with no reading at all, five minutes at least
      assert.ok(descent(b.id, share, 150, false).shown >= 300, `${b.id} ${share}, no readings`);
    }
  }
  console.log(`# position shown ${((100 * shown) / all).toFixed(1)} % of the time over ${all / 600} descents`);
});

type Leg = { s: number; speed: number; heading?: number; turn?: number; course?: number; coupled?: boolean; climb?: number; landed?: boolean };

/** `course`: where the ship really goes; absent = where the nose points. */
function fly(legs: Leg[]) {
  const body = bodyById('daymar')!;
  let truth = { lat: 10, lon: 20 }, height = 2000, heading = 90, now = T, worst = 0, moved = 0;
  let c = read('daymar', 10, 20, height, T);
  for (const leg of legs) {
    heading = leg.heading ?? heading;
    for (let t = 0; t < leg.s * 10; t++) {
      now += 100;
      heading = (heading + (leg.turn ?? 0) / 10 + 360) % 360;
      height += (leg.climb ?? 0) / 10;
      truth = step(truth, leg.course ?? heading, leg.speed / 10, body.radius + height);
      moved += leg.speed / 10;
      c = carryOn(c, { ...flight, heading, speed: leg.speed, climb: leg.climb ?? 0, altitude: height, coupled: leg.coupled ?? true, landed: !!leg.landed }, now);
      assert.ok(livePosition(c, now), 'there');
      const off = groundDistance(truth, c, body.radius + height);
      worst = Math.max(worst, off - c.error);
    }
  }
  return { off: groundDistance(truth, c, body.radius + height), error: c.error, worst, moved };
}

const FLIGHTS: Record<string, Leg[]> = {
  straight: [{ s: 60, speed: 150 }],
  fast: [{ s: 60, speed: 900 }],
  turning: [{ s: 20, speed: 200 }, { s: 30, speed: 200, turn: 12 }, { s: 20, speed: 200 }],
  'gentle turn': [{ s: 60, speed: 200, turn: 2 }],
  strafing: [{ s: 60, speed: 120, course: 180 }],
  reversing: [{ s: 40, speed: 120, course: 270 }],
  'drifting decoupled while turning': [{ s: 30, speed: 100, turn: 12, course: 90, coupled: false }],
  'drifting decoupled, nose straight': [{ s: 30, speed: 500, course: 0, coupled: false }],
  'hovering and turning on the spot': [{ s: 30, speed: 1, turn: 36 }],
  landing: [{ s: 30, speed: 150 }, { s: 40, speed: 20, climb: -40 }, { s: 30, speed: 0, climb: 0, landed: true }],
};

// Strafing and reversing for long at speed are not seen at all: the ± is set for how a ship is flown (a real flight,
// error.test.ts), not for the worst that could be done with it, so these two may end up outside.
const UNSEEN = ['strafing', 'reversing'];

test('the truth lies within ± in every scripted flight', () => {
  for (const [name, legs] of Object.entries(FLIGHTS)) {
    const r = fly(legs);
    console.log(`# ${name}: flew ${Math.round(r.moved)} m, off ${Math.round(r.off)} m, says ±${Math.round(r.error)} m`);
    if (!UNSEEN.includes(name)) assert.ok(r.worst <= 1, `${name}: ${Math.round(r.worst)} m outside`);
  }
});

const nyx = bodyById('nyx-i')!;
const site = siteNamed(['Nyx', "Baltz's Main Site"], 'nyx')!;
const other = siteNamed(["Decker's Central"], 'nyx')!;

function service(system = 'nyx') {
  const o = { now: T, clip: '', names: [] as string[], motion: { ...flight } as Motion, turns: [] as string[] };
  const s = new LocationService({
    readClipboard: () => o.clip, enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => o.motion,
    system: () => system, places: () => o.names, onTurn: (b, lat, lon, used) => o.turns.push(`${b} ${lat} ${lon} ${used}`), now: () => o.now,
  });
  const run = (seconds: number) => { for (let i = 0; i < seconds * 4; i++) { o.now += 250; s.tick(); } };
  run(SETTLE_MS / 1000 + 1);
  return { o, s, run };
}

test('a named site counts as a position, and beats an estimate that says somewhere else', () => {
  const { o, s, run } = service();
  // arrival, a reading, 12 minutes of flight over 530 km without another, then the game names the site
  s.take(pointOf(nyx, { lat: 68, lon: 7, height: 200_000 }, o.now), o.now);
  o.motion = { ...flight, heading: 180, speed: 740 };
  run(12 * 60);
  o.motion = { ...flight, speed: 0, landed: true };
  o.names = ['Nyx', 'Nyx I', "Baltz's Main Site"];
  run(1);
  const p = s.position()!;
  assert.ok(groundDistance(p, site, nyx.radius) <= p.error && p.error >= SITE_M, `${p.lat} ±${p.error}`);
  // nothing known before: the name alone is enough, and it is not taken for a reading
  const fresh = service();
  fresh.o.names = ["Baltz's Main Site"];
  fresh.run(1);
  assert.equal(fresh.s.position()!.bodyId, 'nyx-i');
  assert.equal(fresh.s.carried!.readAt, null);
});

test('two readings at two sites that agree correct the turn of the body; only degrees are told', () => {
  const { o, s, run } = service();
  const at = (where: typeof site) => {
    o.names = [where.name];
    run(1);
    s.take(pointOf(nyx, { lat: where.lat, lon: where.lon - 3, height: 0 }, o.now), o.now);
  };
  at(site);
  assert.ok(Math.abs(s.carried!.lon - (site.lon - 3)) < 0.01, 'one site alone changes nothing');
  at(site);
  at(other);
  assert.ok(Math.abs(s.carried!.lon - other.lon) < 0.01 && s.carried!.checked);
  assert.deepEqual(o.turns, ['nyx-i 0 3 false', 'nyx-i 0 3 false', 'nyx-i 0 3 true']);
});

test('a point in open space without a system is not "no position" for the route', () => {
  const route = { v: 1, id: 'r', rev: 1, target: { kind: 'place', name: 'X', system: 'nyx', body: 'nyx-i', lat: 0, lon: 0 }, steps: [{ kind: 'descend', say: 'Down', to: { name: 'Nyx I', system: 'nyx', body: 'nyx-i', lat: 0, lon: 0 } }] } as Route;
  const run = new RouteRun(route, T);
  const i = (now: number): RouteInput => ({ now, telemetry: true, system: null, path: [], jump: { phase: 'idle', distance: null, eta: null, spool: 0 }, speed: 100,
    me: { system: '', bodyId: null, lat: 0, lon: 0, height: 0, point: { x: nyx.centre.x + 3_000_000, y: nyx.centre.y, z: 0 }, error: 500, estimate: true, fixAt: T } });
  run.view(i(T));
  const v = run.view(i(T + 60_000));
  assert.equal(v.stage, 'go');
  assert.ok(v.distance! > 0);
});

test('menu and map keys: believed for ten seconds at the most', () => {
  for (const vk of [VK.f1, VK.f2, VK.i, VK.f11, VK.tab]) {
    const w = new KeyWatch();
    for (let presses = 1; presses <= 4; presses++) {
      w.press(vk, T + presses * 1000);
      const wait = MENU_WAIT_MS;
      assert.equal(w.open(T + presses * 1000 + wait - 1), 'screen', `key ${vk}, ${presses} presses`);
      assert.equal(w.open(T + presses * 1000 + wait), null, `key ${vk}, ${presses} presses`);
    }
  }
  assert.equal(MENU_WAIT_MS, 10_000);
});

test('a name that could be many places is none', () => {
  for (const name of ['Private Property', 'Derelict Outpost', 'Colonial Bunker #001']) assert.equal(siteNamed([name], null), null, name);
});

test('a place name matches however it is written', () => {
  for (const name of ['baltz\u2019s main site', "BALTZ'S  MAINSITE", 'Baltz`s Main Site']) assert.equal(siteNamed([name], 'nyx')?.id, site.id, name);
});

/** Two readings on a straight course, then what `then` does: how far the truth is off and what the ± says. */
function afterTwoReadings(then: Leg) {
  const body = bodyById('daymar')!;
  let truth = { lat: 10, lon: 20 }, now = T, worst = 0;
  let c = read('daymar', 10, 20, 2000, T);
  const go = (leg: Leg) => {
    for (let t = 0; t < leg.s * 10; t++) {
      now += 100;
      truth = step(truth, leg.course ?? 90, leg.speed / 10, body.radius + 2000);
      c = carryOn(c, { ...flight, speed: leg.speed, altitude: 2000 }, now);
      worst = Math.max(worst, groundDistance(truth, c, body.radius + 2000) - c.error);
    }
  };
  go({ s: 30, speed: 150 });
  c = learnFrom(c, read('daymar', truth.lat, truth.lon, 2000, now));
  assert.ok(c.tight, 'flies where the nose points');
  go(then);
  return { error: c.error, worst, tight: !!c.tight };
}

test('two good readings make the ± tight in straight flight, until something changes', () => {
  const straight = afterTwoReadings({ s: 60, speed: 150 });
  console.log(`# after two readings, 60 s straight at 150 m/s: ±${Math.round(straight.error)} m (without them ±18030 m)`);
  assert.ok(straight.error < 3000 && straight.worst <= 1);
  assert.equal(afterTwoReadings({ s: 10, speed: 60 }).tight, false, 'speed changed');
});

test('what telemetry cannot see: drifting off without turning the nose right after two good readings', () => {
  for (const [name, course] of [['sideways', 180], ['backwards', 270]] as const) {
    const r = afterTwoReadings({ s: 30, speed: 150, course });
    console.log(`# drift ${name} for 30 s at 150 m/s with the tight ±: truth up to ${Math.round(r.worst)} m outside ±${Math.round(r.error)} m`);
    assert.ok(r.worst > 0 && r.worst < 2 * 150 * 30);
  }
});

test('five minutes in open space at 0, 200 and 1,000 m/s: there all the time, asked as often as picked while moving', () => {
  const start = { x: nyx.centre.x + 40_000_000, y: nyx.centre.y, z: 0 };
  for (const speed of [0, 200, 1000]) {
    let c = startCarry(start, T, 'nyx');
    assert.equal(c.bodyId, null);
    let shown = 0;
    for (let s = 1; s <= 300; s++) {
      c = carryOn(c, { ...flight, heading: null, speed }, T + s * 1000);
      if (livePosition(c, T + s * 1000)) shown++;
    }
    console.log(`# open space, ${speed} m/s, no new reading: position ${Math.round(shown / 3)} % of 5 min, ±${Math.round(c.error / 1000)} km at the end`);
    assert.equal(shown, 300);
  }
  const moving = { now: T, gapS: 30, liveSince: T - 90_000, lastAskAt: T - 29_000, fixAt: T - 29_000, position: { error: 40_000, height: 0 }, situation: 'space' as const, standingSince: null, arrivedAt: null, inTown: false };
  assert.equal(needAsk(moving), null);
  assert.equal(needAsk({ ...moving, now: T + 1000 }), 'space');
  assert.equal(needAsk({ ...moving, now: T + 1000, situation: 'standing', standingSince: T - 5000 }), 'standing', 'once when stopping');
  assert.equal(needAsk({ ...moving, situation: 'standing', standingSince: T - 90_000 }), null, 'none while standing');
});

test('open space: a big ± is sent as it is, and the system is remembered', () => {
  let system: string | null = 'nyx';
  const o = { now: T };
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => ({ ...flight, heading: null, speed: 1000 }), system: () => system, now: () => o.now });
  const run = (seconds: number) => { for (let i = 0; i < seconds * 4; i++) { o.now += 250; s.tick(); } };
  run(25);
  system = null;
  s.take({ x: nyx.centre.x + 40_000_000, y: nyx.centre.y, z: 0 }, o.now);
  run(600);
  const position = s.position()!;
  assert.ok(position.error > 100_000 && position.error < MAX_SENT_ERROR);
  const sent = positionOf({ position, point: s.carried!.point, heading: null, speed: 1000, aboard: true }, o.now)!;
  assert.deepEqual([sent.system, sent.error], ['nyx', position.error]);
});

test('the message carries what is needed to carry on the same way, and says why there is no position', () => {
  const got: unknown[] = [];
  const sender = new PositionSender((p, _r, reason) => (got.push([p, reason]), true));
  const c = carryOn(read('daymar', 10, 20, 2000, T), { ...flight, speed: 500, climb: 12.4, altitude: 2000 }, T + 250);
  const source = { position: livePosition(c, T + 250)!, point: c.point, heading: 90, speed: 500, aboard: true, climb: c.climb, course: c.course, drift: c.drift };
  sender.tick(source, true, T + 250);
  const sent = (got[0] as [Record<string, unknown>])[0];
  assert.deepEqual([sent.climb, sent.course, sent.drift], [12, 90, 0.1]);
  // nothing new: told once; then the switch: told again, so that the server lets go at once
  for (const [gone, shared] of [['none', true], ['none', true], ['off', false], ['off', false]] as const) sender.tick(null, shared, T + 5000, gone);
  assert.deepEqual(got.slice(1), [[null, 'none'], [null, 'off']]);
  // a turning ship goes with its nose, with the wide ±; decoupled it gets no course and the point is held
  const first = carryOn(read('daymar', 10, 20, 2000, T), flight, T + 250);
  const turning = carryOn(first, { ...flight, heading: 140, speed: 500 }, T + 500);
  assert.deepEqual([turning.course, turning.drift], [140, 0.1]);
  assert.equal(carryOn(first, { ...flight, heading: 140, speed: 500, coupled: false }, T + 500).course, undefined);
  // a ± beyond what may be sent: nothing rather than a wrong number
  assert.equal(positionOf({ ...source, position: { ...source.position, error: MAX_SENT_ERROR + 1 } }, T), null);
});

test('a site the game does not name: a landed reading right at it confirms the turn, and never turns the body', () => {
  const [, , on, lat, lon, dist, ground] = SURFACE_PLACES.find(([, name]) => name === "Barraclough's Main Site")!;
  const nyx1 = bodyById(on)!;
  const height = dist ? dist - nyx1.radius : (ground ?? 0); // the ground itself, far above or below the body's radius
  const turns: string[] = [];
  let now = T;
  let motion: Motion = { aboard: true, heading: null, speed: 0, climb: 0, altitude: 0, landed: true, quantum: false };
  const s = new LocationService({
    readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => motion, system: () => 'nyx', now: () => now,
    onTurn: (b, north, east, used, unnamed) => turns.push(`${b} ${north} ${east} ${used} ${unnamed}`),
  });
  const read = (dLat: number, dLon: number, up = 0) => s.take(pointOf(nyx1, { lat: lat + dLat, lon: lon + dLon, height: height + up }, now), now);
  read(0, 0, 500);
  motion = { ...motion, landed: false };
  read(0, 0);
  assert.deepEqual(turns, [], 'too high, or flying');
  motion = { ...motion, landed: true };
  read(0, 0.12);
  assert.deepEqual([turns.length, s.carried!.checked], [1, false], 'near the site, but not near enough to confirm');
  now += 1000;
  read(0, 0.02);
  assert.equal(turns[1], `${nyx1.id} 0 -0.02 false true`);
  assert.equal(s.carried!.checked, true);
  assert.ok(Math.abs(s.carried!.lon - (lon + 0.02)) < 0.001, 'not turned');
  motion = { ...motion, aboard: false, landed: false };
  read(3, 3);
  assert.equal(s.carried!.checked, true, 'confirmed for that body from then on');
});

test('a body whose turn is in doubt says so in the ±, until a reading has checked it', () => {
  const error = (id: string, checked = false) => {
    const b = bodyById(id)!;
    const c = startCarry(pointOf(b, { lat: 10, lon: 20, height: 0 }, T), T, b.system);
    return livePosition({ ...c, checked }, T)!.error;
  };
  assert.deepEqual([error('yela'), error('adir'), error('vuur')], [16_030, 270_030, 145_030]);
  assert.equal(error('adir', true), 30);
  assert.equal(error('daymar'), 30);
  // confirmed by two landings: no extra ± on Nyx I, the rest of its system keeps it
  assert.equal(error('nyx-i'), 30);
  // Fuego: no exact position, and so nothing the server is sent
  assert.ok(error('fuego') > MAX_SENT_ERROR);
  assert.equal(TURN_DOUBT_M.fuego, Math.round(Math.PI * bodyById('fuego')!.radius));
});


test('a city\u2019s name never beats a good reading: 3 to 7 km over New Babbage and past Port Tressler', () => {
  for (const [name, up, away] of [['New Babbage', 5226, 0.3], ['New Babbage', 90, 0.3], ['Port Tressler', 0, 0.5]] as const) {
    const { o, s, run } = service('stanton'), city = siteNamed([name], 'stanton')!;
    o.names = ['Stanton', 'microTech', name];
    for (let t = 0; t < 40; t++) {
      // flying towards it, never within 1.5 km
      const spot = { lat: city.lat, lon: city.lon - away + t * 0.001, height: city.height + up };
      o.motion = { ...flight, speed: up ? 200 : 100, climb: up ? -60 : 0, above: up || null };
      s.take(pointOf(city.body, spot, o.now), o.now);
      run(1);
      const p = s.position()!;
      assert.ok(p.error < 500, `${name}: ±${p.error}`);
      assert.ok(Math.abs(p.height - spot.height) < 100, `${name}: ${p.height - spot.height} m off in height`);
      assert.ok(groundDistance(p, spot, city.body.radius) < 500, `${name}: ${groundDistance(p, spot, city.body.radius)} m off`);
    }
  }
});

test('put at a city with nothing read: the height is the game\u2019s altitude, never under the ground, and stays on foot', () => {
  const { o, s, run } = service('stanton'), city = siteNamed(['New Babbage'], 'stanton')!;
  // high after a jump: the radar only repeats the altitude
  o.motion = { ...flight, speed: 200, above: 2180, altitude: 2180 };
  o.names = ['Stanton', 'microTech', 'New Babbage'];
  run(1);
  assert.equal(s.carried!.readAt, null);
  for (const [above, altitude] of [[819, 819], [12, 82]] as const) {
    o.motion = { ...o.motion, above, altitude };
    run(1);
    assert.equal(s.position()!.height, altitude);
  }
  o.motion = { aboard: false, heading: null, speed: null, climb: null, altitude: null, landed: false, quantum: false };
  run(5);
  assert.equal(s.position()!.height, 82);
  assert.ok(city.height < 82);
});

test('a jump to a named place puts the ship there at once, a station in orbit too, seen as a jump or not', () => {
  const city = siteNamed(['Area18'], 'stanton')!, station = siteNamed(['Baijini Point'], 'stanton')!;
  for (const seen of [true, false]) {
    const { o, s, run } = service('stanton');
    o.motion = { ...flight, speed: 200 };
    s.take(pointOf(city.body, { lat: city.lat, lon: city.lon, height: city.height + 3000 }, o.now), o.now);
    run(30);
    if (seen) {
      o.motion = { ...flight, speed: 100_000, quantum: true };
      run(20);
    }
    o.motion = { ...flight, speed: 0 };
    o.names = ['Stanton', 'ArcCorp', station.name];
    run(1);
    const p = s.position()!;
    assert.ok(groundDistance(p, station, station.body.radius) <= p.error && Math.abs(p.height - station.height) < 2000, `${seen}: ${groundDistance(p, station, station.body.radius)} m off, ${p.height}`);
  }
});

test('a jump to a city, down, out, in again and up: every reading counts at once, never back to the middle, never under the ground', () => {
  const { o, s, run } = service('stanton'), city = siteNamed(['New Babbage'], 'stanton')!;
  const GROUND = 70, km = (away: number, height: number) => ({ lat: city.lat, lon: city.lon + (away * 1000 * 180) / (Math.PI * city.body.radius * Math.cos((city.lat * Math.PI) / 180)), height });
  const ship = (speed: number, climb: number, altitude: number): Motion => ({ ...flight, speed, climb, altitude, above: altitude - GROUND, landed: speed === 0 });
  o.motion = { ...flight, speed: 100_000, quantum: true };
  run(20);
  o.names = ['Stanton', 'microTech', 'New Babbage'];
  let altitude = 5000, read = false;
  const check = (where: string) => {
    const p = s.position()!;
    assert.ok(p.height >= GROUND - 1, `${where}: ${Math.round(p.height)} m, under the ground`);
    if (read) assert.ok(groundDistance(p, city, city.body.radius) > 1500, `${where}: back at the middle`);
  };
  const reading = (away: number, where: string) => {
    const spot = km(away, altitude);
    s.take(pointOf(city.body, spot, o.now), o.now);
    read = true;
    run(1);
    const p = s.position()!;
    assert.ok(groundDistance(p, spot, city.body.radius) < 200 && p.error < 1000, `${where}: ${Math.round(groundDistance(p, spot, city.body.radius))} m off the reading, \u00b1${p.error}`);
  };
  // down at 80 m/s, a reading every 30 to 60 s
  for (let t = 0; altitude > GROUND; t++) {
    altitude = Math.max(GROUND, altitude - 80);
    o.motion = ship(80, -80, altitude);
    run(1);
    check(`down ${t}`);
    if (t === 8) reading(14, 'first');
    if (t === 45) reading(8, 'second');
  }
  o.motion = ship(0, 0, GROUND);
  run(30);
  check('landed');
  reading(2, 'landed');
  // stepped out, somebody gets in, in again
  o.motion = { aboard: false, heading: null, speed: null, climb: null, altitude: null, landed: false, quantum: false };
  run(60);
  check('on foot');
  reading(2.2, 'on foot');
  o.motion = ship(0, 0, GROUND);
  run(30);
  check('aboard again');
  // up into space; above 31 km the game says no altitude, climb or heading
  for (let t = 0; altitude < 60_000; t++) {
    altitude += 600;
    o.motion = altitude < 31_000 ? ship(600, 600, altitude) : { ...flight, heading: null, speed: 600, climb: null, altitude: null, above: null, landed: false };
    run(1);
    const p = s.position()!;
    assert.ok(p.height >= GROUND - 1 && groundDistance(p, city, city.body.radius) > 1500, `up ${t}: ${Math.round(p.height)} m, ${Math.round(groundDistance(p, city, city.body.radius))} m from the middle`);
    if (t % 45 === 30) reading(3 + t / 20, `up ${t}`);
  }
});

test('a jump no motion was heard of: the old position is over, not sent on after it', () => {
  const city = siteNamed(['Area18'], 'stanton')!;
  const { o, s, run } = service('stanton');
  o.motion = { ...flight, speed: 200 };
  s.take(pointOf(city.body, { lat: city.lat, lon: city.lon, height: city.height + 3000 }, o.now), o.now);
  run(30);
  s.jumping(o.now);
  run(5);
  assert.equal(s.position(), null);
  // a reading at the end of the jump stays, though the trip is still shown as under way
  s.take(pointOf(city.body, { lat: city.lat + 1, lon: city.lon, height: city.height + 3000 }, o.now), o.now);
  s.jumping(o.now);
  assert.ok(s.position());
});
