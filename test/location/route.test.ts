import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRoute, RouteRun, RouteHolder, LOST_MS, PERSON_MS, ROUTE_KEEP_MS, tickDue, CONFIRM_MS, DONE_MS, ARRIVE_FIX_MS, ARRIVE_WAIT_MS, type Route, type RouteInput, type RouteSpot } from '../../shared/location/route';
import { ALL_BODIES, pointOf } from '../../shared/location/geo';
import { RouteKey } from '../../electron/modules/location/route-key';
import { boxState, cutMiddle, farText } from '../../shared/location/route-words';

const T = Date.UTC(2026, 0, 1);
const moon = ALL_BODIES.find((b) => b.system === 'stanton')!;
const at = (lat: number, lon: number, name = 'Pin 1'): RouteSpot => ({ name, system: 'stanton', body: moon.id, lat, lon });
const station: RouteSpot = { name: 'Station', system: 'stanton', space: { x: 1000, y: 0, z: 0 } };
const route = (steps: Route['steps'], kind: Route['target']['kind'] = 'ground'): Route => ({ v: 1, id: 'test-route-1', rev: 1, target: { ...steps.at(-1)!.to, kind }, steps });
const me = (lat: number, lon: number, o: Partial<NonNullable<RouteInput['me']>> = {}): NonNullable<RouteInput['me']> => ({
  system: 'stanton', bodyId: moon.id, lat, lon, height: 1000, point: pointOf(moon, { lat, lon, height: 1000 }, T), error: 30, estimate: false, fixAt: T + 1, ...o,
});
const input = (o: Partial<RouteInput> = {}): RouteInput => ({ now: T, telemetry: true, system: 'stanton', path: [], jump: { phase: 'idle', distance: null, eta: null }, me: null, speed: null, ...o });

test('a route is checked field by field and refused as a whole', () => {
  const good = route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 2) }]);
  assert.deepEqual(sanitizeRoute(good), good);
  assert.equal(sanitizeRoute({ ...good, steps: [{ ...good.steps[0], say: `a\nb${'x'.repeat(90)}` }] })!.steps[0].say.length, 60);
  const bad = [null, 7, { ...good, v: 2 }, { ...good, id: 'Short' }, { ...good, steps: [] }, { ...good, steps: Array(65).fill(good.steps[0]) },
    { ...good, steps: [{ ...good.steps[0], kind: 'walk' }] }, { ...good, steps: [{ ...good.steps[0], to: at(91, 0) }] },
    { ...good, steps: [{ ...good.steps[0], to: { name: 'x', system: 'stanton' } }] }, { ...good, steps: [{ ...good.steps[0], to: { ...at(1, 2), body: 'nowhere' } }] },
    { ...good, extra: 'x'.repeat(33_000) }];
  for (const b of bad) assert.equal(sanitizeRoute(b), null, JSON.stringify(b)?.slice(0, 80));
});

test('a height up to 5,000 km passes: Seraphim Station is 761 km above Crusader', () => {
  const above = (alt: number) => route([{ kind: 'ground', say: 'x', to: { ...at(1, 2), alt } }]);
  for (const alt of [761_000, 5_000_000]) assert.equal(sanitizeRoute(above(alt))!.steps[0].to.alt, alt);
  assert.equal(sanitizeRoute(above(5_000_001)), null);
});

test('over the ground: distance, bearing, and done within 200 m with an exact enough position', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 0) }]), T);
  const i = input({ me: me(0, 0), speed: 100 });
  const v = run.view(i);
  assert.equal(Math.round(v.bearing!), 0);
  assert.ok(v.distance! > 1000 && v.seconds! > 0);
  run.advance(input({ me: me(1, 0, { error: 900 }) }));
  assert.equal(run.status, 'running');
  run.advance(input({ me: me(1, 0), above: 50 }));
  assert.equal(run.status, 'arrived');
});

test('quantum: a jump that ends counts once a new reading says it ended there', () => {
  const run = new RouteRun(route([{ kind: 'quantum', say: 'Quantum to the station', to: station }, { kind: 'arrive', say: 'Fly in', to: station }]), T);
  assert.equal(run.view(input()).stage, 'set');
  run.advance(input({ jump: { phase: 'travelling', distance: 5000, eta: 4 } }));
  assert.equal(run.view(input({ jump: { phase: 'travelling', distance: 5000, eta: 4 } })).stage, 'jumping');
  run.advance(input({ now: T + 10 }));
  assert.equal(run.index, 0, 'no reading yet');
  run.advance(input({ now: T + 20, me: me(0, 0, { bodyId: null, point: { x: 30_000, y: 0, z: 0 }, fixAt: T + 15 }) }));
  assert.equal(run.index, 1);
});

