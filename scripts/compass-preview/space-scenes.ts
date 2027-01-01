/** Made-up scenes of the compass in open space, worked out by the app's own code. */
import { aimBox, SpaceMarks, SpaceView } from '../../electron/modules/location/compass-space';
import type { OtherPosition } from '../../electron/modules/location/compass-state';
import { boxState } from '../../shared/location/route-words';
import type { LivePosition } from '../../shared/location/carry';
import { rad, type Vec } from '../../shared/location/geo';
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
const places = [{ id: 'a', name: 'Test Station', at: at(FIXED, -8, -20, 4e9) }, { id: 'b', name: 'Test Moon', at: at(FIXED, 22, 4, 9e9) }, { id: 'c', name: 'Test Gateway', at: at(FIXED, 130, 2, 2e10), rough: true }];

const step = (heading: number | null) => boxState({
  id: 'r', stage: 'set', step: 0, of: 2, kind: 'quantum', say: 'Quantum to Test Station', target: 'Test Station', targetPlace: '', to: 'Test Station', toSystem: 'stanton', from: '',
  distance: 3.2e9, bearing: null, targetBearing: null, rise: null, seconds: null, needsReading: false, spool: 0, confirm: false,
}, heading, 'Insert');

type Look = { cam: [number, number, number] | null; course?: Vec | null; route?: boolean; places?: boolean };
export function message({ cam, course = null, route, places: near }: Look, view = new SpaceView(), marks = new SpaceMarks(), now = 0) {
  const d = view.next(cam, course, AT, now)!;
  const compass = marks.next(d, me, AT, others, [], [], now, near ? places : []);
  return { compass, route: route ? aimBox(step(null), d, AT, target, undefined).route : null };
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
