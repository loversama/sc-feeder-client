import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShip, type Obj } from '../../shared/telemetry/live-model';
import { cabinRows, cmRows, gunRows, headline, lampRows, systemRows, tankRows } from '../../shared/telemetry/systems';

const OK = 'ANNUNCIATOR_STATE_NOMINAL';
const ALL = Object.fromEntries(['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].map((k) => [k, OK]));
const ship = (v: Obj = {}) => buildShip({ class_name: 'RSI_Constellation_Andromeda', ...v }, undefined);

test('ten lamps, always in the same order, whatever the game sends', () => {
  const order = 'PWR WPN THR SHLD COOL QDRV RADR PROX HIT MISL';
  assert.equal(lampRows(null).map((l) => l.short).join(' '), order);
  assert.equal(lampRows(ship({ annunciators: { hit: OK } })).map((l) => l.short).join(' '), order);
  assert.ok(lampRows(ship({ annunciators: ALL })).every((l) => l.word === 'OK' && l.icon));
});

test('no lamps from the game is not "OK" and not "Off"', () => {
  const rows = lampRows(ship());
  assert.ok(rows.every((l) => l.level === 'unknown' && l.word === '—'));
  assert.equal(headline(rows, []), null);
});

test('the header says the worst thing, as a fact', () => {
  const rows = lampRows(ship({ annunciators: { ...ALL, wpn: 'ANNUNCIATOR_STATE_MINOR_ON', shld: 'ANNUNCIATOR_STATE_MAJOR_ON', hit: 'ANNUNCIATOR_STATE_MAJOR_ON' } }));
  assert.deepEqual(headline(rows, [{ title: 'Rear shield down', level: 'bad' }]), { text: 'Rear shield down', level: 'bad' });
  assert.deepEqual(headline(rows, []), { text: 'Taking hits', level: 'bad' });
  // a lit red lamp beats a lesser problem
  assert.deepEqual(headline(rows, [{ title: 'Hull damaged', level: 'warn' }]), { text: 'Taking hits', level: 'bad' });
  const amber = lampRows(ship({ annunciators: { ...ALL, wpn: 'ANNUNCIATOR_STATE_MINOR_ON' } }));
  assert.deepEqual(headline(amber, []), { text: 'Weapons caution', level: 'warn' });
  assert.deepEqual(headline(lampRows(ship({ annunciators: ALL })), []), { text: 'All clear', level: 'ok' });
});

test('eight systems in fixed places; what is not sent is not "off"', () => {
  const names = systemRows(null).map((s) => s.name);
  assert.deepEqual(names, ['Power plant', 'Engines', 'Weapons', 'Shield generators', 'Shield emitters', 'Coolers', 'Life support', 'Sensors']);
  assert.ok(systemRows(ship()).every((s) => s.on === null));
  const rows = systemRows(ship({ power: { powerplants: true, engines: false, weapons: true, shield_generators: true, coolers: true, life_support: true, sensors: true } }));
  assert.deepEqual(rows.map((s) => s.on), [true, false, true, true, null, true, true, true]);
  assert.equal(systemRows(ship({ power: { gravity_generators: true } })).at(-1)!.name, 'Gravity');
});

test('gear, lights and doors', () => {
  const values = (v: Obj) => cabinRows(ship(v)).map((c) => c.value);
  assert.deepEqual(values({}), ['—', '—', '—']);
  assert.deepEqual(values({
    power: { powerplants: true }, lights_enabled: true,
    flight: { state: { gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' } },
    doors: { open_state: 'DOOR_OPEN_STATE_CLOSED', lock_state: 'DOOR_LOCK_STATE_UNLOCKED' },
  }), ['Up', 'On', 'Closed, unlocked']);
  assert.deepEqual(values({ power: { powerplants: true }, doors: { open_state: 'DOOR_OPEN_STATE_OPENED' } }), ['—', 'Off', 'Open']);
  assert.equal(cabinRows(null).map((c) => c.value).join(''), '———');
});

test('one row per gun type; mixed states are counted', () => {
  const s = buildShip({}, { weapons: [
    { name: 'KLWE_LaserRepeater_S3', ready_to_fire: true }, { name: 'KLWE_LaserRepeater_S3', ready_to_fire: true }, { name: 'KLWE_LaserRepeater_S3' },
    { name: 'BEHR_LaserCannon_S2', is_powered: true },
  ] });
  const rows = gunRows(s);
  assert.deepEqual(rows.map((r) => [r.count, r.text, r.state]), [[3, '2 of 3 ready', 'part'], [1, 'Powered', 'powered']]);
  assert.deepEqual(gunRows(null), []);
});

test('countermeasures: not reported is a dash, none left says so', () => {
  assert.deepEqual(cmRows(ship()).map((c) => c.value), ['—', '—']);
  const s = buildShip({}, { countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 4 }, { type: 'COUNTERMEASURE_TYPE_NOISE' }] });
  assert.deepEqual(cmRows(s).map((c) => [c.value, c.level]), [['4', 'warn'], ['Empty', 'bad']]);
});

test('a tank the game does not report is not an empty one', () => {
  assert.deepEqual(tankRows(ship()).map((t) => [t.pct, t.level]), [[null, ''], [null, ''], [null, '']]);
  const s = ship({ flight: { instruments: { hydrogen_fuel: 0.05, quantum_fuel: 0.9, boost: { reserves: 0.05 } } } });
  assert.deepEqual(tankRows(s).map((t) => t.pct), [5, 90, 5]);
  assert.deepEqual(tankRows(s).map((t) => t.level), ['bad', '', 'warn']);
});
