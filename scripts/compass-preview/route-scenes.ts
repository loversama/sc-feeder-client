/** The route box across a jump, made-up places, worked out by the app's own code (shots.mjs, as scenes.mjs). */
import { RouteRun, type Route, type RouteInput, type RouteSpot } from '../../shared/location/route';
import { bodyById, pointOf } from '../../shared/location/geo';
import { boxState } from '../../shared/location/route-words';

const T = Date.UTC(2026, 11, 27, 18);
const moon = bodyById('daymar')!;
const body: RouteSpot = { name: 'Test Moon', system: 'stanton', place: 'daymar', space: moon.centre };
const site: RouteSpot = { name: "Tester's Main Site", system: 'stanton', body: 'daymar', lat: 10, lon: 20 };
const route: Route = {
  v: 1, id: 'test-route-jump', rev: 1, target: { ...site, kind: 'place' },
  steps: [{ kind: 'quantum', say: 'Quantum to Test Moon', to: body, match: ['Test Moon'] }, { kind: 'ground', say: "Head to Tester's Main Site", to: site }],
};
const before: NonNullable<RouteInput['me']> = { system: 'stanton', bodyId: null, lat: 0, lon: 0, height: 0, point: { x: moon.centre.x + 776_000, y: moon.centre.y, z: moon.centre.z }, error: 30, estimate: false, fixAt: T - 60_000 };
const near = { ...before, bodyId: 'daymar', lat: 10, lon: 17, point: pointOf(moon, { lat: 10, lon: 17, height: 0 }, T), fixAt: T + 1000 };
const input = (ms: number, o: Partial<RouteInput> = {}): RouteInput => ({ now: T + ms, telemetry: true, system: 'stanton', path: [], jump: { phase: 'idle', distance: null, eta: null }, me: null, speed: 0, auto: '', why: '', ...o });
const arrived = { phase: 'idle' as const, distance: 0, eta: null, trip: { stage: 'arrived', target: { id: '', name: 'Test Moon' } } };

/** The box after these moments, the last one shown. */
function after(...moments: RouteInput[]) {
  return headed(null, ...moments);
}
function headed(heading: number | null, ...moments: RouteInput[]) {
  return keyed(heading, 'Insert', ...moments);
}
function keyed(heading: number | null, updateKey: string, ...moments: RouteInput[]) {
  const run = new RouteRun(route, T);
  let box;
  for (const i of moments) {
    run.advance(i);
    box = boxState(run.view(i), heading, 'Insert', updateKey);
  }
  return { compass: heading === null ? null : { heading, markers: [], more: 0 }, route: box! };
}
const aim = input(0, { me: before });
const jump = input(100, { jump: { phase: 'travelling', distance: 776_000, eta: 20 } });
const end = input(1000, { jump: arrived });

export const SCENES = [
  { title: 'Before the jump', ...after(aim) },
  { title: 'Just arrived, position on its way', ...after(aim, jump, end) },
  { title: 'After 20 s: keys', ...after(aim, jump, end, input(22_000, { why: 'keys in use' })) },
  { title: 'After 20 s: clipboard', ...after(aim, jump, end, input(22_000, { why: 'the clipboard holds something that could not be put back' })) },
  { title: 'Automatic switched off', ...after(aim, jump, input(1000, { jump: arrived, auto: undefined })) },
  { title: 'Broken off', ...after(aim, jump, input(1000, { jump: { ...arrived, trip: { stage: 'interrupted', target: null } } })) },
  { title: 'Reading there, flying', ...headed(60, aim, jump, end, input(3000, { me: near, speed: 300 })) },
  { title: 'Reading there, on foot', ...after(aim, jump, end, input(3000, { me: near, foot: true })) },
  { title: 'On foot, no key set', ...keyed(null, '', aim, jump, end, input(3000, { me: near, foot: true })) },
  { title: 'Landed, try not answered', ...headed(60, aim, jump, end, input(3000, { me: near }), input(4000, { me: near, landed: true, silent: true })) },
];
