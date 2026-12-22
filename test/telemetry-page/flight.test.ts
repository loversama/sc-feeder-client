import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import type { Trip } from '../../shared/telemetry/trip';
import { flightCells, flightMode, modeTitle, stepFuel, type FlightMode, type FuelState } from '../../src/telemetry/widgets/flight-format';

const ship = (v: Obj = {}, w?: Obj) => buildShip({ class_name: 'RSI_Constellation_Andromeda', flight: { instruments: { speed: 200 }, state: {} }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, ...v }, w);
const read = (mode: FlightMode, s = ship(), from: number | null = null) =>
  Object.fromEntries(flightCells(mode, s, from).map((c) => [c.name, `${c.value} ${c.unit}`.trim()]));

test('the mode comes from the game; a jump first, then the ground', () => {
  const nav = ship({ master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } });
  assert.equal(flightMode(ship(), null, null), 'scm');
  assert.equal(flightMode(nav, 'ready', { now: 'cruise' }), 'nav');
  assert.equal(flightMode(nav, 'travelling', { now: 'landing' }), 'quantum');
  assert.equal(flightMode(nav, 'arrived', { now: 'jump' }), 'quantum');
  assert.equal(flightMode(ship(), 'none', { now: 'landing' }), 'landing');
  assert.equal(modeTitle('quantum', nav, 'interrupted'), 'Interrupted');
  assert.equal(modeTitle('quantum', nav, 'travelling'), 'In quantum');
  assert.equal(modeTitle('nav', nav, 'ready'), 'NAV');
  assert.equal(modeTitle('landing', ship(), null), 'Landing');
  // landed is not a look of its own: SCM or NAV as the ship is set
  const down = ship({ flight: { state: { is_landed: true } } });
  assert.equal(flightMode(down, null, { now: 'landing' }), 'scm');
  assert.equal(flightMode(ship(), null, { now: 'landing' }), 'landing');
});

test('eight cells in every mode, no name twice', () => {
  for (const m of ['scm', 'nav', 'landing'] as const) assert.equal(Object.keys(read(m)).length, 8, m);
});

test('under a jump: only what the trip does not say, and only what is known', () => {
  const s = ship({ flight: { instruments: { speed: 0, heading: 197, quantum_fuel: 0.6, hydrogen_fuel: 0.8 }, state: {} } });
  assert.deepEqual(read('quantum', s, 0.7 * 100), { Heading: '197° S', 'QT fuel': '60 %', 'Fuel used': '10 %', Hydrogen: '80 %' });
  assert.deepEqual(read('quantum', buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined)), {});
});

test('what the game does not send is not a zero', () => {
  const bare = buildShip({ class_name: 'RSI_Galaxy', flight: { state: {} } }, undefined);
  const scm = read('scm', bare), nav = read('nav', bare);
  for (const k of ['Altitude', 'Climbing', 'Heading', 'Gear', 'Guns ready', 'Decoys', 'Noise', 'Gimbals']) assert.equal(scm[k], '—', k);
  for (const k of ['G-force', 'Boost', 'Hydrogen', 'QT fuel']) assert.equal(nav[k], '—', k);
  assert.equal(read('landing', bare)['VTOL'], '—');
  assert.equal(read('landing', bare)['Speed'], undefined);
});

test('numbers as the panel shows them', () => {
  const s = ship(
    { flight: { instruments: { speed: 214, radar_altitude: 41_200, vertical_speed_indicator: -12, heading: 47 }, state: { gear: 'DEPLOYMENT_STATE_RETRACTED' } } },
    { settings: { gimbals_locked: true }, weapons: [{ name: 'A', ready_to_fire: true }, { name: 'A', is_powered: true }], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 14 }, { type: 'COUNTERMEASURE_TYPE_NOISE' }] },
  );
  assert.deepEqual(read('scm', s), { Altitude: '41.2 km', Sinking: '12 m/s', Heading: '47° NE', Gear: 'Up', 'Guns ready': '1 / 2', Decoys: '14', Noise: '0', Gimbals: 'Locked' });
});

test('fuel used counts from the start of the jump, and only if we saw it', () => {
  const run = (steps: [stage: Trip['stage'], qt: number | null, joined?: boolean][]) =>
    steps.reduce<FuelState | null>((st, [stage, qt, joined]) => stepFuel(st, { stage, qt, joined: !!joined }), null)!.from;
  assert.equal(run([['ready', 61], ['travelling', 60], ['travelling', 55], ['arrived', 52]]), 61);
  assert.equal(run([['travelling', 60, true], ['travelling', 55, true], ['arrived', 52, true]]), null);
  assert.equal(run([['ready', 61], ['travelling', 52], ['arrived', 52], ['cooldown', 52], ['ready', 52], ['travelling', 50]]), 52);
  const s = ship({ flight: { instruments: { quantum_fuel: 0.52 } } });
  assert.equal(read('quantum', s, 61)['Fuel used'], '9 %');
  assert.equal(read('quantum', s, null)['Fuel used'], undefined);
  assert.equal(read('quantum', s, 40)['Fuel used'], undefined, 'refuelled meanwhile');
});
