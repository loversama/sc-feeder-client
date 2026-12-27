import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import type { Trip } from '../../shared/telemetry/trip';
import { stepHighestG, type HighestG } from '../../src/telemetry/widgets/highest-g';
import { assistRows, flightCells, flightMode, gearOut, modeTitle, quantumState } from '../../src/telemetry/widgets/flight-format';

const ship = (v: Obj = {}, w?: Obj) => buildShip({ class_name: 'RSI_Constellation_Andromeda', flight: { instruments: { speed: 200 }, state: {} }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, ...v }, w);
const trip = (t: Partial<Trip>): Trip => ({ stage: 'travelling', origin: null, target: null, charge: 1, progress: 0.5, eta: 108, distance: 2.31e10, speed: 2.1e8, joined: false, since: 0, ...t });
const read = (s = ship(), o = {}) => Object.fromEntries(flightCells(s, o).map((c) => [c.name, `${c.value} ${c.unit}`.trim()]));

test('the mode comes from the game; a jump first, then the gear', () => {
  const nav = ship({ master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } });
  const gear = (g: string, more: object = {}) => ship({ flight: { instruments: { speed: 14 }, state: { gear: `DEPLOYMENT_STATE_${g}`, ...more } } });
  // out from the moment it starts lowering until it is up; on the ground it is not coming in
  assert.deepEqual(['DEPLOYING', 'DEPLOYED', 'RETRACTING', 'RETRACTED'].map((g) => gearOut(gear(g))), [true, true, true, false]);
  assert.equal(gearOut(gear('DEPLOYED', { is_landed: true })), false);
  assert.equal(flightMode(ship(), null, false), 'scm');
  assert.equal(flightMode(nav, 'ready', false), 'nav');
  assert.equal(flightMode(nav, 'travelling', true), 'quantum');
  // after the jump the panel is itself again; the word stands in the switch row
  assert.equal(flightMode(nav, 'arrived', false), 'nav');
  assert.equal(flightMode(nav, 'interrupted', false), 'nav');
  assert.equal(flightMode(ship(), 'none', true), 'landing');
  assert.equal(modeTitle('quantum', null), 'Quantum jump');
  assert.equal(modeTitle('scm', gear('DEPLOYED', { is_landed: true })), '');
  assert.equal(modeTitle('nav', ship({ flight: { instruments: { speed: 200 }, state: {} } })), 'In flight');
  assert.equal(modeTitle('landing', gear('DEPLOYED')), 'In flight');
});

test('the drive in two words, with its hint', () => {
  const drive = { spool: 100, calibration: 42 };
  assert.deepEqual(quantumState(null, drive), { word: 'Quantum idle', hint: 'Switch to NAV mode to plan a jump', lit: false });
  assert.equal(quantumState(null, null).word, 'No quantum drive');
  assert.deepEqual(quantumState(trip({ stage: 'charging' }), drive), { word: 'Calibrating', hint: '42%, hold the nose on the marker', lit: true });
  assert.equal(quantumState(trip({ stage: 'charging' }), { spool: 10, calibration: 0 }).word, 'Spooling');
  assert.equal(quantumState(trip({ stage: 'idle' }), drive).hint, 'Point at one to calibrate');
  assert.equal(quantumState(trip({ stage: 'cooldown' }), drive).hint, 'Ready again in a moment');
  assert.match(quantumState(trip({ stage: 'interrupted', target: { id: 'x', name: 'Sample' }, distance: 5000 }), drive).hint, /^5\.0 km short of Sample$/);
});

test('cells: what the game does not send is not a zero; VTOL only for a ship that has it', () => {
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  assert.deepEqual(read(bare), { Altitude: '—', Climb: '—', Heading: '—', Gear: '—' });
  const s = ship({ lights_enabled: true, flight: { instruments: { radar_altitude: 41_200, vertical_speed_indicator: -12, heading: 47 }, state: { gear: 'DEPLOYMENT_STATE_RETRACTED', vtol: 'DEPLOYMENT_STATE_RETRACTED' } } });
  assert.deepEqual(read(s), { Altitude: '41.2 km', Climb: '-12 m/s', Heading: '47° NE', Gear: 'Up', VTOL: 'Off' });
  // the height is the big reading then
  assert.deepEqual(Object.keys(read(s, { split: true })), ['Climb', 'Heading', 'Gear', 'VTOL']);
});

test('gear and VTOL are words; a number or a dash is not', () => {
  const s = ship({ flight: { instruments: { radar_altitude: 4 }, state: { gear: 'DEPLOYMENT_STATE_DEPLOYED', vtol: 'DEPLOYMENT_STATE_RETRACTED' } } });
  assert.deepEqual(flightCells(s).filter((c) => c.word).map((c) => `${c.name} ${c.value}`), ['Gear Down', 'VTOL Off']);
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  assert.ok(!flightCells(bare).some((c) => c.word));
});

test('Flight assists: Landing is said on Proximity, and keeps its row without it', () => {
  const rows = (...a: [string, 'on' | 'armed' | 'off'][]) => assistRows(a.map(([label, state]) => ({ label, state })));
  const both = rows(['Coupled', 'on'], ['Proximity Assist', 'armed'], ['Proximity Assist Landing', 'off']);
  assert.deepEqual(both.map((r) => r.label), ['Coupled', 'Proximity Assist']);
  assert.equal(both[1].title, 'Proximity Assist: armed. Landing: off');
  const alone = rows(['Proximity Assist Landing', 'armed']);
  assert.deepEqual(alone.map((r) => r.title), ['Proximity Assist Landing: enabled, not acting right now']);
  assert.equal(rows(['Proximity Assist', 'on'])[0].title, 'Proximity Assist');
});

test("the highest g counts from getting in, not the game's own, which stays with the ship", () => {
  let was: HighestG | null = null;
  const at = (key: string | null, g: number | null, games: number | null) => (was = stepHighestG(was, key, g, games))?.highest ?? null;
  // boarding a ship that once crashed
  assert.equal(at('me|a', 1, 1146.8), 1);
  assert.equal(at('me|a', -4.2, 1146.8), 4.2);
  assert.equal(at('me|a', 1, 1146.8), 4.2);
  // a reading without values changes nothing
  assert.equal(at('me|a', null, null), 4.2);
  assert.equal(at('me|a', 1, 1146.8), 4.2);
  // out, and in again
  assert.equal(at(null, null, null), null);
  assert.equal(at('me|a', 1, 1146.8), 1);
  // a new ship: the game's own catches a peak between two readings
  assert.equal(at('me|b', 1, 1), 1);
  assert.equal(at('me|b', 3, 7.3), 7.3);
  assert.equal(at('me|b', 1, 7.3), 7.3);
  // the game counts anew
  assert.equal(at('me|b', 1, 1), 1);
});
