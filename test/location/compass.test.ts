import { handedMarkers, ownMarkers, sharedMarkers } from '../../shared/location/own-markers';
import { ownMarks } from '../../electron/modules/location/compass-state';
import { StripGate, compassFrame, DIM_MS, LOST_MS, Calm, NearPlaces, compassMay, compassState, Heading, peopleOf, WALK_OLD_MS, type Direction, type Reading, type OtherPosition, type RosterSource } from '../../electron/modules/location/compass-state';
import { pointOf, bodyById, step } from '../../shared/location/geo';
import type { LivePosition } from '../../shared/location/carry';
import { compassArea, compassBounds } from '../../electron/modules/location/compass-place';
import { positionLine } from '../../shared/location/route-words';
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

const nose = (heading: number): Direction => ({ strip: 'nose', heading });
const none: Direction = { strip: 'none', heading: 0 };

test('near a planet: a strip, with 0, 1, 6 and 12 people', () => {
  for (const [n, shown, more] of [[0, 0, 0], [1, 1, 0], [6, 6, 0], [12, 6, 6]]) {
    const s = compassState(nose(90), me(), null, many(n), NOW);
    assert.deepEqual([s.strip, s.heading, s.markers.length, s.more], ['nose', 90, shown, more], `${n} people`);
  }
});

test('with no direction the strip rests and a list says where, by compass direction on a planet', () => {
  for (const [n, shown, more] of [[0, 0, 0], [1, 1, 0], [6, 4, 2], [12, 4, 8]]) {
    const s = compassState(none, me(), null, many(n), NOW);
    assert.deepEqual([s.strip, s.heading, s.markers.length, s.more], ['none', 0, shown, more]);
  }
  assert.equal(compassState(none, me(), null, many(1), NOW).markers[0].dir, 'E');
  const near = me({ near: { id: 'x', name: 'Test Site', distance: 290, bearing: 225 } });
  assert.deepEqual(compassState(none, near, null, [], NOW).markers.map((m) => [m.label, m.dir]), [['Test Site', 'SW']]);
  assert.deepEqual(compassState(none, null, null, many(3), NOW).markers, []);
});

test('same planet first, then the same system, another system not at all; the party before orgs', () => {
  const list = compassState(none, me(), null, [
    other('Test_Far', { bodyId: 'hurston' }),
    other('Test_Pyro', { system: 'pyro', bodyId: 'bloom' }),
    other('Test_Org', { kind: 'org', lon: 0.1 }),
    other('Test_Near'),
    other('Test_Space', { bodyId: null, space: { x: 0, y: 0, z: 5e10 } }),
  ], NOW);
  assert.deepEqual(list.markers.map((m) => m.key), ['Test_Near', 'Test_Far', 'Test_Space', 'Test_Org']);
  assert.ok(list.markers[1].distance > 1e9);
});

test('on a planet, somebody elsewhere in the system is in the direction of the point below them', () => {
  // straight over the north pole: north, from anywhere on the equator
  const above = pointOf(daymar, { lat: 90, lon: 0, height: 5e8 }, NOW);
  const s = compassState(nose(0), me(), null, [other('Test_Up', { bodyId: null, space: above })], NOW);
  assert.ok(Math.abs(s.markers[0].bearing) < 0.01 || Math.abs(s.markers[0].bearing - 360) < 0.01);
});

test('out in space the strip rests, whatever is remembered; distances are straight lines, no directions', () => {
  const s = compassState(nose(90), me({ bodyId: null, estimate: true }), { x: 0, y: 0, z: 0 }, [other('Test_Ava', { bodyId: null, space: { x: 3000, y: 4000, z: 0 } })], NOW);
  assert.deepEqual([s.strip, s.markers[0].dir, markerFar(s.markers[0])], ['none', undefined, '~5.0 km']);
});

