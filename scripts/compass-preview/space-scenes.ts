/** Made-up scenes of the compass in open space, worked out by the app's own code. */
import { aimBox, skyMarks, SpaceMarks, SpaceView } from '../../electron/modules/location/compass-space';
import { compassState, type OtherPosition } from '../../electron/modules/location/compass-state';
import { boxState } from '../../shared/location/route-words';
import type { LivePosition } from '../../shared/location/carry';
import { bodyById, pointOf, rad, step as walk, type Vec } from '../../shared/location/geo';
import { defaultPlaces, nearPlanet, placesFrom, planetOf, spacePlaces } from '../../shared/location/space-places';
import { basisOf, type Basis } from '../../shared/location/space';

/** Out between the planets, the star 14 Gm away toward +y. */
const AT: Vec = { x: 0, y: -14e9, z: 2e6 };
const me: LivePosition = { system: 'stanton', bodyId: null, bodyName: '', lat: 0, lon: 0, height: 0, estimate: false, error: 30, fixAt: 0, near: null };

/** A point `metres` away, `az` to the right of and `el` above the view. */
function at(view: Basis, az: number, el: number, metres: number): Vec {
  const r = Math.cos(rad(el)) * Math.sin(rad(az)), f = Math.cos(rad(el)) * Math.cos(rad(az)), u = Math.sin(rad(el));
  const out = (k: 'x' | 'y' | 'z') => AT[k] + metres * (r * view.right[k] + f * view.forward[k] + u * view.up[k]);
  return { x: out('x'), y: out('y'), z: out('z') };
}
const friend = (name: string, space: Vec, x: Partial<OtherPosition> = {}): OtherPosition => ({
  key: name, name, kind: 'party', system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, space, estimate: false, stale: false, ...x,
});

/** The view that shows `number` in the middle, level; `roll` turns about it. */
const camera = (number: number, roll = 0): [number, number, number] => [0, roll, -number];

/** Stays put while the view turns. */
const FIXED = basisOf(camera(25));
const others = [friend('Test_Ava', at(FIXED, -34, 24, 4_200)), friend('Test_Bo', at(FIXED, 158, -6, 18_400)), friend('Test_Cy', at(FIXED, 41, -3, 2_150_000), { kind: 'org' })];
const target = at(FIXED, 7, 2, 3.2e9);

/** Made-up places. */
const station = (id: string, name: string, place: Vec) => ({ id, name, kind: 'station' as const, at: place, blur: 2000 });
const places = [station('a', 'Test Station', at(FIXED, -8, -20, 4e9)), station('b', 'Test Depot', at(FIXED, 22, 4, 9e9)), station('c', 'Test Harbour', at(FIXED, 130, 2, 2e10))];

const routeStep = (heading: number | null) => boxState({
  id: 'r', stage: 'set', step: 0, of: 2, kind: 'quantum', say: 'Quantum to Test Station', target: 'Test Station', targetPlace: '', to: 'Test Station', toSystem: 'stanton', from: '',
  distance: 3.2e9, bearing: null, targetBearing: null, rise: null, seconds: null, needsReading: false, spool: 0, confirm: false,
}, heading, 'Insert');

type Look = { cam: [number, number, number] | null; course?: Vec | null; route?: boolean; places?: boolean };
export function message({ cam, course = null, route, places: near }: Look, view = new SpaceView(), marks = new SpaceMarks(), now = 0) {
  const d = view.next(cam, course, AT, now)!;
  const compass = marks.next(d, me, AT, others, [], [], now, near ? places : []);
  return { compass, route: route ? aimBox(routeStep(null), d, AT, target, undefined).route : null };
}

const forward = (number: number) => basisOf(camera(number)).forward;

