import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLASH_LIMIT, personHits, shipHits, stepEffects, farAt, wayAt, type Subject } from '../../shared/overlay/overlay-effects';
import type { Trip } from '../../shared/telemetry/trip';

const ship = (over: Partial<{ hull: number | null; shields: number | null; faces: number[]; harmless: boolean }> = {}) => ({ hull: 100, shields: 80, faces: [80, 80, 80, 80], ...over });
const person = (health: number | null, status = 'foot') => ({ status: status as 'foot', health });
const trip = (stage: Trip['stage'], over: Partial<Trip> = {}): Trip => ({ stage, origin: null, target: { id: 'x', name: 'Port Tressler' }, charge: 1, progress: 0.2, eta: 40, distance: 1e9, speed: 5e7, joined: false, since: 0, ...over });

test('effects: the first values never count', () => {
  assert.deepEqual(shipHits(undefined, ship({ hull: 10, faces: [0, 0, 0, 0], shields: 0 })), []);
  assert.deepEqual(personHits(undefined, person(3)), []);
  assert.deepEqual(personHits(undefined, person(null, 'downed')), []);
});

test('effects: hull damage, by strength; a repair and an unknown value are nothing', () => {
  assert.deepEqual(shipHits(ship({ hull: 90 }), ship({ hull: 87 })), [{ kind: 'hull', strength: 1 }]);
  assert.deepEqual(shipHits(ship({ hull: 90 }), ship({ hull: 70 })), [{ kind: 'hull', strength: 2 }]);
  assert.deepEqual(shipHits(ship({ hull: 40 }), ship({ hull: 100 })), []);
  assert.deepEqual(shipHits(ship({ hull: null }), ship({ hull: 50 })), []);
  assert.deepEqual(shipHits(ship({ hull: 50 }), ship({ hull: null })), []);
});

test('effects: a shield side hit, and a side that goes down', () => {
  assert.deepEqual(shipHits(ship(), ship({ faces: [60, 80, 80, 80] })), [{ kind: 'side', faces: [0], down: false }]);
  assert.deepEqual(shipHits(ship(), ship({ faces: [80, 0, 80, 80] })), [{ kind: 'side', faces: [1], down: true }]);
  assert.deepEqual(shipHits(ship({ faces: [0, 80, 0, 0] }), ship({ faces: [0, 90, 10, 10] })), [], 'recharging');
});

test('effects: NAV mode and the quantum drive taking the shields down is no hit', () => {
  // known (your own ship): whatever falls while harmless
  assert.deepEqual(shipHits(ship(), ship({ faces: [0, 0, 0, 0], shields: 0, harmless: true })), []);
  assert.deepEqual(shipHits(ship({ harmless: true }), ship({ faces: [50, 80, 80, 80], harmless: false })), []);
  assert.deepEqual(shipHits(ship({ faces: [30], shields: 30, harmless: false }), ship({ faces: [20], shields: 20, harmless: false })), [{ kind: 'side', faces: [0], down: false }]);
  // not known (another player): every side still up falling together, a step at a time, is the drive powering them off
  assert.deepEqual(shipHits(ship({ faces: [100, 64, 0, 80] }), ship({ faces: [88, 52, 0, 68] })), []);
  assert.deepEqual(shipHits(ship({ faces: [12, 4, 0, 8] }), ship({ faces: [0, 0, 0, 0], shields: 0 })), []);
  assert.deepEqual(shipHits(ship({ faces: [8, 0, 0, 0] }), ship({ faces: [0, 0, 0, 0], shields: 0 })), []);
  assert.deepEqual(shipHits(ship({ faces: [60], shields: 60 }), ship({ faces: [48], shields: 48 })), [], 'a bubble that drains');
  // one heavy blow is more than the drain can do in a step
  assert.deepEqual(shipHits(ship({ faces: [70], shields: 70 }), ship({ faces: [20], shields: 20 })), [{ kind: 'side', faces: [0], down: false }]);
  // a ship without a shield array still has one bubble
  assert.deepEqual(shipHits(ship({ faces: [], shields: 70 }), ship({ faces: [], shields: 10 })), [{ kind: 'side', faces: [0], down: false }]);
});