test('before your own position is known the strip stands without marks', () => {
  assert.deepEqual(compassState(nose(12.34), null, null, many(2), NOW), { strip: 'nose', heading: 12.3, markers: [], more: 0 });
});

test('the nearest place takes a mark only when one is free', () => {
  const near = me({ near: { id: 'x', name: 'Test Outpost', distance: 5000, bearing: 10 } });
  assert.deepEqual(compassState(nose(0), near, null, many(1), NOW).markers.map((m) => m.kind), ['party', 'place']);
  assert.equal(compassState(nose(0), near, null, many(6), NOW).markers.length, 6);
});

const moonR = bodyById('daymar')!.radius;
/** A reading `east` metres east and `north` metres north of the start. */
const reading = (ms: number, east: number, north = 0): Reading => {
  const up = step({ lat: 0, lon: 0 }, 0, north, moonR);
  const p = step(up, 90, east, moonR);
  return { at: NOW + ms, bodyId: 'daymar', ...p };
};
const ship = (h: Heading, ms: number, heading: number | null) => h.next({ aboard: true, nose: heading, reading: null, now: NOW + ms });
const walk = (h: Heading, ms: number, r: Reading | null = null) => h.next({ aboard: false, nose: null, reading: r, now: NOW + ms });
const round = (d: Direction) => [d.strip, Math.round(d.heading)];

test('got out of the ship: its last heading, until walking says otherwise', () => {
  const h = new Heading();
  assert.deepEqual(round(ship(h, 0, 200)), ['nose', 200]);
  assert.deepEqual(round(walk(h, 1000)), ['walked', 200]);
  assert.deepEqual(round(walk(h, 2000, reading(2000, 0))), ['walked', 200], 'one reading says nothing');
  assert.deepEqual(round(walk(h, 30_000, reading(30_000, 30, -30))), ['walked', 135]);
});

test('walking: two readings 15 m apart; standing still ages after 45 s; never without readings', () => {
  const h = new Heading();
  assert.deepEqual(round(walk(h, 0, reading(0, 0))), ['none', 0]);
  assert.deepEqual(round(walk(h, 30_000, reading(30_000, 10))), ['none', 0], 'too near');
  assert.deepEqual(round(walk(h, 60_000, reading(60_000, 20))), ['walked', 90]);
  assert.deepEqual(round(walk(h, 90_000, reading(90_000, 21))), ['walked', 90]);
  assert.deepEqual(round(walk(h, 60_000 + WALK_OLD_MS)), ['none', 0]);
  // readings far apart in time say nothing about one walk
  assert.deepEqual(round(walk(h, 500_000, reading(500_000, 500))), ['none', 0]);
  assert.deepEqual(round(walk(h, 530_000, reading(530_000, 500, 40))), ['walked', 0]);
});

test('readings taken while flying are no walk; a heading has to be gone, or back, three seconds', () => {
  const h = new Heading();
  h.next({ aboard: true, nose: 10, reading: reading(0, 0), now: NOW });
  assert.deepEqual(round(ship(h, 1000, null)), ['nose', 10]);
  assert.deepEqual(round(ship(h, 3900, null)), ['nose', 10]);
  assert.deepEqual(round(ship(h, 4000, null)), ['none', 0]);
  assert.deepEqual(round(ship(h, 5000, 20)), ['none', 0]);
  assert.deepEqual(round(ship(h, 8000, 20)), ['nose', 20]);
  h.reset();
  assert.deepEqual(round(walk(h, 9000)), ['none', 0], 'nothing is kept over a death or the menu');
});

test('distances change at most once a second and marks glide, also over north', () => {
  const calm = new Calm();
  const at = (bearing: number, distance: number) => ({ strip: 'nose' as const, heading: 0, markers: [mark('a', bearing, distance)], more: 0 });
  assert.equal(calm.next(at(359, 1000), NOW).markers[0].distance, 1000);
  const soon = calm.next(at(9, 800), NOW + 100).markers[0];
  assert.equal(soon.distance, 1000);
  assert.ok(soon.bearing > 0 && soon.bearing < 9, `${soon.bearing}`);
  assert.equal(calm.next(at(9, 700), NOW + 1100).markers[0].distance, 700);
});