export const SCENES = [
  { title: 'Route ahead, a friend left and above, one behind, the sun', ...message({ cam: camera(25), route: true }) },
  { title: 'Strip alone', ...message({ cam: camera(25) }) },
  { title: 'Route behind', ...message({ cam: camera(215), route: true }) },
  { title: 'Upside down: numbers run the other way', ...message({ cam: camera(25, 180) }) },
  { title: 'On its side: no numbers beside the middle', ...message({ cam: camera(25, 90) }) },
  { title: 'No display text: the course, as an estimate', ...message({ cam: null, course: forward(25) }) },
  { title: 'Nearest places too (grey)', ...message({ cam: camera(25), places: true }) },
  { title: 'No direction: names and distances', compass: new SpaceMarks().next(null, me, AT, others, [], [], 0, places), route: null },
];

/** Turning once round to the right, looks a tenth of a second apart, the camera read 4 times a second in whole degrees. */
export function film(route: boolean) {
  const view = new SpaceView(), marks = new SpaceMarks();
  const out = [];
  for (let i = 0; i <= 140; i++) {
    const read = Math.floor(i / 2.5) * 250;
    // a second of rest, twelve to turn once round, then rest
    const turned = Math.max(0, Math.min(360, ((read - 1000) / 12_000) * 360));
    out.push(message({ cam: camera(Math.round(25 + turned) % 360), route }, view, marks, i * 100));
  }
  return out;
}

// --- what is in the sky, with the real places of the three systems and made-up people and marks ---

const beside = (id: string, x: number, y: number, z = 0): Vec => {
  const c = bodyById(id)!.centre;
  return { x: c.x + x, y: c.y + y, z: c.z + z };
};
/** The camera level, turned to `to`, then `right` degrees further. */
const facing = (from: Vec, to: Vec, right = 0): [number, number, number] => [0, 0, (Math.atan2(-(to.x - from.x), to.y - from.y) * 180) / Math.PI - right];
/** A point `metres` from `from`, `az` right of and `el` above what the camera shows. */
const off = (from: Vec, cam: [number, number, number], az: number, el: number, metres: number): Vec => {
  const v = basisOf(cam), r = Math.cos(rad(el)) * Math.sin(rad(az)), f = Math.cos(rad(el)) * Math.cos(rad(az)), u = Math.sin(rad(el));
  const out = (k: 'x' | 'y' | 'z') => from[k] + metres * (r * v.right[k] + f * v.forward[k] + u * v.up[k]);
  return { x: out('x'), y: out('y'), z: out('z') };
};
const left = (name: string, space: Vec) => ({ key: name, name, system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, space });

/** Out in space at `point`: the defaults for there, the three nearest stations, and what else is given. */
function out(point: Vec, cam: [number, number, number], people: OtherPosition[] = [], marks: ReturnType<typeof left>[] = [], count = 3) {
  const pilot: LivePosition = { ...me };
  const all = spacePlaces('stanton', 0);
  const sky = defaultPlaces(all, nearPlanet(all, point, null));
  const near = placesFrom(point, all.filter((p) => p.kind === 'station')).slice(0, count);
  const d = new SpaceView().next(cam, null, point, 0)!;
  return { compass: new SpaceMarks().next(d, pilot, point, people, [], marks, 0, near, sky), route: null };
}

/** On or over a planet or moon, turned to `heading`. */
function down(on: LivePosition, heading: number | null, people: OtherPosition[], marks: Parameters<typeof compassState>[7] = [], high = false) {
  const point = pointOf(bodyById(on.bodyId!)!, on, 0);
  const all = spacePlaces('stanton', 0);
  const sky = high ? skyMarks(on, point, defaultPlaces(all, planetOf(on.bodyId!), on.bodyId), 0) : [];
  // unless a heading is given: the one with the most moons before it
  const moons = sky.filter((m) => m.kind === 'moon');
  const seen = (h: number) => moons.filter((m) => Math.abs(((m.bearing - h + 540) % 360) - 180) < 50).length;
  const turned = heading ?? Array.from({ length: 72 }, (_, i) => i * 5).reduce((a, b) => (seen(b) > seen(a) ? b : a), 0);
  return { compass: compassState({ strip: 'nose', heading: Math.round(turned * 10) / 10 }, on, point, people, 0, [], marks, [], sky), route: null };
}