test('quantum and gate by the game\'s own place names', () => {
  const run = new RouteRun(route([
    { kind: 'quantum', say: 'Quantum to the gateway', to: station, match: ['Test_Gateway'] },
    { kind: 'gate', say: 'Go through', to: { ...station, system: 'pyro' } },
  ]), T);
  run.advance(input({ path: ['test_gateway'] }));
  assert.equal(run.index, 1);
  run.advance(input({ system: 'pyro' }));
  assert.equal(run.status, 'arrived');
});

test('no position over the ground: kept for a while, then lost', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 0) }]), T);
  const far = run.view(input({ me: me(0, 0) })).distance;
  assert.equal(run.view(input({ now: T + 100 })).stage, 'go');
  const lost = run.view(input({ now: T + 100 + LOST_MS }));
  assert.deepEqual([lost.stage, lost.distance, lost.needsReading], ['lost', far, true]);
});

test('the holder: same route keeps its step, two a second at most, a person\'s route runs out', () => {
  const h = new RouteHolder();
  const r = route([{ kind: 'ground', say: 'Go', to: at(1, 0) }, { kind: 'ground', say: 'Go on', to: at(2, 0) }], 'person');
  assert.ok(h.set(r, T));
  h.run!.next(T);
  assert.equal(h.set(r, T + 100), false);
  assert.ok(h.set(r, T + 1000));
  assert.equal(h.run!.index, 1);
  assert.ok(h.set({ ...r, rev: 2 }, T + 2000));
  assert.equal(h.run!.index, 1, 'only the numbers may differ: the step stays');
  h.tick(T + 2000 + PERSON_MS - 1);
  assert.equal(h.run!.status, 'running');
  h.tick(T + 2000 + PERSON_MS);
  assert.equal(h.run!.status, 'ended');
  h.tick(T + 2000 + PERSON_MS + DONE_MS);
  assert.equal(h.run, null);
  h.restore(r, 1, T, T);
  assert.equal(h.run, null, "a person's route is not kept");
  h.restore({ ...r, target: { ...r.target, kind: 'ground' } }, 1, T, T);
  assert.equal(h.run!.index, 1);
});

test('the words of the box', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: { ...at(1, 0), alt: 0 } }]), T);
  const i = input({ me: me(0, 0), speed: 100 });
  const ahead = boxState(run.view(i), 0, 'F9');
  assert.equal(ahead.title, 'Fly heading 000°');
  assert.match(ahead.detail, /^Pin 1 · .* below you$/);
  assert.match(ahead.small, /^about /);
  const behind = boxState(run.view(i), 120, 'F9');
  assert.deepEqual([behind.title, behind.small], ['Turn left to 000°', '']);
  const gate = new RouteRun(route([{ kind: 'gate', say: 'Go through the gateway', to: { ...station, system: 'pyro' } }]), T);
  assert.equal(boxState(gate.view(input()), null, 'F9').detail, 'To Pyro');
  const later = boxState(gate.view(input({ now: T + CONFIRM_MS, byHand: true })), null, 'F9');
  assert.deepEqual([later.detail, later.key], ['Through? Press', 'F9']);
  assert.deepEqual([farText(12), farText(24.6e9), farText(1.25e6)], ['10 m', '24.6 Gm', '1.3 Mm']);
  assert.equal(cutMiddle('Jump to Shubin Mining Facility SCD-1', ['Shubin Mining Facility SCD-1'], (t) => t.length <= 30), 'Jump to Shubin Mining F… SCD-1');
  const north = 'Test Mining Company Facility North 12';
  assert.equal(cutMiddle(north, [north], (t) => t.length <= 22), 'Test Mining… North 12');
});