test('effects: health going down on foot; healing is nothing', () => {
  assert.deepEqual(personHits(person(80), person(70)), [{ kind: 'health', strength: 1 }]);
  assert.deepEqual(personHits(person(80), person(40)), [{ kind: 'health', strength: 2 }]);
  assert.deepEqual(personHits(person(80), person(79)), [], 'a flicker of one point');
  assert.deepEqual(personHits(person(40), person(90)), []);
  assert.deepEqual(personHits(person(null), person(50)), []);
  assert.deepEqual(personHits(person(30), person(null, 'downed')), [{ kind: 'down' }]);
  assert.deepEqual(personHits(person(null, 'downed'), person(null, 'dead')), []);
  assert.deepEqual(personHits(person(null, 'downed'), person(25)), [], 'revived');
  assert.deepEqual(personHits(person(80, 'offline'), person(20)), []);
});

const shipSubject = (over = {}, extra = {}): Subject => ({ kind: 'ship', key: 's', ship: ship(over), ...extra });

test('effects: a new ship, a gap (the subject was gone) and another ship never trigger', () => {
  let s = stepEffects(null, 0, [shipSubject({ hull: 100 })]);
  s = stepEffects(s, 1000, []);
  s = stepEffects(s, 2000, [shipSubject({ hull: 20 })]);
  assert.equal(s.fx.s.hull, undefined);
  s = stepEffects(s, 3000, [{ kind: 'ship', key: 'other', ship: ship({ hull: 5 }) }]);
  assert.equal(s.fx.other.hull, undefined);
});

test('effects: repeated hits restart at most twice a second and never pile up', () => {
  let s = stepEffects(null, 0, [shipSubject({ hull: 100 })]);
  let hull = 100;
  for (let t = 100; t <= 1000; t += 100) s = stepEffects(s, t, [shipSubject({ hull: (hull -= 2) })]);
  assert.equal(s.fx.s.hull!.n, 2);
});

test('effects: never more than three flashes a second in total', () => {
  const many = (hull: number): Subject[] => Array.from({ length: 5 }, (_, i) => ({ kind: 'ship', key: `s${i}`, ship: ship({ hull }) }));
  let s = stepEffects(null, 0, many(100));
  const flashes: number[] = [];
  let hull = 100;
  for (let t = 100; t <= 5000; t += 130) {
    s = stepEffects(s, t, many((hull -= 1)));
    flashes.push(...s.flashes);
    for (const f of s.flashes) assert.ok(s.flashes.filter((g) => g >= f && g < f + 1000).length <= FLASH_LIMIT);
  }
  const all = [...new Set(flashes)].sort((a, b) => a - b);
  for (const f of all) assert.ok(all.filter((g) => g >= f && g < f + 1000).length <= FLASH_LIMIT, `at ${f}: ${all}`);
  // the shake and the colour still happen, only the blinking is left out
  assert.ok(Object.values(s.fx).every((f) => f.hull && f.hull.n > 3));
});

test('effects: NAV is announced when you switch to it, not when first seen', () => {
  let s = stepEffects(null, 0, [shipSubject({}, { mode: 'navigation' })]);
  assert.equal(s.fx.s.nav, 0);
  s = stepEffects(s, 100, [shipSubject({}, { mode: 'scm' })]);
  s = stepEffects(s, 200, [shipSubject({}, { mode: 'navigation' })]);
  assert.equal(s.fx.s.nav, 1);
});

const jumping = (t: Trip | null): Subject[] => [shipSubject({}, { trip: t })];

test('effects: jump stages; arrived stays for a moment, then the ship is back', () => {
  let s = stepEffects(null, 0, jumping(trip('charging', { eta: null })));
  assert.equal(s.fx.s.jump!.trip.stage, 'charging');
  s = stepEffects(s, 1000, jumping(trip('ready', { eta: null })));
  assert.equal(s.fx.s.ready, 1);
  s = stepEffects(s, 2000, jumping(trip('travelling')));
  s = stepEffects(s, 3000, jumping(trip('travelling')));
  assert.equal(s.fx.s.jump!.at, 2000, 'the same estimate keeps counting from when it was read');
  s = stepEffects(s, 4000, jumping(trip('travelling', { eta: 30 })));
  assert.equal(s.fx.s.jump!.at, 4000);
  s = stepEffects(s, 5000, jumping(trip('arrived', { eta: null })));
  assert.equal(s.fx.s.jump!.trip.stage, 'arrived');
  assert.equal(s.nextAt, 11_000);
  s = stepEffects(s, 11_000, jumping(trip('arrived', { eta: null })));
  assert.equal(s.fx.s.jump, undefined);
  s = stepEffects(s, 12_000, jumping(trip('arrived', { eta: null })));
  assert.equal(s.fx.s.jump, undefined, 'and does not come back');
});