test('a walked heading glides, the nose is followed as it is', () => {
  const calm = new Calm();
  const at = (strip: 'nose' | 'walked', heading: number) => ({ strip, heading, markers: [], more: 0 });
  calm.next(at('nose', 350), NOW);
  assert.equal(calm.next(at('nose', 10), NOW + 100).heading, 10);
  const soon = calm.next(at('walked', 90), NOW + 200).heading;
  assert.ok(soon > 10 && soon < 90, `${soon}`);
  assert.ok(Math.abs(calm.next(at('walked', 90), NOW + 3000).heading - 90) < 1);
});

test('up whenever in the game: not in a menu, dead or without telemetry', () => {
  const ok = { streaming: true, stage: 'In game', menu: false, dead: false };
  assert.equal(compassMay(ok), true);
  assert.equal(compassMay({ ...ok, stage: null }), true);
  for (const bad of [{ streaming: false }, { stage: 'Main menu' }, { stage: 'Loading' }, { dead: true }]) assert.equal(compassMay({ ...ok, ...bad }), false, JSON.stringify(bad));
  assert.equal(compassMay({ ...ok, menu: true }), true, 'a look at the menu takes nothing away');
});

test('just out of the seat the strip says where the ship faced, until somebody has walked', () => {
  const h = new Heading();
  h.next({ aboard: true, nose: 148, reading: null, now: NOW });
  assert.deepEqual(h.next({ aboard: false, nose: null, reading: null, now: NOW + 1000 }), { strip: 'walked', heading: 148, ship: true });
  h.next({ aboard: false, nose: null, reading: reading(2000, 0), now: NOW + 2000 });
  assert.equal(h.next({ aboard: false, nose: null, reading: reading(12_000, 40), now: NOW + 12_000 }).ship, undefined);
});

test('faster than 8 m/s between two readings was not walking: the strip rests', () => {
  const h = new Heading();
  const foot = (ms: number, east: number) => h.next({ aboard: false, nose: null, reading: reading(ms, east), now: NOW + ms }).strip;
  foot(0, 0);
  assert.equal(foot(10_000, 40), 'walked');
  assert.equal(foot(20_000, 140), 'none', '10 m/s: carried');
  assert.equal(foot(30_000, 170), 'walked', 'measured from the last reading on');
});

test('out of the seat of a ship under way: no walked direction while aboard it', () => {
  const h = new Heading();
  h.next({ aboard: true, nose: 148, reading: null, now: NOW, moving: true, vehicle: true });
  const foot = (ms: number, east: number, vehicle: boolean) => h.next({ aboard: false, nose: null, reading: reading(ms, east), now: NOW + ms, vehicle }).strip;
  assert.equal(foot(1000, 0, true), 'none');
  assert.equal(foot(11_000, 40, true), 'none');
  foot(21_000, 40, false);
  assert.equal(foot(31_000, 80, false), 'walked', 'off the ship');
});

test('mission goals: the three nearest on your own body, after the people, only where there is room', () => {
  const goal = (key: string, north: number, bodyId = 'daymar', more = 0) => ({ key, name: `Goal ${key}`, action: null, system: 'stanton', bodyId, ...step({ lat: 0, lon: 0 }, 0, north, moonR), height: 0, more });
  const goals = [goal('far', 4000), goal('near', 500, 'daymar', 2), goal('mid', 1000), goal('farthest', 9000), goal('other', 10, 'cellin')];
  const on = me({ bodyId: 'daymar', lat: 0, lon: 0, height: 0, near: null });
  const marks = compassState(nose(0), on, null, [], NOW, goals).markers;
  assert.deepEqual(marks.map((m) => [m.key, m.kind, m.more]), [['goal:near', 'mission', 2], ['goal:mid', 'mission', undefined], ['goal:far', 'mission', undefined]]);
  assert.equal(marks[0].approx, false);
  assert.equal(compassState(nose(0), { ...on, error: 16_000 }, null, [], NOW, goals).markers[0].approx, true, 'your own position is not sure');
  const full = compassState(nose(0), on, null, many(6), NOW, goals);
  assert.deepEqual([full.markers.filter((m) => m.kind === 'mission').length, full.more], [0, 0], 'people come first');
  assert.equal(compassState(nose(0), on, null, many(4), NOW, goals).markers.filter((m) => m.kind === 'mission').length, 2);
});

