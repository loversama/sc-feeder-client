import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import type { Trip } from '../../shared/telemetry/trip';
import { flightCells, flightMode, gearOut, modeTitle, quantumState } from '../../src/telemetry/widgets/flight-format';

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

test('cells: what the game does not send is not a zero; VTOL and lights only when reported', () => {
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  assert.deepEqual(read(bare), { Altitude: '—', Climb: '—', Heading: '—', Gear: '—' });
  const s = ship({ lights_enabled: true, flight: { instruments: { radar_altitude: 41_200, vertical_speed_indicator: -12, heading: 47 }, state: { gear: 'DEPLOYMENT_STATE_RETRACTED', vtol: 'DEPLOYMENT_STATE_RETRACTED' } } });
  assert.deepEqual(read(s), { Altitude: '41.2 km', Climb: '-12 m/s', Heading: '47° NE', Gear: 'Up', VTOL: 'Off' });
  // the height is the big reading then
  assert.deepEqual(Object.keys(read(s, { split: true, ground: true })), ['Climb', 'Heading', 'Gear', 'VTOL', 'Lights']);
});
