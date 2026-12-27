import { Calm, compassMay, compassState, peopleOf, SteadyHeading, type OtherPosition, type RosterSource } from '../../electron/modules/location/compass-state';
import { pointOf, bodyById } from '../../shared/location/geo';
import type { LivePosition } from '../../shared/location/carry';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutName, distanceText, headingText, joinMarkers, markerFar, place, shortName, ticks, type CompassMarker } from '../../shared/location/compass';

test('the strip is centred on the heading and runs over north', () => {
  const t = ticks(350);
  assert.equal(t.find((x) => x.deg === 350)!.x, 0.5);
  const north = t.find((x) => x.label === 'N')!;
  assert.ok(Math.abs(north.x - (0.5 + 10 / 120)) < 1e-9);
  assert.ok(t.every((x) => x.x >= 0 && x.x <= 1));
  assert.equal(t.length, 25);
});

test('markers stand at their bearing, or wait at the nearer edge', () => {
  const m = (bearing: number) => ({ key: 'k', label: 'Test_Ava', bearing, distance: 1234, kind: 'party' as const });
  const [ahead, left, right] = place(10, [m(10), m(300), m(120)]);
  assert.deepEqual([ahead.x, ahead.off, ahead.text], [0.5, 0, '1.2 km']);
  assert.deepEqual([left.x, left.off], [0, -1]);
  assert.deepEqual([right.x, right.off], [1, 1]);
});

const mark = (key: string, bearing: number, distance: number, kind: CompassMarker['kind'] = 'party'): CompassMarker => ({ key, label: kind === 'place' ? 'Shubin Mining Facility SCD-1' : `Test_${key}`, bearing, distance, kind });

/** How wide the words are, as the strip reckons them, in shares of the strip. */
const wordBox = (m: ReturnType<typeof place>[number]) => {
  const w = ((m.name.length + m.text.length + 1) * 6.4 + 14) / 520;
  const l = Math.max(0, Math.min(1 - w, m.x - w / 2));
  return [l, l + w];
};
function assertClear(placed: ReturnType<typeof place>) {
  for (const a of placed) for (const b of placed) {
    if (a === b) continue;
    if (a.off === b.off) assert.ok(Math.abs(a.x - b.x) * 520 >= 12, `diamonds of ${a.key} and ${b.key}`);
    if (a.row < 0 || a.row !== b.row) continue;
    const [al, ar] = wordBox(a), [bl, br] = wordBox(b);
    assert.ok(ar <= bl || br <= al, `words of ${a.key} and ${b.key}`);
  }
}

test('words never lie over each other; people come first', () => {
  const placed = place(90, [mark('p', 60, 10, 'place'), mark('Ava', 90, 500), mark('Bo', 93, 900, 'org')]);
  assert.deepEqual(placed.map((p) => p.key), ['Ava', 'Bo', 'p']);
  assertClear(placed);
});

test('marks on the same spot are one with a count; a place under a person is left out', () => {
  const joined = joinMarkers(90, [mark('p', 90.5, 10, 'place'), mark('Cy', 91, 900), mark('Ava', 90, 500), mark('Bo', 89, 100, 'org')]);
  assert.deepEqual(joined.map((m) => [m.key, m.more]), [['Ava', 2]]);
  // all those behind you wait at one edge as one
  const edge = place(0, [mark('Ava', 200, 500), mark('Bo', 250, 900), mark('Cy', 100, 50)]);
  assert.deepEqual(edge.map((m) => [m.key, m.off, m.name]), [['Cy', 1, 'Test_Cy'], ['Ava', -1, 'Test_Ava +1']]);
});

test('names: whole where there is room, else cut; a person’s in the middle', () => {
  assert.equal(place(90, [mark('p', 90, 1, 'place')])[0].name, 'Shubin Mining Facility SCD-1');
  assert.equal(shortName('Shubin Mining Facility SCD-1'), 'Shubin Mining');
  assert.equal(cutName('Test_Extraordinarily_Long_Name', 12), 'Test_E\u2026_Name');
  assert.equal(cutName('Test_Ava', 12), 'Test_Ava');
});

test('six people spread or crowded stay readable', () => {
  for (const bearings of [[40, 60, 80, 100, 120, 140], [86, 88, 90, 92, 94, 96], [84, 87, 90, 93, 96, 99]]) {
    const placed = place(90, bearings.map((b, i) => ({ ...mark(`${i}`, b, 12_000 + i), label: `Test_LongerName_${i}`, approx: true })));
    assertClear(placed);
    assert.equal(placed.reduce((n, m) => n + 1 + (m.more ?? 0), 0), 6);
  }
});