test('a goal under a person is not counted as one more person', () => {
  const m = (key: string, kind: 'party' | 'mission', more?: number) => ({ key, label: key, kind, bearing: 0, distance: 100, ...(more ? { more } : {}) });
  assert.equal(joinMarkers(0, [m('a', 'party'), m('g', 'mission')])[0].more, undefined);
  assert.equal(joinMarkers(0, [m('g', 'mission'), m('h', 'mission', 2)])[0].more, 3);
});

test('no compass without a heading: two seconds before it shows, a lost one waited for, never for a walked one', () => {
  const gate = new StripGate();
  const nose = { strip: 'nose' as const, heading: 90, markers: [], more: 0 };
  const walked = { ...nose, strip: 'walked' as const };
  const none = { ...nose, strip: 'none' as const };
  assert.equal(gate.next(walked, 0), null);
  assert.equal(gate.next(nose, 1000), null);
  assert.equal(gate.next(nose, 2999), null);
  assert.equal(gate.next(nose, 3000), nose);
  assert.equal(gate.next(walked, 4000), nose, 'the last one stays a moment');
  assert.equal(gate.next(nose, 5000), nose);
  assert.equal(gate.next(none, 6000), nose);
  assert.equal(gate.next(none, 6000 + DIM_MS)!.held, true, 'then dimmed, without degrees');
  assert.equal(gate.next(none, 6000 + LOST_MS - 1)!.heading, 90);
  assert.equal(gate.next(none, 6000 + LOST_MS), null);
  assert.equal(gate.next(nose, 22_000), null);
  assert.equal(gate.next(nose, 35_999), null, 'once gone it stays away 15 s');
  assert.equal(gate.next(nose, 36_000), nose);
});

/** The window's own steps, ten a second: when the strip came and went, seconds. `at` says what there is at each. */
function run(seconds: number, at: (t: number) => Partial<{ menu: boolean; stage: string; stream: boolean; heading: number | null; aboard: boolean; quantum: boolean; screen: boolean }>) {
  const gate = new StripGate();
  const out: string[] = [];
  let shown = false;
  for (let i = 0; i <= seconds * 10; i++) {
    const x = { menu: false, stage: 'In game', stream: true, heading: 90 as number | null, aboard: true, quantum: false, screen: false, ...at(i / 10) };
    const up = !!compassFrame(gate, {
      on: true,
      now: 1_000_000 + i * 100,
      seen: !x.stream ? null : {
        moment: { streaming: true, stage: x.stage, menu: x.menu, dead: false },
        aboard: x.aboard, heading: x.heading, quantum: x.quantum, screen: x.screen,
        // the direction kept for a moment by `Heading` is no real one
        draw: () => ({ strip: x.heading !== null ? 'nose' as const : 'none' as const, heading: x.heading ?? 0, markers: [], more: 0 }),
      },
    });
    if (up !== shown) out.push(`${(shown = up) ? 'on' : 'off'} ${i / 10}`);
  }
  return out;
}
const between = (t: number, from: number, long: number) => t >= from && t < from + long;

test('the menu opened and closed ten times changes nothing', () => {
  assert.deepEqual(run(120, (t) => ({ menu: t > 10 && t < 100 && t % 8 < 3 })), ['on 2']);
});

