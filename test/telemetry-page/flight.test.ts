import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import type { Trip } from '../../shared/telemetry/trip';
import { flightCells, flightMode, modeTitle, stepFuel, type FlightMode, type FuelState } from '../../src/telemetry/widgets/flight-format';

const ship = (v: Obj = {}, w?: Obj) => buildShip({ class_name: 'RSI_Constellation_Andromeda', flight: { instruments: { speed: 200 }, state: {} }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, ...v }, w);
const trip = (t: Partial<Trip>): Trip => ({ stage: 'travelling', origin: null, target: null, charge: 1, progress: 0.5, eta: 108, distance: 2.31e10, speed: 2.1e8, joined: false, since: 0, ...t });
const read = (mode: FlightMode, s = ship(), t: Trip | null = null, from: number | null = null) =>
  Object.fromEntries(flightCells(mode, s, { trip: t, where: null }, 0, from).map((c) => [c.name, `${c.value} ${c.unit}`.trim()]));

test('the mode comes from the game; a jump first, then the ground', () => {
  const nav = ship({ master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } });
  assert.equal(flightMode(ship(), null, null), 'scm');
  assert.equal(flightMode(nav, 'ready', { now: 'cruise' }), 'nav');
  assert.equal(flightMode(nav, 'travelling', { now: 'landing' }), 'quantum');
  assert.equal(flightMode(nav, 'arrived', { now: 'jump' }), 'quantum');
  assert.equal(flightMode(ship(), 'none', { now: 'landing' }), 'landing');
  assert.equal(modeTitle('quantum', nav, 'interrupted'), 'Interrupted');
  assert.equal(modeTitle('nav', nav, 'ready'), 'NAV');
  assert.equal(modeTitle('landing', ship({ flight: { state: { is_landed: true } } }), null), 'Landed');
});

test('eight cells in every mode, no name twice', () => {
  for (const m of ['scm', 'nav', 'quantum', 'landing'] as const) assert.equal(Object.keys(read(m, ship(), trip({}))).length, 8, m);
});

test('what the game does not send is not a zero', () => {
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  const scm = read('scm', bare), nav = read('nav', bare), q = read('quantum', bare);
  for (const k of ['Altitude', 'Climbing', 'Heading', 'Gear', 'Guns ready', 'Decoys', 'Noise', 'Gimbals']) assert.equal(scm[k], '—', k);
  for (const k of ['G-force', 'Boost', 'Hydrogen', 'QT fuel']) assert.equal(nav[k], '—', k);
  for (const k of ['Distance left', 'Speed', 'There at', 'You are in', 'Fuel used']) assert.equal(q[k], '—', k);
  assert.equal(read('landing', bare)['VTOL'], '—');
});

test('numbers as the panel shows them', () => {
  const s = ship(
    { flight: { instruments: { speed: 214, radar_altitude: 41_200, vertical_speed_indicator: -12, heading: 47 }, state: { gear: 'DEPLOYMENT_STATE_RETRACTED' } } },
    { settings: { gimbals_locked: true }, weapons: [{ name: 'A', ready_to_fire: true }, { name: 'A', is_powered: true }], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 14 }, { type: 'COUNTERMEASURE_TYPE_NOISE' }] },
  );
  assert.deepEqual(read('scm', s), { Altitude: '41.2 km', Sinking: '12 m/s', Heading: '47° NE', Gear: 'Up', 'Guns ready': '1 / 2', Decoys: '14', Noise: '0', Gimbals: 'Locked' });
  const q = read('quantum', s, trip({ stage: 'interrupted', distance: 5000, eta: null, speed: null }));
  assert.equal(q['Short by'], '5.0 km');
  assert.equal(q['There at'], '—');
});

test('fuel used counts from the start of the jump, and only if we saw it', () => {
  const run = (steps: [stage: Trip['stage'], qt: number | null, joined?: boolean][]) =>
    steps.reduce<FuelState | null>((st, [stage, qt, joined]) => stepFuel(st, { stage, qt, joined: !!joined }), null)!.from;
  assert.equal(run([['ready', 61], ['travelling', 60], ['travelling', 55], ['arrived', 52]]), 61);
  assert.equal(run([['travelling', 60, true], ['travelling', 55, true], ['arrived', 52, true]]), null);
  assert.equal(run([['ready', 61], ['travelling', 52], ['arrived', 52], ['cooldown', 52], ['ready', 52], ['travelling', 50]]), 52);
  const s = ship({ flight: { instruments: { quantum_fuel: 0.52 } } });
  assert.equal(read('quantum', s, trip({}), 61)['Fuel used'], '9 %');
  assert.equal(read('quantum', s, trip({}), null)['Fuel used'], '—');
  assert.equal(read('quantum', s, trip({}), 40)['Fuel used'], '—', 'refuelled meanwhile');
});