test('an estimate or old position is written with ~', () => {
  assert.equal(markerFar(mark('a', 0, 12_000)), '12.0 km');
  assert.equal(markerFar({ ...mark('a', 0, 12_000), approx: true }), '~12.0 km');
  assert.equal(markerFar({ ...mark('a', 0, 12_000), stale: true }), '~12.0 km');
});

test('words', () => {
  assert.equal(headingText(359.7), '000°');
  assert.equal(headingText(7), '007°');
  assert.deepEqual([distanceText(34), distanceText(999), distanceText(250_400)], ['30 m', '1.0 km', '250 km']);
});

const NOW = Date.UTC(2026, 11, 27, 17);
const iso = (ms: number) => new Date(ms).toISOString();
type Extra = { age?: number; body?: string; lat?: number; lon?: number; ship?: string; system?: string; space?: { x: number; y: number; z: number }; estimate?: boolean; status?: string; none?: boolean };
const member = (userId: string, x: Extra = {}) => ({
  userId, name: userId, status: (x.status ?? 'foot') as never, health: null, o2: null, shipKey: x.ship ?? null,
  position: x.none ? undefined : { at: iso(NOW - (x.age ?? 1000)), system: x.system ?? 'stanton', ...(x.space ? { space: x.space } : { body: x.body ?? 'daymar', lat: x.lat ?? 1, lon: x.lon ?? 2, alt: 0 }), estimate: x.estimate },
});
const source = (kind: 'party' | 'org', members: ReturnType<typeof member>[], more: Partial<RosterSource> = {}): RosterSource => ({
  kind, selfId: 'me', receivedAt: NOW, roster: { scope: kind, id: kind, generatedAt: iso(NOW), ships: [], members }, ...more,
});

test('people: others with a young enough position, by the server’s clock', () => {
  const s = source('party', [member('Test_Ava'), member('Test_Bo', { age: 40_000 }), member('me'), member('Test_Old', { age: 200_000 }), member('Test_Off', { status: 'offline' }), member('Test_No', { none: true })]);
  const found = peopleOf([s], NOW);
  assert.deepEqual(found.map((o) => [o.key, o.stale]), [['Test_Ava', false], ['Test_Bo', true]]);
  assert.deepEqual(peopleOf([s], NOW + 90_000).map((o) => o.key), ['Test_Ava']);
});

test('people: once each, the party first; nobody who sits in your ship', () => {
  const party = source('party', [member('me', { ship: '77' }), member('Test_Ava'), member('Test_Crew', { ship: '77' }), member('Test_Bo', { ship: '88' })]);
  const org = source('org', [member('a1', {}), member('Test_Cy'), member('Test_Crew2', { ship: '77' })], { selfId: 'x', vids: { a1: 'v-ava' } });
  party.vids = { Test_Ava: 'v-ava' };
  const found = peopleOf([org, party], NOW);
  assert.deepEqual(found.map((o) => [o.name, o.kind]), [['Test_Ava', 'party'], ['Test_Bo', 'party'], ['Test_Cy', 'org']]);
});

const daymar = bodyById('daymar')!;
const me = (more: Partial<LivePosition> = {}): LivePosition => ({ system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 0, lon: 0, height: 100, estimate: false, error: 30, fixAt: NOW, near: null, ...more });
const other = (name: string, x: Partial<OtherPosition> = {}): OtherPosition => ({ key: name, name, kind: 'party', system: 'stanton', bodyId: 'daymar', lat: 0, lon: 1, height: 100, estimate: false, stale: false, ...x });
const many = (n: number) => Array.from({ length: n }, (_, i) => other(`Test_${i}`, { lat: i * 0.5, lon: 1 }));

test('near a planet: a strip, with 0, 1, 6 and 12 people', () => {
  for (const [n, shown, more] of [[0, 0, 0], [1, 1, 0], [6, 6, 0], [12, 6, 6]]) {
    const s = compassState(90, me(), null, many(n), NOW)!;
    assert.deepEqual([s.heading, s.markers.length, s.more], [90, shown, more], `${n} people`);
  }
});