test('a new rev keeps the step; leaving the steps is said, not guessed', () => {
  const holder = new RouteHolder();
  const steps = [{ kind: 'gate', say: 'Go through the gateway', to: { ...station, system: 'pyro' } }, { kind: 'quantum', say: 'Quantum to X', to: { ...station, system: 'pyro' } }] as Route['steps'];
  const first = route(steps);
  holder.set(first, T);
  holder.run!.next(T);
  holder.set({ ...first, rev: first.rev + 1 }, T + 1000);
  assert.equal(holder.run!.index, 1);
  holder.set({ ...first, rev: first.rev + 2, steps: [steps[1]] }, T + 2000);
  assert.equal(holder.run!.index, 0);
  const view = holder.run!.view(input({ system: 'nyx' }));
  assert.equal(view.stage, 'off');
  assert.equal(boxState(view, null, 'Insert').title, 'Off the route');
});

test('a route with no progress for 12 hours is dropped, at the start and while the app runs', () => {
  const H = 3600_000;
  const r = route([{ kind: 'ground', say: 'Go', to: at(1, 0) }, { kind: 'ground', say: 'Go on', to: at(2, 0) }]);
  assert.equal(ROUTE_KEEP_MS, 12 * H);
  const kept = new RouteHolder();
  kept.restore(r, 1, T - 11 * H, T);
  assert.equal(kept.run!.index, 1);
  const old = new RouteHolder();
  old.restore(r, 1, T - 13 * H, T);
  assert.equal(old.run, null);
  old.restore(r, 1, undefined, T);
  assert.equal(old.run, null, 'stored without a time');

  const h = new RouteHolder();
  h.set(r, T);
  h.tick(T + 11 * H);
  assert.ok(h.run, 'game closed for 11 h');
  h.tick(T + 13 * H, true);
  assert.equal(h.run, null, 'woken after 13 h, game or not');

  const g = new RouteHolder();
  g.set(r, T);
  g.tick(T + 11 * H, true);
  g.tick(T + 22 * H);
  assert.ok(g.run, 'the running game counted as progress');
  g.run!.next(T + 22 * H);
  g.tick(T + 22 * H);
  g.tick(T + 33 * H);
  assert.ok(g.run, 'so did the step');
  g.tick(T + 35 * H);
  assert.equal(g.run, null);
});

test('with the game closed the route is looked at once a second', () => {
  assert.equal(tickDue(T + 100, T, true), true);
  assert.equal(tickDue(T + 900, T, false), false);
  assert.equal(tickDue(T + 1000, T, false), true);
});

test('a long way is taken whole, each step counted, with what comes after it named', () => {
  const steps: Route['steps'] = Array.from({ length: 21 }, (_, i) => ({ kind: 'quantum', say: `Quantum to stop ${i + 1}`, to: station }));
  const run = new RouteRun(sanitizeRoute(route(steps))!, T);
  run.next(T);
  run.next(T);
  const box = boxState(run.view(input()), null, 'F9');
  assert.equal(box.stepLine, 'STEP 3 OF 21');
  assert.equal(box.then, 'then: Quantum to stop 4');
  for (let n = 0; n < 18; n++) run.next(T);
  assert.equal(boxState(run.view(input()), null, 'F9').then, '', 'nothing after the last');
});

test('a climb away is over by height, or when the jump starts; a way round only by the jump', () => {
  const ground = { ...at(0, 0), alt: 0 };
  const way = (say: string) => route([{ kind: 'climb', say, to: ground }, { kind: 'quantum', say: 'Quantum to Station', to: station }, { kind: 'arrive', say: 'Fly in', to: station }]);
  const low = new RouteRun(way('Take off and climb away'), T);
  low.advance(input({ me: me(0, 0, { height: 3000 }) }));
  assert.equal(low.index, 0);
  assert.equal(low.view(input({ me: me(0, 0) })).distance, null);
  low.advance(input({ me: me(0, 0, { height: 6000 }) }));
  assert.equal(low.index, 1);
  const jumping = input({ jump: { phase: 'travelling', distance: 5000, eta: 4 } });
  const round = new RouteRun(way('Go round first'), T);
  round.advance(input({ me: me(0, 0, { height: 60_000 }) }));
  assert.equal(round.index, 0);
  round.advance(jumping);
  assert.equal(round.index, 1);
  assert.equal(round.view(jumping).stage, 'jumping');
});

