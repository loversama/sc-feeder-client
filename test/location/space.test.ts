/** The compass in open space, by hand-computed cases. All numbers are made up; the star is at the origin. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basisOf, basisOfCourse, elText, planeBearing, say, scaleOf, seenFrom, toward } from '../../shared/location/space';
import { forwardOf } from '../../shared/location/hud-view';
import { inSpace, markerFar, place, ticks, type CompassMarker } from '../../shared/location/compass';
import { courseOf, EASE_MS, skyMarks, SpaceMarks, SpaceView } from '../../electron/modules/location/compass-space';
import { StripGate, compassFrame, compassState, type OtherPosition } from '../../electron/modules/location/compass-state';
import { defaultPlaces, highUp, nearPlanet, placesFrom, planetOf, planetReach, spacePlaces, GATE_NEAR_M, type SpacePlace } from '../../shared/location/space-places';
import type { LivePosition } from '../../shared/location/carry';
import { bearing as bearing2, bodyById, pointOf, spotOn, wrap180, type Vec } from '../../shared/location/geo';

const AT: Vec = { x: 0, y: -1_000_000, z: 0 };
const from = (x: number, y: number, z: number): Vec => ({ x: AT.x + x, y: AT.y + y, z: AT.z + z });
const near = (got: number, want: number, what = '') => assert.ok(Math.abs(got - want) < 0.05, `${what}: ${got}, wanted ${want}`);
const vec = (a: Vec, b: Vec) => (near(a.x, b.x, 'x'), near(a.y, b.y, 'y'), near(a.z, b.z, 'z'));
const seen = (cam: [number, number, number], to: Vec) => seenFrom(basisOf(cam), AT, to);
const bearing = (cam: [number, number, number]) => planeBearing(basisOf(cam).forward, AT);

test('the camera\'s three directions: at rest, turned, tipped, rolled', () => {
  const rest = basisOf([0, 0, 0]);
  vec(rest.right, { x: 1, y: 0, z: 0 });
  vec(rest.forward, { x: 0, y: 1, z: 0 });
  vec(rest.up, { x: 0, y: 0, z: 1 });
  // the last number turns about the system's axis, the first tips, the middle one rolls about the view
  vec(basisOf([0, 0, -90]).forward, { x: 1, y: 0, z: 0 });
  vec(basisOf([90, 0, 0]).forward, { x: 0, y: 0, z: 1 });
  vec(basisOf([0, 90, 0]).up, { x: 1, y: 0, z: 0 });
  vec(basisOf([0, 90, 0]).right, { x: 0, y: 0, z: -1 });
  for (const cam of [[12, -40, 130], [-152, 42, 138], [80, 170, -5]] as const) {
    const b = basisOf(cam);
    vec(b.forward, forwardOf(cam));
    // right is forward × up
    vec(b.right, { x: b.forward.y * b.up.z - b.forward.z * b.up.y, y: b.forward.z * b.up.x - b.forward.x * b.up.z, z: b.forward.x * b.up.y - b.forward.y * b.up.x });
  }
});

test('ahead, right, left, above, below, behind', () => {
  const at = (x: number, y: number, z: number) => seen([0, 0, 0], from(x, y, z));
  near(at(0, 500, 0).az, 0);
  near(at(500, 0, 0).az, 90);
  near(at(-500, 0, 0).az, -90);
  near(at(0, 500, 500).el, 45);
  near(at(0, 500, -500).el, -45);
  near(Math.abs(at(0, -500, 0).az), 180);
  // straight above there is no left or right
  assert.deepEqual(at(0, 1, 500).az, 0);
});

test('rolled 45, 90 and 180 degrees, left and right are what the screen shows', () => {
  const right = from(500, 0, 0), above = from(0, 0, 500), aheadRight = from(500, 500, 0);
  near(seen([0, 45, 0], aheadRight).az, 35.26, 'az at 45');
  near(seen([0, 45, 0], aheadRight).el, 30, 'el at 45');
  // on its side: what lay to the right is above, what was above is to the left
  near(seen([0, 90, 0], right).el, 90);
  near(seen([0, 90, 0], above).az, -90);
  near(seen([0, 180, 0], right).az, -90);
  near(seen([0, 180, 0], above).el, -90);
});

test('the numbers: 0 toward the star, growing when one turns right; upside down they run the other way', () => {
  near(bearing([0, 0, 0])!, 0);
  near(bearing([0, 0, -30])!, 30);
  near(bearing([0, 0, -90])!, 90);
  near(bearing([0, 0, 90])!, 270);
  near(bearing([60, 0, -45])!, 45, 'tipped up, the same number');
  assert.equal(bearing([90, 0, 0]), null, 'straight out of the plane');
  assert.equal(scaleOf(basisOf([0, 0, 0]).up, 1), 1);
  assert.equal(scaleOf(basisOf([0, 180, 0]).up, 1), -1);
  assert.equal(scaleOf(basisOf([0, 90, 0]).up, 1), 0);
  // upside down, a turn to the right on the screen takes the number down
  const b = basisOf([0, 180, 0]);
  assert.ok(planeBearing({ x: b.forward.x + 0.1 * b.right.x, y: b.forward.y + 0.1 * b.right.y, z: 0 }, AT)! > 180);
  // no change at every twitch at the edge of "on its side" (up out of the plane by cos 68° = 0.37, cos 61° = 0.48)
  assert.equal(scaleOf(basisOf([0, 68, 0]).up, 1), 1);
  assert.equal(scaleOf(basisOf([0, 68, 0]).up, 0), 0);
  assert.equal(scaleOf(basisOf([0, 61, 0]).up, 0), 1);
});

test('the scale in space has no N, E, S, W', () => {
  for (const scale of [1, -1, 0] as const) {
    for (let h = 0; h < 360; h += 45) assert.ok(ticks(h, 120, scale).every((t) => !/[NESW]/.test(t.label)), `${h} ${scale}`);
  }
  assert.deepEqual(ticks(0, 120, 1).filter((t) => t.label).map((t) => [t.label, t.x]), [['300', 0], ['315', 0.125], ['330', 0.25], ['345', 0.375], ['0', 0.5], ['15', 0.625], ['30', 0.75], ['45', 0.875], ['60', 1]]);
  assert.equal(ticks(0, 120, -1).find((t) => t.label === '30')!.x, 0.25);
  assert.equal(ticks(0, 120, 0).filter((t) => t.label).length, 0);
  assert.equal(ticks(0).find((t) => t.deg === 0)!.label, 'N', 'on a planet as before');
});

test('what is said of a mark: up and down only when much, behind, and the side kept when straight behind', () => {
  assert.deepEqual(say({ az: 10, el: 8 }), { az: 10 });
  assert.deepEqual(say({ az: 10, el: 23.4 }), { az: 10, el: 23 });
  assert.equal(say({ az: 0, el: 13 }, { az: 0 }).el, undefined);
  assert.equal(say({ az: 0, el: 13 }, { az: 0, el: 16 }).el, 13);
  assert.equal(say({ az: 119, el: 0 }).behind, undefined);
  assert.equal(say({ az: 121, el: 0 }).behind, true);
  assert.equal(say({ az: -115, el: 0 }, { az: -121, behind: true }).behind, true);
  assert.equal(say({ az: -179, el: 0 }, { az: 178 }).az, 179);
  assert.equal(say({ az: 180, el: 0 }).az, 179.9);
  assert.equal(elText(23), '▲ 23°');
  assert.equal(elText(-40), '▼ 40°');
  assert.equal(markerFar({ key: 'a', label: 'Test_Ava', kind: 'party', bearing: 0, distance: 4200, behind: true, el: -30 }), '4.2 km behind ▼ 30°');
});

test('between two readings the view eases and never runs past', () => {
  const a = basisOf([0, 0, 0]), b = basisOf([0, 0, -10]);
  near(planeBearing(toward(a, b, 0.5).forward, AT)!, 5);
  const view = new SpaceView();
  view.next([0, 0, 0], null, AT, 1000);
  const one = view.next([0, 0, -10], null, AT, 1000 + EASE_MS)!;
  assert.ok(one.heading > 6 && one.heading < 6.7, String(one.heading));
  for (let t = 1; t < 30; t++) assert.ok(view.next([0, 0, -10], null, AT, 1000 + EASE_MS + t * 100)!.heading <= 10.001);
});

test('looking straight out of the plane the last number stays and no numbers stand beside it', () => {
  const view = new SpaceView();
  view.next([0, 0, -40], null, AT, 0);
  const up = view.next([90, 0, -40], null, AT, 60_000)!;
  near(up.heading, 40);
  assert.equal(up.scale, 0);
  assert.equal(new SpaceView().next([90, 0, 0], null, AT, 0), null, 'never a number that was not read');
});

test('the camera first, else the way of movement, else nothing', () => {
  const view = new SpaceView();
  assert.equal(view.next([0, 0, -20], { x: 1, y: 0, z: 0 }, AT, 0)!.strip, 'space');
  const moving = view.next(null, { x: 1, y: 0, z: 0 }, AT, 100)!;
  assert.equal(moving.strip, 'course');
  near(moving.heading, 90, 'not turned across from the camera\'s');
  assert.equal(view.next(null, null, AT, 200), null);
  assert.ok(inSpace('course') && inSpace('space') && !inSpace('nose'));
  assert.equal(basisOfCourse({ x: 0, y: 0, z: 5 }), null);
});

test('a way of movement only from a young reading in open space, and a ship that moves', () => {
  const v = { x: 100, y: 0, z: 0 };
  const c = { bodyId: null, readAt: 0, ended: null, straight: { v } };
  assert.deepEqual(courseOf(c, 150, 30_000), v);
  assert.equal(courseOf(c, 150, 91_000), null, 'old');
  assert.equal(courseOf(c, 2, 1000), null, 'standing');
  assert.equal(courseOf(c, null, 1000), null, 'out of the ship');
  assert.equal(courseOf({ ...c, bodyId: 'daymar' }, 150, 1000), null);
  assert.equal(courseOf({ ...c, straight: null }, 150, 1000), null);
  assert.equal(courseOf(null, 150, 1000), null);
});

const me: LivePosition = { system: 'stanton', bodyId: null, bodyName: '', lat: 0, lon: 0, height: 0, estimate: false, error: 30, fixAt: 0, near: null };
const friend = (name: string, space: Vec, system = 'stanton') => ({ key: name, name, kind: 'party' as const, system, bodyId: null, lat: 0, lon: 0, height: 0, space, estimate: false, stale: false });

test('marks: where each is seen, how far in a straight line, and the star', () => {
  const view = new SpaceView();
  const d = view.next([0, 0, -30], null, AT, 0)!;
  // turned 30° right of the star: what lies straight toward +y is 30° to the left, at number 0
  const state = new SpaceMarks().next(d, me, AT, [friend('Test_Ava', from(0, 3000, 4000)), friend('Test_Bo', from(0, -500, 0)), friend('Test_Cy', from(10, 0, 0), 'pyro')], [], [{ key: 'own', name: 'Wreck', system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, space: from(2000, 0, 0) }], 0);
  assert.deepEqual(state.markers.map((m) => m.label), ['Test_Bo', 'Test_Ava', 'Wreck']);
  const ava = state.markers[1]!;
  near(ava.distance, 5000);
  near(wrap180(ava.bearing - state.heading), -30, 'left of the middle');
  assert.ok(ava.el! > 50);
  assert.equal(state.markers[0]!.behind, true);
  near(state.sun!.bearing, 0);
  assert.equal(state.strip, 'space');
  // from a course nothing is said of up and down
  const course = new SpaceView().next(null, { x: 0, y: 1, z: 0 }, AT, 0)!;
  assert.equal(new SpaceMarks().next(course, me, AT, [friend('Test_Ava', from(0, 3000, 4000))], [], [], 0).markers[0]!.el, undefined);
});

test('the window shows the strip in space as it does with a ship\'s heading, and holds it over a gap', () => {
  const gate = new StripGate();
  const d = new SpaceView().next([0, 0, 0], null, AT, 0)!;
  const state = new SpaceMarks().next(d, me, AT, [friend('Test_Ava', from(100, 900, 0))], [], [], 0);
  const moment = { streaming: true, stage: 'In game', menu: false, dead: false };
  const look = (now: number, draw = () => state) => compassFrame(gate, { on: true, now, seen: { moment, aboard: true, heading: null, quantum: false, screen: true, draw } });
  assert.equal(look(0), null);
  assert.equal(look(2500)!.strip, 'space', 'no ship\'s heading is needed for it');
  const still = (key: string) => () => ({ strip: 'none' as const, heading: 0, markers: [{ key, label: key, kind: 'party' as const, bearing: 0, distance: 1 }], more: 0 });
  const none = still('Test_Ava');
  look(3000, none);
  const held = look(9000, none)!;
  assert.equal(held.strip, 'space');
  assert.equal(held.markers[0]!.label, 'Test_Ava', 'the marks stay where they were seen');
  assert.equal(held.held, true);
  assert.deepEqual(look(9500, still('Test_Bo'))!.markers, [], 'somebody who stops sharing is gone at once, held or not');
});

// its class names are the strip's too: one unscoped `.tick` moved the plain strip's scale 20 px to the left
test('the route box\'s styles reach nothing outside the box', () => {
  const css = readFileSync('src/compass/route.css', 'utf8').replace(/\/\*[\s\S]*?\*\/|@font-face\s*\{[^}]*\}|@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '');
  for (const [, selectors] of css.matchAll(/([^{}]+)\{[^}]*\}/g)) {
    // commas inside :is(...) are no new selector
    for (const one of selectors!.replace(/\([^)]*\)/g, '').split(',')) assert.match(one.trim(), /^(\.rt\b|body:has)/, one.trim());
  }
});

test('places in space: planets, moons, stations and gateways, nearest first, one to a direction', () => {
  const all = spacePlaces('stanton', 0);
  const names = all.map((p) => p.name);
  for (const want of ['Crusader', 'Daymar', 'Port Tressler', 'Pyro Gateway']) assert.ok(names.includes(want), `${want} in ${names}`);
  assert.equal(all.find((p) => p.name === 'Pyro Gateway')!.rough, true);
  assert.equal(all.find((p) => p.name === 'Crusader')!.rough, undefined);
  // 1,126 km from microTech's middle
  const tressler = all.find((p) => p.name === 'Port Tressler')!, micro = all.find((p) => p.name === 'microTech')!;
  near(Math.hypot(tressler.at.x - micro.at.x, tressler.at.y - micro.at.y, tressler.at.z - micro.at.z) / 1000, 1126);
  assert.ok(!names.some((n) => /-L\d$/.test(n)), 'a bare Lagrange point is no station');
  const ahead = (id: string, metres: number, off = 0, rough = false) => ({ id, name: id, kind: 'station' as const, at: from(Math.sin(off * Math.PI / 180) * metres, Math.cos(off * Math.PI / 180) * metres, 0), rough, blur: rough ? 1e8 : 2000 });
  const seen = placesFrom(AT, [ahead('far', 9e9, 2), ahead('near', 1e9), ahead('aside', 5e9, 40), ahead('here', 900), ahead('close rough', 5e7, 90, true)]);
  assert.deepEqual(seen.map((p) => p.id), ['near', 'aside']);
});

test('with no direction the names and distances are a list, after the people, and a kept spot for a place', () => {
  const marks = new SpaceMarks();
  const people = ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli', 'Test_Fay', 'Test_Gus', 'Test_Hal'].map((n, i) => friend(n, from((i + 1) * 1000, 0, 0)));
  const state = marks.next(null, me, AT, people, [], [], 0, [{ id: 'p', name: 'Test Station', kind: 'station', at: from(0, 5e9, 0), blur: 2000 }]);
  assert.equal(state.list, true);
  assert.equal(state.strip, 'none');
  assert.deepEqual(state.markers.map((m) => m.label), ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli', 'Test_Fay', 'Test Station']);
  assert.equal(state.more, 2);
  assert.ok(state.markers.every((m) => m.bearing === 0 && m.el === undefined && !m.behind));
});

test('the list comes after a short wait, stays until the strip is there, and goes with a jump', () => {
  const gate = new StripGate();
  const list = new SpaceMarks().next(null, me, AT, [friend('Test_Ava', from(100, 0, 0))], [], [], 0);
  const strip = new SpaceMarks().next(new SpaceView().next([0, 0, 0], null, AT, 0), me, AT, [], [], [], 0);
  assert.equal(gate.look(list, 0), null);
  assert.equal(gate.look(list, 2000)!.list, true);
  assert.equal(gate.look(strip, 3000)!.list, true, 'the strip is not there yet');
  assert.equal(gate.look(strip, 5000)!.strip, 'space');
  assert.equal(gate.look(list, 6000)!.strip, 'space', 'the strip is held first');
  assert.equal(gate.look(list, 30_000)!.list, true);
  assert.equal(gate.look({ strip: 'none', heading: 0, markers: [], more: 0 }, 31_000, true, true, true), null);
});

const apart = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const person = (name: string, x: Partial<OtherPosition>): OtherPosition => ({ key: name, name, kind: 'party', system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, estimate: false, stale: false, ...x });
const mark = (name: string, x: { bodyId?: string; space?: Vec; system?: string }) => ({ key: name, name, system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, ...x });
const labels = (list: { name: string }[] | { label: string }[]) => (list as { name?: string; label?: string }[]).map((p) => p.name ?? p.label).sort();
const named = (ms: CompassMarker[], kind: CompassMarker['kind']) => ms.filter((m) => m.kind === kind).map((m) => m.label);
const ahead = new SpaceView().next([0, 0, 0], null, AT, 0)!;

const out = new SpaceView().next([0, 0, 0], null, AT, 0)!;
const station = (system: string, id: string) => spacePlaces(system, 0).find((p) => p.id === id)!;

test('the party anywhere in the system, on a body, at a station or out there, always with its distance', () => {
  const moon = bodyById('daymar')!;
  const tressler = station('stanton', 'port-tressler').at;
  const party = [person('Test_Moon', { bodyId: 'daymar', lat: 10, lon: 20 }), person('Test_Dock', { space: tressler }), person('Test_Space', { space: from(5e6, 0, 0) }), person('Test_Gone', { system: 'pyro', space: AT })];
  const state = new SpaceMarks().next(out, me, AT, party, [], [], 0);
  assert.deepEqual(labels(state.markers), ['Test_Dock', 'Test_Moon', 'Test_Space']);
  near(state.markers.find((m) => m.label === 'Test_Moon')!.distance / 1000, apart(AT, pointOf(moon, { lat: 10, lon: 20, height: 0 }, 0)) / 1000);
  // and from another planet
  const on: LivePosition = { ...me, bodyId: 'hurston', height: 100 };
  const here = pointOf(bodyById('hurston')!, on, 0);
  const ground = compassState({ strip: 'nose', heading: 0 }, on, here, party, 0);
  assert.deepEqual(labels(ground.markers), ['Test_Dock', 'Test_Moon', 'Test_Space']);
  near(ground.markers.find((m) => m.label === 'Test_Space')!.distance / 1e6, apart(here, from(5e6, 0, 0)) / 1e6);
});

const crowd = () => [
  ...[1, 2, 3, 4].map((n) => person(`Test_P${n}`, { space: from(n * 1e6, 3e6, 0) })),
  ...Array.from({ length: 12 }, (_, i) => person(`Test_O${i + 1}`, { kind: 'org', space: from(-(i + 1) * 1e6, 3e6, 0) })),
];
const eight = () => Array.from({ length: 8 }, (_, i) => mark(`Mark ${i + 1}`, { space: from((i + 1) * 1e7, 1e7, 0) }));

test('crowded: all of the party, the nearest five of the org, the nearest five markers', () => {
  const state = new SpaceMarks().next(out, me, AT, crowd().reverse(), [], eight().reverse(), 0);
  assert.deepEqual(named(state.markers, 'party'), ['Test_P1', 'Test_P2', 'Test_P3', 'Test_P4']);
  assert.deepEqual(named(state.markers, 'org'), ['Test_O1', 'Test_O2', 'Test_O3', 'Test_O4', 'Test_O5']);
  assert.deepEqual(named(state.markers, 'marker'), ['Mark 1', 'Mark 2', 'Mark 3', 'Mark 4', 'Mark 5']);
  assert.equal(state.more, 7);
});

test('markers out in space: those left out there, anywhere in the system, nearest first, the automatic ones too', () => {
  const own = [mark('Far wreck', { space: from(3e10, 0, 0) }), mark('Your ship', { space: from(1e6, 0, 0) }), mark('Camp', { bodyId: 'daymar' }), mark('Other system', { system: 'pyro', space: AT })];
  const state = new SpaceMarks().next(out, me, AT, [], [], own, 0);
  assert.deepEqual(state.markers.map((m) => m.label), ['Your ship', 'Far wreck']);
});

test('far from any planet: the planets and the jump gates; a station and no moon', () => {
  const list = (system: string) => defaultPlaces(spacePlaces(system, 0), null);
  assert.deepEqual(labels(list('stanton')), ['ArcCorp', 'Crusader', 'Hurston', 'Nyx Gateway', 'Pyro Gateway', 'Terra Gateway', 'microTech']);
  assert.deepEqual(labels(list('pyro')), ['Bloom', 'Monox', 'Nyx Gateway', 'Pyro I', 'Pyro V', 'Stanton Gateway', 'Terminus']);
  assert.deepEqual(labels(list('nyx')), ['Nyx I', 'Nyx II', 'Nyx III', 'Pyro Gateway', 'Stanton Gateway']);
  // a planet the route goes to stays also where the others drop out
  assert.ok(labels(defaultPlaces(spacePlaces('stanton', 0), 'hurston', null, 'microTech')).includes('microTech'));
});

test('near a planet or one of its moons: it, all its moons and the gates', () => {
  const near = (system: string, at: Vec) => {
    const places = spacePlaces(system, 0);
    const planet = nearPlanet(places, at, null);
    return [planet, labels(defaultPlaces(places, planet).filter((p) => p.kind !== 'gate'))];
  };
  const beside = (id: string, metres: number): Vec => ({ ...bodyById(id)!.centre, z: metres });
  assert.deepEqual(near('stanton', beside('hurston', 5e6)), ['hurston', ['Aberdeen', 'Arial', 'Hurston', 'Ita', 'Magda']]);
  assert.deepEqual(near('stanton', beside('arial', 1e6)), ['hurston', ['Aberdeen', 'Arial', 'Hurston', 'Ita', 'Magda']]);
  assert.deepEqual(near('stanton', beside('wala', 1e6)), ['arccorp', ['ArcCorp', 'Lyria', 'Wala']]);
  assert.deepEqual(near('stanton', beside('yela', 1e6)), ['crusader', ['Cellin', 'Crusader', 'Daymar', 'Yela']]);
  assert.deepEqual(near('stanton', beside('clio', 1e6)), ['microtech', ['Calliope', 'Clio', 'Euterpe', 'microTech']]);
  assert.deepEqual(near('pyro', beside('pyro-iv', 1e6)), ['pyro-v', ['Adir', 'Fairo', 'Fuego', 'Ignis', 'Pyro IV', 'Pyro V', 'Vatra', 'Vuur']]);
  assert.deepEqual(near('nyx', beside('nyx-i', 5e6)), ['nyx-i', ['Nyx I']], 'no moons, none made up');
  assert.equal(nearPlanet(spacePlaces('stanton', 0), AT, null), null);
});

test('near a planet is entered at twice the farthest moon and left a quarter farther out', () => {
  const places = spacePlaces('stanton', 0);
  const hurston = places.find((p) => p.id === 'hurston')!;
  const reach = planetReach(places, hurston);
  assert.equal(Math.round(reach / 1e6), 233);
  const at = (k: number) => ({ ...hurston.at, z: k * reach });
  assert.equal(nearPlanet(places, at(0.99), null), 'hurston');
  assert.equal(nearPlanet(places, at(1.01), null), null);
  assert.equal(nearPlanet(places, at(1.24), 'hurston'), 'hurston');
  assert.equal(nearPlanet(places, at(1.26), 'hurston'), null);
  assert.equal(planetOf('arial'), 'hurston');
});

test('a gate: its position to 100 km agrees with the map\'s, and almost at it only the distance is said', () => {
  // the map's own rounded bearing, less Pyro's turn
  for (const [system, id, a] of [['stanton', 'stanton-pyro-gateway', -83.3], ['stanton', 'stanton-nyx-gateway', 159.4], ['pyro', 'pyro-stanton-gateway', 135.1 - 85.2], ['pyro', 'pyro-nyx-gateway', -49.2 - 85.2], ['nyx', 'nyx-pyro-gateway', 120]] as const) {
    const g = station(system, id);
    assert.equal(g.kind, 'gate');
    assert.ok(Math.abs(wrap180(Math.atan2(g.at.y, g.at.x) * 180 / Math.PI - a)) < 0.15, `${id}`);
  }
  const gate = station('nyx', 'nyx-pyro-gateway');
  const pilot: LivePosition = { ...me, system: 'nyx' };
  const look = (metres: number, d: typeof out | null = out) => new SpaceMarks().next(d, pilot, { ...gate.at, y: gate.at.y - metres }, [], [], [], 0, [], [gate]);
  const far = look(GATE_NEAR_M * 5);
  assert.equal(far.markers[0]!.kind, 'gate');
  assert.equal(markerFar(far.markers[0]!), '~5.0 Mm');
  const close = look(600_000);
  assert.deepEqual([close.markers, close.here], [[], [{ key: 'place:nyx-pyro-gateway', label: 'Pyro Gateway', kind: 'gate', distance: 600_000 }]]);
  assert.equal(look(600_000, null).markers.length, 1, 'the list has no directions anyway');
});

test('high over a planet the moons stand on the N, E, S, W strip, each over the ground under it', () => {
  const body = bodyById('microtech')!;
  const high: LivePosition = { ...me, bodyId: 'microtech', lat: 10, lon: 20, height: 60_000 };
  const point = pointOf(body, high, 0);
  const at = (id: string, lat: number, lon: number, height = 5e7): SpacePlace => ({ id, name: id, kind: 'moon', at: pointOf(body, { lat, lon, height }, 0), blur: 2000 });
  const [north, south, above] = skyMarks(high, point, [at('n', 70, 20), at('s', -60, 20, 1e5), at('up', 10, 20)], 0);
  near(wrap180(north!.bearing), 0);
  near(south!.bearing, 180);
  assert.equal(above!.el, 90);
  assert.ok(south!.el! < -15, 'under the horizon');
  const places = spacePlaces('stanton', 0);
  const sky = defaultPlaces(places, planetOf('microtech'), 'microtech');
  assert.deepEqual(labels(sky), ['Calliope', 'Clio', 'Euterpe', 'Nyx Gateway', 'Pyro Gateway', 'Terra Gateway']);
  const marks = skyMarks(high, point, sky, 0);
  for (const m of marks) {
    const p = sky.find((x) => `place:${x.id}` === m.key)!;
    near(m.distance / 1e6, apart(point, p.at) / 1e6, m.label);
    near(m.bearing, bearing2(high, spotOn(body, p.at, 0)), m.label);
  }
  const state = compassState({ strip: 'nose', heading: marks[0]!.bearing }, high, point, [], 0, [], [], [], marks);
  assert.equal(state.strip, 'nose');
  assert.equal(state.markers.length, 6);
  // its highest place lies 2.1 km up: the change is 30 km above that
  assert.equal(highUp('microtech', 33_000, false), true);
  assert.equal(highUp('microtech', 31_000, false), false);
  assert.equal(highUp('microtech', 28_000, true), true);
  assert.equal(highUp('crusader', 100_000, false), false, 'Orison floats at 79 to 88 km');
  assert.equal(highUp('crusader', 125_000, false), true);
});

test('the background is the last to get words, is not counted with people, and waits in view', () => {
  const m = (key: string, kind: CompassMarker['kind'], bearing: number, distance: number): CompassMarker => ({ key, label: key, kind, bearing, distance });
  const placed = place(0, [m('Hurston', 'planet', 0, 10), m('Test_Ava', 'party', 0, 20), m('Crusader', 'planet', 170, 5)]);
  assert.deepEqual(placed.map((p) => [p.name, p.more]), [['Test_Ava', undefined]]);
  const two = place(0, [m('Hurston', 'planet', 30, 10), m('Arial', 'moon', 30, 20)]);
  assert.deepEqual(two.map((p) => p.name), ['Hurston +1']);
});

test('a count added to a named mark never runs its words into the next ones', () => {
  const marks: CompassMarker[] = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Test_Somebody_${i}`, kind: 'party', bearing: (i * 37) % 100 - 50 + 360, distance: 1000 * (i + 1) }));
  const named = place(0, marks).filter((p) => p.row >= 0);
  // the same estimate of a box the words are placed by
  const box = (p: (typeof named)[number]) => { const w = (p.name.length + p.text.length + 1) * 6.4 + 14; const l = Math.max(0, Math.min(520 - w, p.x * 520 - w / 2)); return [l, l + w]; };
  assert.ok(named.some((p) => p.more), 'some are counted');
  for (const a of named) for (const b of named) if (a !== b && a.row === b.row) assert.ok(box(a)[1]! <= box(b)[0]! || box(a)[0]! >= box(b)[1]!, `${a.name} / ${b.name}`);
});