const ground: LivePosition = { ...me, bodyId: 'daymar', bodyName: 'Daymar', height: 100 };
const radius = bodyById('daymar')!.radius;
const walker = (name: string, heading: number, metres: number, kind: 'party' | 'org' = 'party'): OtherPosition => friend(name, undefined as unknown as Vec, { kind, space: undefined, bodyId: 'daymar', ...walk(ground, heading, metres, radius), height: 100 });
const pin = (name: string, heading: number, metres: number) => ({ key: name, name, system: 'stanton', bodyId: 'daymar', space: undefined, ...walk(ground, heading, metres, radius), height: 100 });

const OPEN: Vec = { x: 2e9, y: -6e10, z: 1e8 };
const toStar = facing(OPEN, { x: 0, y: 0, z: 0 });
const NEAR_HURSTON = beside('hurston', -1.5e8, -1.2e8, 2e6);
const BY_DAYMAR = beside('daymar', 1.5e6, 1e6, 2e5);
const spaceCam = facing(AT, { x: 0, y: 0, z: 0 }, 20);
const spaceMarks = [left('Salvage wreck', off(AT, spaceCam, -30, 5, 3e7)), left('Meeting point', off(AT, spaceCam, 12, -18, 4e9)), left('Quiet rock', off(AT, spaceCam, 44, 2, 2.4e10)), left('You died here', off(AT, spaceCam, -52, 0, 6e5))];

const party4 = [[-48, 10, 3e4], [-16, -4, 8e5], [21, 22, 5e6], [50, 0, 9e7]].map(([az, el, m], i) => friend(['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee'][i]!, off(AT, spaceCam, az!, el!, m!)));
const org12 = [-55, -40, -31, -24, -9, -2, 7, 14, 29, 36, 43, 57].map((az, i) => friend(`Test_Org${i + 1}`, off(AT, spaceCam, az, (i % 3) * 9 - 9, (i + 1) * 4e5), { kind: 'org' }));
const marks8 = [-44, -20, -5, 4, 17, 33, 47, 55].map((az, i) => left(`Test mark ${i + 1}`, off(AT, spaceCam, az, (i % 2) * 20 - 10, (i + 1) * 7e5)));

export const SKY = [
  { title: 'On a moon: party, org and map markers', ...down(ground, 90, [walker('Test_Ava', 74, 900), walker('Test_Bo', 133, 12_000), walker('Test_Ola', 52, 3_000, 'org'), walker('Test_Pia', 100, 41_000, 'org')], [pin('Cave entrance', 90, 2_400), pin('Your ship', 118, 300), pin('Cargo drop', 262, 5_000)]) },
  { title: 'Out in space: markers left in space', ...out(AT, spaceCam, [party4[1]!], spaceMarks, 0) },
  { title: 'Crowded: 4 party, 12 org, 8 markers', ...out(AT, spaceCam, [...party4, ...org12], marks8) },
  { title: 'Far from any planet: the planets and jump gates', ...out(OPEN, toStar, [], [], 0) },
  { title: 'Near Hurston: it, its four moons, the gates', ...out(NEAR_HURSTON, facing(NEAR_HURSTON, bodyById('hurston')!.centre)) },
  { title: 'High over microTech: N, E, S, W and the moons', ...down({ ...me, bodyId: 'microtech', bodyName: 'microTech', lat: 22, lon: 160, height: 80_000 }, null, [], [], true) },
  { title: 'Near the moon Daymar: Crusader and the sister moons', ...out(BY_DAYMAR, facing(BY_DAYMAR, bodyById('crusader')!.centre, 10)) },
  { title: 'Almost at a gate: its distance, no direction', ...out(off(spacePlaces('stanton', 0).find((p) => p.id === 'stanton-pyro-gateway')!.at, [0, 0, 0], 180, 0, 6e5), facing({ x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 0 }), [], [], 1) },
];