test('without a heading: a list, or nothing at all when there is nobody', () => {
  for (const [n, shown, more] of [[1, 1, 0], [6, 4, 2], [12, 4, 8]]) {
    const s = compassState(null, me(), null, many(n), NOW)!;
    assert.deepEqual([s.heading, s.markers.length, s.more], [null, shown, more]);
  }
  assert.equal(compassState(null, me(), null, [], NOW), null);
  assert.equal(compassState(null, null, null, many(3), NOW), null);
});

test('same planet first, then the same system, another system not at all; the party before orgs', () => {
  const list = compassState(null, me(), null, [
    other('Test_Far', { bodyId: 'hurston' }),
    other('Test_Pyro', { system: 'pyro', bodyId: 'bloom' }),
    other('Test_Org', { kind: 'org', lon: 0.1 }),
    other('Test_Near'),
    other('Test_Space', { bodyId: null, space: { x: 0, y: 0, z: 5e10 } }),
  ], NOW)!;
  assert.deepEqual(list.markers.map((m) => m.key), ['Test_Near', 'Test_Far', 'Test_Space', 'Test_Org']);
  assert.ok(list.markers[1].distance > 1e9);
});

test('on a planet, somebody elsewhere in the system is in the direction of the point below them', () => {
  // straight over the north pole: north, from anywhere on the equator
  const above = pointOf(daymar, { lat: 90, lon: 0, height: 5e8 }, NOW);
  const s = compassState(0, me(), null, [other('Test_Up', { bodyId: null, space: above })], NOW)!;
  assert.ok(Math.abs(s.markers[0].bearing) < 0.01 || Math.abs(s.markers[0].bearing - 360) < 0.01);
});

test('out in space there is no strip, whatever heading the game sends; distances are straight lines', () => {
  const s = compassState(90, me({ bodyId: null, estimate: true }), { x: 0, y: 0, z: 0 }, [other('Test_Ava', { bodyId: null, space: { x: 3000, y: 4000, z: 0 } })], NOW)!;
  assert.equal(s.heading, null);
  assert.equal(markerFar(s.markers[0]), '~5.0 km');
});

test('before your own position is known the strip stands without marks', () => {
  assert.deepEqual(compassState(12.34, null, null, many(2), NOW), { heading: 12.3, markers: [], more: 0 });
});

test('the nearest place takes a mark only when one is free', () => {
  const near = me({ near: { id: 'x', name: 'Test Outpost', distance: 5000, bearing: 10 } });
  assert.deepEqual(compassState(0, near, null, many(1), NOW)!.markers.map((m) => m.kind), ['party', 'place']);
  assert.equal(compassState(0, near, null, many(6), NOW)!.markers.length, 6);
});

test('strip and list change over only after three seconds of the other, both ways', () => {
  const h = new SteadyHeading();
  assert.equal(h.next(null, NOW), null, 'the first at once');
  assert.equal(h.next(200, NOW + 100), null);
  assert.equal(h.next(200, NOW + 3000), null);
  assert.equal(h.next(201, NOW + 3100), 201);
  // a short gap keeps the strip, and starts the wait again
  assert.equal(h.next(null, NOW + 4000), 201);
  assert.equal(h.next(202, NOW + 5000), 202);
  assert.equal(h.next(null, NOW + 6000), 202);
  assert.equal(h.next(null, NOW + 8900), 202);
  assert.equal(h.next(null, NOW + 9000), null);
  h.reset();
  assert.equal(h.next(10, NOW + 9100), 10);
});

test('distances change at most once a second and marks glide, also over north', () => {
  const calm = new Calm();
  const at = (bearing: number, distance: number) => ({ heading: 0, markers: [mark('a', bearing, distance)], more: 0 });
  assert.equal(calm.next(at(359, 1000), NOW).markers[0].distance, 1000);
  const soon = calm.next(at(9, 800), NOW + 100).markers[0];
  assert.equal(soon.distance, 1000);
  assert.ok(soon.bearing > 0 && soon.bearing < 9, `${soon.bearing}`);
  assert.equal(calm.next(at(9, 700), NOW + 1100).markers[0].distance, 700);
});

test('nothing in a menu, dead, in a jump or without telemetry', () => {
  const ok = { streaming: true, stage: 'In game', menu: false, dead: false, jumping: false };
  assert.equal(compassMay(ok), true);
  assert.equal(compassMay({ ...ok, stage: null }), true);
  for (const bad of [{ streaming: false }, { stage: 'Main menu' }, { menu: true }, { dead: true }, { jumping: true }]) assert.equal(compassMay({ ...ok, ...bad }), false, JSON.stringify(bad));
});
