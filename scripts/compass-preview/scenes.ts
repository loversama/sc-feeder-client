/** Made-up scenes for the compass pictures, worked out by the app's own code. */
import { compassState, type OtherPosition } from '../../electron/modules/location/compass-state';
import { boxState } from '../../shared/location/route-words';
import type { LivePosition } from '../../shared/location/carry';
import { step, bodyById, pointOf } from '../../shared/location/geo';

const NOW = Date.UTC(2026, 11, 27, 17);
const radius = bodyById('daymar')!.radius;
const me: LivePosition = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 0, lon: 0, height: 100, estimate: false, error: 30, fixAt: NOW, near: null };
const at = (name: string, heading: number, metres: number, x: Partial<OtherPosition> = {}): OtherPosition => ({
  key: name, name, kind: 'party', system: 'stanton', bodyId: 'daymar', ...step(me, heading, metres, radius), height: 100, estimate: false, stale: false, ...x,
});
const far = (name: string, x: Partial<OtherPosition> = {}) => at(name, 0, 0, { bodyId: 'hurston', lat: 10, lon: 20, ...x });

const six = [at('Test_Bo', 52, 12_000), at('Test_Ava', 90, 850, { estimate: true }), at('Test_Cy', 128, 41_000), at('Test_Dee', 70, 3_400, { stale: true }), at('Test_Longname_Example_Pilot', 108, 7_200), at('Test_Eli', 260, 22_000, { kind: 'org' })];
const crowd = [at('Test_Ava', 89, 900), at('Test_Bo', 91, 1400), at('Test_Cy', 95, 2500), at('Test_Dee', 99, 5200), at('Test_Eli', 103, 9000, { kind: 'org' }), at('Test_Fay', 250, 400)];
const twelve = [...six, at('Test_Fay', 33, 61_000), far('Test_Gil'), far('Test_Hana', { estimate: true }), far('Test_Ivo', { kind: 'org' }), at('Test_Jun', 300, 900, { kind: 'org' }), far('Test_Kai', { kind: 'org', stale: true })];

const strip = (others: OtherPosition[], near = false) => compassState({ strip: 'nose', heading: 90 }, near ? { ...me, near: { id: 'x', name: 'Test Outpost North', distance: 14_000, bearing: 60 } } : me, null, others, NOW);
const list = (others: OtherPosition[]) => compassState({ strip: 'none', heading: 0 }, me, null, others, NOW);
const route = (heading: number | null) =>
  boxState({
    id: 'r', stage: 'go', step: 1, of: 3, kind: 'ground', say: '', target: 'Test Outpost', targetPlace: 'Daymar', to: 'Test Outpost', toSystem: 'stanton', from: 'stanton',
    distance: 48_200, bearing: 100, targetBearing: 100, rise: null, seconds: 240, needsReading: false, spool: 0, confirm: false,
  }, heading, 'Insert');

const space = (name: string, metres: number, x: Partial<OtherPosition> = {}): OtherPosition => at(name, 0, 0, { bodyId: null, space: { x: metres, y: 0, z: 0 }, ...x });
const mine: LivePosition = { ...me, bodyId: null, bodyName: '', estimate: true };
const inSpace = compassState({ strip: 'none', heading: 0 }, mine, { x: 0, y: 0, z: 0 }, [space('Test_Ava', 4_200), space('Test_Bo', 180_000, { estimate: true }), far('Test_Cy')], NOW);
// on foot: the ground you stand on is known, a direction is not
const onFoot = list([at('Test_Ava', 0, 40), at('Test_Bo', 90, 650), at('Test_Cy', 180, 2_100, { stale: true }), at('Test_Dee', 270, 9_000), at('Test_Eli', 45, 15_000), at('Test_Fay', 10, 30_000)]);

export const SCENES = [
  { title: 'Strip: two on the same planet, one on another', compass: strip([six[0], at('Test_Ava', 90, 850, { estimate: true }), space('Test_Cy', 0, { space: pointOf(bodyById('daymar')!, { ...step(me, 122, (radius * Math.PI) / 2, radius), height: 5e8 }, NOW) })]), route: null },
  { title: 'Strip: 6 people (estimated, old, from an org)', compass: strip(six, true), route: null },
  { title: 'Strip: 12 people', compass: strip(twelve), route: null },
  { title: 'Strip: crowded in one direction', compass: strip(crowd), route: null },
  { title: 'List in open space', compass: inSpace, route: null },
  { title: 'List on foot, 6 people', compass: onFoot, route: null },
  { title: 'Strip with a route', compass: strip(six.slice(0, 3)), route: route(90) },
  { title: 'List under the route box', compass: list(six.slice(0, 3)), route: route(null) },
];
