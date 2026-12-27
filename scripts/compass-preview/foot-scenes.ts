/** The compass in the ship and on foot, made-up places, worked out by the app's own code (shots.mjs, as scenes.mjs). */
import { compassState, Heading, type OtherPosition, type Reading } from '../../electron/modules/location/compass-state';
import { boxState } from '../../shared/location/route-words';
import type { LivePosition } from '../../shared/location/carry';
import { bodyById, step } from '../../shared/location/geo';

const NOW = Date.UTC(2026, 11, 27, 19);
const radius = bodyById('daymar')!.radius;
const me: LivePosition = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 0, lon: 0, height: 100, estimate: false, error: 30, fixAt: NOW, near: { id: 'x', name: "Tester's Main Site", distance: 290, bearing: 225 } };
const at = (name: string, heading: number, metres: number): OtherPosition => ({ key: name, name, kind: 'party', system: 'stanton', bodyId: 'daymar', ...step(me, heading, metres, radius), height: 100, estimate: false, stale: false });
const goal = (key: string, name: string, heading: number, metres: number, more = 0) => ({ key, name, action: null, system: 'stanton', bodyId: 'daymar', ...step(me, heading, metres, radius), height: 100, more });
const goals = [goal('a', 'Recover the lost cargo from the Test Ridge outpost', 172, 5_600), goal('b', 'Test Delivery', 122, 900, 2)];
const party = [at('Test_Ava', 150, 120), at('Test_Bo', 100, 2_400)];
const reading = (ms: number, heading: number, metres: number): Reading => ({ at: NOW + ms, bodyId: 'daymar', ...step({ lat: 0, lon: 0 }, heading, metres, radius) });

const ship = (h: Heading) => h.next({ aboard: true, nose: 148, reading: null, now: NOW });
const foot = (h: Heading, ms: number, r: Reading | null = null) => h.next({ aboard: false, nose: null, reading: r, now: NOW + ms });
const inShip = () => ship(new Heading());
const gotOut = () => {
  const h = new Heading();
  ship(h);
  return foot(h, 2000);
};
const walking = () => {
  const h = new Heading();
  foot(h, 0, reading(0, 0, 0));
  return foot(h, 30_000, reading(30_000, 130, 40));
};
const standing = () => {
  const h = new Heading();
  foot(h, 0, reading(0, 0, 0));
  foot(h, 30_000, reading(30_000, 130, 40));
  return foot(h, 90_000, reading(90_000, 130, 41));
};
const flying = () => {
  const h = new Heading();
  h.next({ aboard: true, nose: 148, reading: null, now: NOW, moving: true, vehicle: true });
  return h.next({ aboard: false, nose: null, reading: null, now: NOW + 2000, vehicle: true });
};
const space = () => ({ strip: 'none' as const, heading: 0 });
const inSpace: LivePosition = { ...me, bodyId: null, bodyName: '', near: null, estimate: true };
const spaceParty: OtherPosition[] = [{ ...party[0], bodyId: null, space: { x: 4200, y: 0, z: 0 } }, { ...party[1], bodyId: null, space: { x: 0, y: 180_000, z: 0 } }];

const route = (heading: number | null, onFoot: boolean, ground = true) =>
  boxState({
    id: 'r', stage: 'go', step: 1, of: 2, kind: ground ? 'ground' : 'quantum', say: 'Quantum to Test Moon', target: "Tester's Main Site", targetPlace: 'Daymar', to: ground ? "Tester's Main Site" : 'Test Moon', toSystem: 'stanton', from: 'stanton',
    distance: ground ? 2_900 : 776_000, bearing: ground ? 225 : null, targetBearing: null, rise: null, seconds: null, needsReading: false, spool: 0, confirm: false, ...(onFoot ? { foot: true } : {}),
  }, heading, 'Insert');

const scene = (title: string, way: () => ReturnType<typeof inShip>, onFoot: boolean, open = false) => {
  const compass = compassState(way(), open ? inSpace : me, open ? { x: 0, y: 0, z: 0 } : null, open ? spaceParty : party, NOW, goals);
  const heading = compass.strip === 'nose' ? compass.heading : null;
  return [
    { title, compass, route: null },
    { title: `${title}, with a route`, compass, route: route(heading, onFoot, !open) },
  ];
};

export const SCENES = [
  ...scene('Ship', inShip, false),
  ...scene('Just got out', gotOut, true),
  ...scene('Walking', walking, true),
  ...scene('Standing 60 s', standing, true),
  ...scene('Walking inside a flying ship', flying, true),
  ...scene('Open space', space, false, true),
];