test('arrived with no name in the log and no reading for two minutes: a reading is asked for, never the key', () => {
  const run = new RouteRun(route([{ kind: 'quantum', say: 'Quantum to Station', to: station, match: ['Some Station'] }, { kind: 'arrive', say: 'Fly in', to: station }]), T);
  const jumping = input({ jump: { phase: 'travelling', distance: 5000, eta: 4 }, auto: '' });
  run.advance(jumping);
  const over = T + 10_000;
  for (let t = 0; t <= 120_000; t += 5000) {
    const i = input({ now: over + t, auto: '', fetching: t < 60_000 });
    run.advance(i);
    const box = boxState(run.view(i), null, 'Insert');
    assert.equal(box.key, '', `after ${t} ms`);
    assert.equal(box.detail, 'Checking your position', `after ${t} ms: ${box.title} ${run.index}`);
  }
  assert.equal(run.doubtSince, over, 'the route wants a reading newer than the end of the jump');
  const read = input({ now: over + 121_000, auto: '', me: me(0, 0, { point: { x: 1000, y: 0, z: 0 }, bodyId: null, fixAt: over + 121_000 }) });
  run.advance(read);
  assert.equal(run.index, 1);
});

test('the key is named only when nothing asks by itself, a minute after, and goes with a reading', () => {
  const steps: Route['steps'] = [{ kind: 'arrive', say: 'Fly in', to: station }];
  const run = new RouteRun(route(steps), T);
  const far = (fixAt: number) => me(0, 0, { point: { x: 90_000, y: 0, z: 0 }, fixAt, estimate: true });
  assert.equal(run.view(input({ now: T + CONFIRM_MS, me: far(T - 1) })).confirm, false, 'automatic position is on');
  assert.equal(run.view(input({ now: T + CONFIRM_MS - 1, byHand: true, me: far(T - 1) })).confirm, false, 'not yet');
  assert.equal(run.view(input({ now: T + CONFIRM_MS, byHand: true, me: far(T - 1) })).confirm, true);
  assert.equal(run.view(input({ now: T + CONFIRM_MS, byHand: true, me: far(T + 1) })).confirm, false, 'a reading has come');
});

test('strafing for 3 minutes on an old reading never arrives: the way stays, and a reading is asked for', () => {
  const pin = at(1, 0);
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: pin }]), T);
  const there = (now: number, fixAt: number) => input({ now, speed: 8, above: 50, me: me(1, 0, { fixAt, estimate: true, error: now - fixAt > 1000 ? 600 : 30 }) });
  for (let t = ARRIVE_FIX_MS + 1000; t <= 180_000; t += 1000) {
    run.advance(there(T + t, T));
    assert.equal(run.status, 'running', `after ${t} ms`);
  }
  assert.ok(run.doubtSince > T, 'the route wants a reading newer than the old one');
  assert.equal(run.view(there(T + 180_000, T)).distance! < 200, true);
  run.advance(there(T + 181_000, T + 180_500));
  assert.equal(run.status, 'arrived');
});

test('standing there with an old reading and no answer: arrived after 20 s, not sooner, and not while moving', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 0) }]), T);
  const i = (t: number, speed: number) => input({ now: T + 100_000 + t, speed, above: 50, me: me(1, 0, { fixAt: T, estimate: true, error: 600 }) });
  run.advance(i(0, 0));
  run.advance(i(19_000, 0));
  assert.equal(run.status, 'running');
  run.advance(i(19_500, 6));
  run.advance(i(30_000, 0));
  assert.equal(run.status, 'running', 'the 20 s began again');
  run.advance(i(30_000 + ARRIVE_WAIT_MS, 0));
  assert.equal(run.status, 'arrived');
});

// ---- the last target, in a ship: 300 m is there

/** `metres` north of at(1, 0). */
const north = (metres: number) => 1 + (metres / moon.radius) * (180 / Math.PI);
const toPin = (to: RouteSpot = at(1, 0), kind: Route['steps'][number]['kind'] = 'ground') => new RouteRun(route([{ kind, say: 'Head there', to }]), T);
const arrived = (run: RouteRun, o: Partial<RouteInput>) => (run.advance(input(o)), run.status === 'arrived');

