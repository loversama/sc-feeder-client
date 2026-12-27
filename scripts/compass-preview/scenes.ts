/** Made-up scenes for the compass pictures, worked out by the app's own code. */
import { compassState, type OtherPosition } from '../../electron/modules/location/compass-state';
import { boxState } from '../../shared/location/route-words';
import type { LivePosition } from '../../shared/location/carry';
import { step, bodyById } from '../../shared/location/geo';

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

const strip = (others: OtherPosition[], near = false) => compassState(90, near ? { ...me, near: { id: 'x', name: 'Test Outpost North', distance: 14_000, bearing: 60 } } : me, null, others, NOW);
const list = (others: OtherPosition[]) => compassState(null, me, null, others, NOW);
const route = (heading: number | null) =>
  boxState({
    id: 'r', stage: 'go', step: 1, of: 3, kind: 'ground', say: '', target: 'Test Outpost', targetPlace: 'Daymar', to: 'Test Outpost', toSystem: 'stanton', from: 'stanton',
    distance: 48_200, bearing: 100, targetBearing: 100, rise: null, seconds: 240, needsReading: false, spool: 0, confirm: false,
  }, heading, 'Insert');

export const SCENES = [
  { title: 'Near a planet, nobody', compass: strip([], true), route: null },
  { title: 'Near a planet, 1 person', compass: strip([six[0]], true), route: null },
  { title: 'Near a planet, 6 people (one estimated, one old, one from an org)', compass: strip(six, true), route: null },
  { title: 'Near a planet, 12 people (some on another planet)', compass: strip(twelve), route: null },
  { title: 'Crowded in one direction', compass: strip(crowd), route: null },
  { title: 'With a route', compass: strip(six.slice(0, 3)), route: route(90) },
  { title: 'No compass (space, on foot), 1 person', compass: list([six[0]]), route: null },
  { title: 'No compass, 6 people', compass: list(six), route: null },
  { title: 'No compass, 12 people, some on another planet', compass: list(twelve), route: null },
  { title: 'No compass, with a route', compass: list(six.slice(0, 3)), route: route(null) },
];