test('telemetry gone for 1, 3, 8 and 12 s is not seen; for a minute it goes once and comes back once', () => {
  assert.deepEqual(run(200, (t) => ({ stream: !(between(t, 20, 1) || between(t, 40, 3) || between(t, 60, 8) || between(t, 90, 12)) })), ['on 2']);
  assert.deepEqual(run(200, (t) => ({ stream: !between(t, 30, 60) })), ['on 2', 'off 45', 'on 95']);
});

test('at the edge of where the game has a heading it changes once', () => {
  // comes and goes every few seconds, then gone for good
  assert.deepEqual(run(200, (t) => ({ heading: t < 30 ? 90 : t < 90 ? (t % 7 < 3 ? 90 : null) : null })).length, 2);
  // the other way: none, flickering in, then there
  assert.deepEqual(run(200, (t) => ({ heading: t < 30 ? null : t < 90 ? (t % 7 < 3 ? 90 : null) : 90 })), ['on 37']);
});

test('a jump lets it go calmly, once', () => {
  assert.deepEqual(run(200, (t) => ({ quantum: between(t, 30, 60), heading: between(t, 30, 60) ? null : 90 })), ['on 2', 'off 33', 'on 95']);
});

test('on foot with the screen read: a dropout over 10 s brings it back only after 15 s steady, once a minute', () => {
  const foot = (has: (t: number) => boolean) => run(200, (t) => ({ aboard: false, screen: true, heading: has(t) ? 90 : null }));
  assert.deepEqual(foot((t) => !between(t, 30, 9)), ['on 5']);
  assert.deepEqual(foot((t) => !between(t, 30, 12)), ['on 5', 'off 40', 'on 65']);
  // it keeps dropping: never twice within a minute, nothing shorter than 15 s
  const at = foot((t) => t % 40 < 28).map((x) => Number(x.split(' ')[1]));
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 15, at.join());
  for (let i = 2; i < at.length; i += 2) assert.ok(at[i] - at[i - 2] >= 60, at.join());
});

test('the camera\'s direction, read off the screen: on foot and where the ship gives none', () => {
  const h = new Heading();
  const at = (view: number | null, nose: number | null, aboard: boolean, now: number) => h.next({ aboard, nose, view, reading: null, now });
  assert.deepEqual(at(80, null, false, 0), { strip: 'nose', heading: 80, seen: true }, 'on foot');
  assert.deepEqual(at(null, null, false, 1000), { strip: 'none', heading: 0 }, 'not read: as before');
  assert.deepEqual(at(80, 200, true, 2000), { strip: 'nose', heading: 200 }, 'in a ship the nose comes first');
  assert.deepEqual(at(80, null, true, 9000), { strip: 'nose', heading: 200 }, 'a moment without it');
  assert.deepEqual(at(80, null, true, 13_000), { strip: 'nose', heading: 80, seen: true });
  const state = { ...compassState({ strip: 'nose', heading: 80, seen: true }, null, null, [], 0), seen: true };
  assert.ok(new StripGate().next(state, 0) === null);
  const calm = new Calm();
  calm.next(state, 0);
  const next = calm.next({ ...state, heading: 120 }, 100);
  assert.ok(next.heading > 80 && next.heading < 120, 'glides between two looks');
});

