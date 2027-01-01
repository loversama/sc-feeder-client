/** The compass in open space, by hand-computed cases. All numbers are made up; the star is at the origin. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basisOf, basisOfCourse, elText, planeBearing, say, scaleOf, seenFrom, toward } from '../../shared/location/space';
import { forwardOf } from '../../shared/location/hud-view';
import { inSpace, markerFar, ticks } from '../../shared/location/compass';
import { courseOf, EASE_MS, SpaceMarks, SpaceView } from '../../electron/modules/location/compass-space';
import { StripGate, compassFrame } from '../../electron/modules/location/compass-state';
import { placesFrom, spacePlaces } from '../../shared/location/space-places';
import type { LivePosition } from '../../shared/location/carry';
import { wrap180, type Vec } from '../../shared/location/geo';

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
  const none = () => ({ strip: 'none' as const, heading: 0, markers: [{ key: 'x', label: 'x', kind: 'party' as const, bearing: 0, distance: 1 }], more: 0 });
  look(3000, none);
  const held = look(9000, none)!;
  assert.equal(held.strip, 'space');
  assert.equal(held.markers[0]!.label, 'Test_Ava', 'the marks stay where they were seen');
  assert.equal(held.held, true);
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
  const ahead = (id: string, metres: number, off = 0, rough = false) => ({ id, name: id, at: from(Math.sin(off * Math.PI / 180) * metres, Math.cos(off * Math.PI / 180) * metres, 0), rough });
  const seen = placesFrom(AT, [ahead('far', 9e9, 2), ahead('near', 1e9), ahead('aside', 5e9, 40), ahead('here', 900), ahead('close rough', 5e7, 90, true)]);
  assert.deepEqual(seen.map((p) => p.id), ['near', 'aside']);
});

test('with no direction the names and distances are a list, after the people, and a kept spot for a place', () => {
  const marks = new SpaceMarks();
  const people = ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli'].map((n, i) => friend(n, from((i + 1) * 1000, 0, 0)));
  const state = marks.next(null, me, AT, people, [], [], 0, [{ id: 'p', name: 'Test Station', at: from(0, 5e9, 0) }]);
  assert.equal(state.list, true);
  assert.equal(state.strip, 'none');
  assert.deepEqual(state.markers.map((m) => m.label), ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test Station']);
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