test('effects: an end nobody watched begin, a cancelled line-up and a trip no longer shared show nothing', () => {
  let s = stepEffects(null, 0, jumping(trip('arrived')));
  assert.equal(s.fx.s.jump, undefined);
  s = stepEffects(null, 0, jumping(trip('aligning')));
  s = stepEffects(s, 100, jumping(trip('interrupted')));
  assert.equal(s.fx.s.jump, undefined);
  s = stepEffects(null, 0, jumping(trip('travelling')));
  s = stepEffects(s, 100, jumping(null));
  assert.equal(s.fx.s.jump, undefined);
  s = stepEffects(null, 0, jumping(trip('travelling')));
  s = stepEffects(s, 100, jumping(trip('interrupted')));
  assert.equal(s.fx.s.jump!.trip.stage, 'interrupted');
});

test('effects: your own values may trail the end of NAV: still no hit for a moment, then hits count again', () => {
  const at = (faces: number[], harmless: boolean): Subject[] => [shipSubject({ faces, harmless })];
  let s = stepEffects(null, 0, at([80, 80, 80, 80], true));
  s = stepEffects(s, 1000, at([60, 80, 80, 80], false));
  assert.equal(s.fx.s.side, undefined);
  s = stepEffects(s, 5000, at([60, 80, 80, 80], false));
  s = stepEffects(s, 6000, at([40, 80, 80, 80], false));
  assert.equal(s.fx.s.side!.n, 1);
});

test('effects: NAV and a jump say the shields are off, not shot down', () => {
  let s = stepEffects(null, 0, [shipSubject({ shields: 0, faces: [0, 0, 0, 0], harmless: true }, { mode: 'navigation' })]);
  assert.equal(s.fx.s.quiet, true);
  s = stepEffects(s, 5000, [shipSubject({ shields: 0, faces: [0, 0, 0, 0], harmless: false })]);
  assert.equal(s.fx.s.quiet, false);
  s = stepEffects(null, 0, jumping(trip('travelling')));
  assert.equal(s.fx.s.quiet, true, "another player's jump");
});

test('effects: the line of a jump moves with the countdown between reports, and never goes back', () => {
  let s = stepEffects(null, 0, jumping(trip('travelling', { progress: 0.2, eta: 40 })));
  assert.equal(wayAt(s.fx.s.jump!, 0), 0.2);
  assert.equal(wayAt(s.fx.s.jump!, 20_000)!.toFixed(3), '0.600');
  assert.equal(wayAt(s.fx.s.jump!, 90_000), 1);
  s = stepEffects(s, 20_000, jumping(trip('travelling', { progress: 0.5, eta: 22 })));
  assert.equal(wayAt(s.fx.s.jump!, 20_000)!.toFixed(3), '0.600', 'a report a little behind does not pull it back');
  s = stepEffects(s, 21_000, jumping(trip('travelling', { progress: 0.1, eta: 90, target: { id: 'y', name: 'Else' } })));
  assert.equal(wayAt(s.fx.s.jump!, 21_000), 0.1, 'another jump starts afresh');
  assert.equal(wayAt({ trip: trip('travelling', { progress: null }), at: 0, floor: 0, cap: Infinity }, 5000), null);
});

test('effects: the distance falls evenly with the countdown, and never goes back up', () => {
  let s = stepEffects(null, 0, jumping(trip('travelling', { distance: 40e6, eta: 40 })));
  assert.equal(farAt(s.fx.s.jump!, 10_000), 30e6);
  assert.equal(farAt(s.fx.s.jump!, 40_000), 0, 'nothing left only when the countdown is at nothing');
  s = stepEffects(s, 10_000, jumping(trip('travelling', { distance: 33e6, eta: 31 })));
  assert.equal(farAt(s.fx.s.jump!, 10_000), 30e6, 'a report a little behind does not push it back');
  assert.equal(farAt({ trip: trip('travelling', { distance: null }), at: 0, floor: 0, cap: Infinity }, 5000), null);
});