test('own markers: placed from the account list, within a million miles, three at most, after goals', () => {
  const body = bodyById('daymar')!;
  const spot = (lat: number, lon: number) => ({ system: body.system, body: 'daymar', lat, lon });
  const list = ownMarkers({
    markers: [
      ...[1, 2, 3, 4].map((n) => ({ id: `made-up-${n}`, spot: { name: `Spot ${n}`, ...spot(0, n) } })),
      { id: 'made-up-far', spot: { name: 'Far away', system: body.system, space: { x: 9e10, y: 0, z: 0 } } },
      { id: 'made-up-else', spot: { name: 'Elsewhere', system: 'pyro', space: { x: 0, y: 0, z: 0 } } },
      { id: 'made-up-bad', spot: { name: 'No place', system: body.system } },
    ],
    moments: [{ id: 'made-up-ship', kind: 'ship', age: 1000, spot: spot(0, 0.5) }, { id: 'made-up-old', kind: 'death', age: 90_000_000, spot: spot(0, 0) }],
  }, 1000);
  assert.deepEqual(list.map((m) => m.name), ['Your ship', 'Spot 1', 'Spot 2', 'Spot 3', 'Spot 4', 'Far away', 'Elsewhere']);
  const me = { system: body.system, bodyId: 'daymar', lat: 0, lon: 0, height: 0, error: 0, estimate: false } as LivePosition;
  const marks = ownMarks(me, null, list, 1000);
  assert.deepEqual(marks.map((m) => [m.label, m.kind]), [['Your ship', 'marker'], ['Spot 1', 'marker'], ['Spot 2', 'marker']]);
  assert.equal(Math.round(marks[1].bearing), 90);
  const state = compassState({ strip: 'nose', heading: 90 }, me, null, [], 1000, [], list);
  assert.deepEqual(state.markers.slice(0, 3).map((m) => m.label), ['Your ship', 'Spot 1', 'Spot 2']);
});

test('markers handed over by the page, and those shared with the player', () => {
  const body = bodyById('daymar')!;
  const spot = (name: string) => ({ name, system: body.system, body: 'daymar', lat: 0, lon: 1 });
  const pin = { id: 'made-up-pin', spot: spot('Pin') };
  const theirs = { id: 's-0123456789abcdef0123', spot: spot('Camp') };
  assert.equal(handedMarkers({ owner: 'test-bo', markers: [pin] }, 'test-ava'), null);
  assert.equal(handedMarkers({ owner: 'test-ava' }, 'test-ava'), null);
  assert.equal(handedMarkers({ owner: '', markers: [] }, ''), null);
  const got = handedMarkers({ owner: 'test-ava', markers: [pin, null, { id: 7 }, { id: 'x', spot: { name: 'Nowhere' } }], shared: [theirs, pin] }, 'test-ava')!;
  assert.deepEqual([got.own.map((m) => m.name), got.shared!.map((m) => m.name)], [['Pin'], ['Camp']]);
  assert.equal(handedMarkers({ owner: 'test-ava', markers: [] }, 'test-ava')!.shared, undefined);
  const read = sharedMarkers({ shared: [{ ref: '0123456789abcdef0123', spot: spot('Camp') }, { ref: 'no', spot: spot('Bad') }] });
  assert.deepEqual(read.map((m) => m.key), got.shared!.map((m) => m.key));
});

const footState = (strip: 'nose' | 'none', heading = 90) => ({ strip, heading: strip === 'nose' ? heading : 0, markers: [], more: 0 });
/** The gate fed ten times a second; when it was shown and hidden, in seconds. */
function switches(seconds: number, has: (t: number) => boolean, aboard = false) {
  const gate = new StripGate();
  const out: string[] = [];
  let shown = false;
  for (let i = 0; i <= seconds * 10; i++) {
    const up = !!gate.next(footState(has(i / 10) ? 'nose' : 'none'), i * 100, aboard);
    if (up !== shown) out.push(`${(shown = up) ? 'on' : 'off'} ${i / 10}`);
  }
  return out;
}

test('on foot: one reading never shows it, a gap does not hide it, and it is slow to come back', () => {
  // one reading is worth 4 s
  assert.deepEqual(switches(30, (t) => t >= 1 && t < 5), []);
  assert.deepEqual(switches(30, () => true), ['on 5']);
  assert.deepEqual(switches(60, (t) => t % 20 < 11), ['on 5'], '9 s of nothing in every 20');
  assert.deepEqual(switches(80, (t) => t < 10 || t >= 25), ['on 5', 'off 20', 'on 65']);
  assert.deepEqual(switches(40, (t) => t < 10, true), ['on 2', 'off 25'], 'in a ship: a lost heading is waited for 15 s');
});