test('in a ship an old reading counts while the ± is at most 300 m', () => {
  const old = (error: number) => ({ now: T + 200_000, speed: 150, above: 80, me: me(north(250), 0, { height: 80, fixAt: T, estimate: true, error }) });
  assert.ok(arrived(toPin(), old(300)));
  const run = toPin();
  assert.ok(!arrived(run, old(301)));
  assert.equal(run.doubtSince, T + 200_000, 'a reading is wanted');
});

test('the straight distance: high above is not there, and without a height the ship is low over the ground', () => {
  const high = { ...at(1, 0), alt: 0 };
  assert.ok(!arrived(toPin(high), { me: me(1, 0, { height: 5000 }) }));
  assert.ok(!arrived(toPin(high), { me: me(north(250), 0, { height: 250 }) }), '354 m straight');
  assert.ok(arrived(toPin(high), { me: me(north(200), 0, { height: 200 }) }));
  for (const above of [null, 5000]) assert.ok(!arrived(toPin(), { above, me: me(1, 0) }), `radar ${above}`);
  assert.ok(arrived(toPin(), { above: 299, me: me(1, 0) }));
  assert.ok(arrived(toPin(), { landed: true, me: me(1, 0) }));
});

test('flying past: the nearest point between two looks counts, a jumped position does not', () => {
  const pin = { ...at(1, 0), alt: 0 };
  const look = (now: number, x: number, speed: number) => ({ now: T + now, speed, me: me(1, x, { height: 250 }) });
  const east = (metres: number) => (metres / (moon.radius * Math.cos(Math.PI / 180))) * (180 / Math.PI);
  const run = toPin(pin);
  assert.ok(!arrived(run, look(0, east(-400), 800)));
  assert.ok(arrived(run, look(1000, east(400), 800)), '250 m over it on the way');
  const set = toPin(pin);
  assert.ok(!arrived(set, look(0, east(-4000), 200)));
  assert.ok(!arrived(set, look(1000, east(4000), 200)));
});

test('a point in space in a ship: 300 m by the carried position; on the way there a step keeps its own rule', () => {
  const at250 = me(0, 0, { bodyId: null, point: { x: 1250, y: 0, z: 0 }, estimate: true, error: 100 });
  assert.ok(arrived(toPin(station, 'arrive'), { speed: 200, me: at250 }));
  assert.ok(!arrived(toPin(station, 'arrive'), { foot: true, me: at250 }));
  const two = new RouteRun(route([{ kind: 'ground', say: 'x', to: { ...at(1, 0), alt: 0 } }, { kind: 'ground', say: 'y', to: at(2, 0) }]), T);
  two.advance(input({ me: me(north(250), 0, { height: 0 }) }));
  assert.equal(two.index, 0);
});

test('landed and the try unanswered: no order from the estimate, and the key asks without moving on', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 0) }, { kind: 'ground', say: 'Head to Pin 2', to: at(2, 0) }]), T);
  const i = input({ me: me(0, 0, { estimate: true }), landed: true, silent: true });
  const v = run.view(i);
  assert.equal(v.unanswered, true);
  const box = boxState(v, 90, 'Insert');
  assert.deepEqual([box.title, box.detail, box.bearing], ['Fly to Pin 1', 'Checking your position', null]);
  assert.equal(run.view({ ...i, byHand: true }).unanswered, undefined);
  assert.equal(run.view({ ...i, landed: false }).unanswered, undefined);
  let asked = 0;
  const key = new RouteKey(() => (asked++, true), () => {});
  key.press(run, v, T, true);
  key.tick(run, null, T + 10_000);
  assert.deepEqual([asked, run.index], [1, 0]);
});

test('on foot the box is smaller and names the key for a position, none when none is set', () => {
  const run = new RouteRun(route([{ kind: 'ground', say: 'Head to Pin 1', to: at(1, 0) }]), T);
  const v = run.view(input({ me: me(0, 0), foot: true }));
  const box = boxState(v, null, 'Insert', 'Insert');
  assert.deepEqual([box.compact, box.detail, box.then], [true, 'On foot · INSERT updates your position', '']);
  assert.match(box.title, /^Go N, /);
  assert.equal(boxState(v, null, 'Insert').detail, 'On foot · position updates less often');
  assert.equal(boxState(v, null, 'F13', 'F14').detail, 'On foot · F14 updates your position');
  assert.equal(boxState(run.view(input({ me: me(0, 0) })), 90, 'Insert', 'Insert').compact, undefined);
});