test('held on foot, the strip stands still and its marks go on', () => {
  const gate = new StripGate();
  gate.next(footState('nose', 90), 0, false);
  assert.ok(gate.next(footState('nose', 90), 5000, false));
  const mark = { key: 'k', label: 'Pin', bearing: 10, distance: 50, kind: 'marker' as const, dir: 'N' };
  const held = gate.next({ ...footState('none'), markers: [mark] }, 6000, false)!;
  assert.deepEqual([held.strip, held.heading, held.markers.map((m) => [m.distance, 'dir' in m])], ['nose', 90, [[50, false]]]);
});

test('your own ship is no mark while you stand at it', () => {
  const body = bodyById('daymar')!;
  const ship = ownMarkers({ moments: [{ id: 'moment-ship', kind: 'ship', age: 1000, spot: { system: body.system, body: 'daymar', lat: 0, lon: 0 } }] }, 1000);
  const me = (lon: number, error: number) => ({ system: body.system, bodyId: 'daymar', lat: 0, lon, height: 0, error, estimate: false }) as LivePosition;
  const degrees = (m: number) => (m / body.radius) * (180 / Math.PI);
  const seen = (metres: number, error = 0) => ownMarks(me(degrees(metres), error), null, ship, 1000).length;
  assert.deepEqual([seen(0), seen(25), seen(40), seen(200, 500), seen(600, 500)], [0, 0, 1, 0, 1]);
});

test('the compass stands on the screen of the game, inside its window, unless a screen was picked', () => {
  // the second screen at 150 %, in the desktop's scaled coordinates
  const main = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const side = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } };
  const full = compassBounds(compassArea([main, side], main, 0, side.bounds), 600, 170);
  assert.deepEqual([full.zoom, full.x, full.y], [1.2, 1920 + (2560 - 720) / 2, 6]);
  const windowed = compassBounds(compassArea([main, side], main, 0, { x: 2000, y: 200, width: 1280, height: 720 }), 600, 170);
  assert.deepEqual([windowed.zoom, windowed.x, windowed.y], [1, 2340, 206]);
  assert.equal(compassArea([main, side], main, 1, side.bounds), main.bounds);
  assert.equal(compassArea([main, side], main, 9, side.bounds), side.bounds, 'a screen that is gone');
  assert.equal(compassArea([main, side], main, 0, null), main.bounds);
});

const at = (id: string, distance: number) => ({ id, name: `Made Up ${id}`, distance, bearing: 90 });

test('the three nearest places, and the third keeps its spot until another is clearly nearer', () => {
  const near = new NearPlaces();
  const ids = (...all: ReturnType<typeof at>[]) => near.next(all, 3).map((p) => p.id).join('');
  assert.equal(ids(at('u', 40), at('a', 500), at('b', 900), at('c', 2000), at('d', 2100)), 'abc', 'never the one underfoot');
  assert.equal(ids(at('a', 500), at('b', 900), at('c', 2000), at('d', 1900)), 'abc', '5 % nearer is not enough');
  assert.equal(ids(at('a', 500), at('b', 900), at('c', 2000), at('d', 1700)), 'abd');
  assert.equal(ids(at('b', 900), at('c', 2000), at('d', 1700)), 'bdc', 'one gone, its spot is filled');
  assert.deepEqual(near.next([at('a', 500)], 0), []);
});

test('places take the room that is left, and the nearest always has a spot', () => {
  const me = { system: 'stanton', bodyId: 'daymar', lat: 0, lon: 0, height: 0, error: 0, estimate: false, near: null } as unknown as LivePosition;
  const people = [1, 2, 3, 4, 5, 6, 7].map((n): OtherPosition => ({ key: `p${n}`, name: `Test_${n}`, kind: 'party', system: 'stanton', bodyId: 'daymar', lat: 0, lon: n, height: 0, estimate: false, stale: false }));
  const way = { strip: 'nose' as const, heading: 0 };
  const places = [at('a', 500), at('b', 900), at('c', 1500)];
  const kinds = (n: number, list = places) => compassState(way, me, null, people.slice(0, n), 1000, [], [], list).markers.map((m) => m.kind[1] === 'a' ? 'P' : 'L').join('');
  assert.equal(kinds(2), 'PPLLL');
  assert.equal(kinds(7), 'PPPPPL');
  assert.equal(kinds(7, []), 'PPPPPP');
  assert.equal(compassState(way, me, null, people, 1000, [], [], places).more, 2);
});

test('of two places close together the nearer one has the first row for its name, and names never cover each other', () => {
  const m = (key: string, bearing: number, distance: number): CompassMarker => ({ key, label: `Made Up Outpost ${key}`, bearing, distance, kind: 'place' });
  const placed = place(0, [m('far', 8, 5000), m('near', 2, 800), m('third', 5, 9000)]);
  assert.equal(placed.find((p) => p.key === 'near')!.row, 0);
  const rows = placed.filter((p) => p.row >= 0).map((p) => p.row);
  assert.equal(new Set(rows).size, rows.length);
});

test('a held direction says so, and the next reading is simply there, without turning across', () => {
  const gate = new StripGate(), calm = new Calm();
  const step = (strip: 'nose' | 'none', heading: number, now: number) => gate.next(calm.next({ ...footState(strip, heading), seen: true }, now), now, false);
  step('nose', 90, 0);
  assert.ok(!step('nose', 90, 5000)!.held);
  const held = step('none', 0, 5100)!;
  assert.deepEqual([held.held, held.heading], [true, 90]);
  const back = step('nose', 270, 7000)!;
  assert.deepEqual([back.held ?? false, back.heading], [false, 270]);
});

test('without the screen reading there is nothing on foot, and a ship section that comes and goes shows it once', () => {
  /** `section`: whether the game sends a ship; it counts for 5 s more (motion.ts). */
  const run = (section: (t: number) => boolean, seconds: number) => {
    const gate = new StripGate();
    const out: string[] = [];
    let shown = false, seenAt = -Infinity;
    for (let i = 0; i <= seconds * 10; i++) {
      const t = i / 10;
      if (section(t)) seenAt = t;
      const aboard = t - seenAt < 5;
      const up = !!gate.next(footState(aboard ? 'nose' : 'none'), i * 100, aboard, false);
      if (up !== shown) out.push(`${(shown = up) ? 'on' : 'off'} ${t}`);
    }
    return out;
  };
  assert.deepEqual(run((t) => t % 16 < 8, 120), ['on 2', 'off 28.9']);
  assert.deepEqual(run(() => false, 30), []);
  // out of the ship: gone with it; back in a minute or more later: as ever
  assert.deepEqual(run((t) => t < 30 || t >= 100, 110), ['on 2', 'off 34.9', 'on 105']);
});

test('the line about an old position: in a ship, held back by keys, loose, not in a fight or a jump', () => {
  const i = { keysOverdue: true, aboard: true, quantum: false, lastFightAt: null, now: 100_000, error: 32_400, key: 'Insert' };
  assert.equal(positionLine(i), 'Position \u00b132 km \u00b7 INSERT updates it');
  assert.equal(positionLine({ ...i, key: '' }), 'Position \u00b132 km');
  for (const not of [{ keysOverdue: false }, { aboard: false }, { quantum: true }, { error: 5000 }, { error: null }, { lastFightAt: 90_000 }]) assert.equal(positionLine({ ...i, ...not }), null, JSON.stringify(not));
});
