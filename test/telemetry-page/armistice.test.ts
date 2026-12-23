import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANNUNCIATORS, buildRow, buildShip, weaponsLocked, ZONE_HOLD_MS, type Live, type Obj } from '../../shared/telemetry/live-model';
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { gunRows, headline, lampRows, systemRows, warningWords } from '../../shared/telemetry/systems';

const all = (state: string) => Object.fromEntries(ANNUNCIATORS.map((k) => [k, `ANNUNCIATOR_STATE_${state}`]));
const vehicle = (ann: Obj): Obj => ({ class_name: 'RSI_Constellation_Andromeda', annunciators: ann, power: { weapons: false } });
const guns: Obj = { weapons: [{ name: 'A', ready_to_fire: false, is_powered: false }, { name: 'B', ready_to_fire: true, is_powered: true }, { name: 'C', is_powered: true }] };
const lamp = (s: ReturnType<typeof buildShip>, key: string) => lampRows(s).find((l) => l.key === key)!;

test('in the zone a lit weapons light reads Locked: faded out of every warning, in its own place', () => {
  for (const state of ['MINOR_ON', 'MAJOR_FLASHING']) {
    const s = buildShip(vehicle({ ...all('NOMINAL'), wpn: `ANNUNCIATOR_STATE_${state}` }), guns, true);
    assert.deepEqual([lamp(s, 'wpn').level, lamp(s, 'wpn').word, lamp(s, 'wpn').blink, lamp(s, 'wpn').title], ['locked', 'Locked', false, 'Weapons: locked in the armistice zone']);
    assert.deepEqual(lampRows(s).map((l) => l.key), [...ANNUNCIATORS]);
    assert.notEqual(lamp(s, 'wpn').icon, lamp(buildShip(vehicle(all('NOMINAL')), guns, true), 'wpn').icon); // a padlock
    assert.deepEqual(s.warnings, []);
    assert.deepEqual(warningWords(lampRows(s), []), []);
    assert.deepEqual(headline(lampRows(s), []), { text: 'All clear', level: 'ok' });
    assert.equal(systemRows(s).find((r) => r.key === 'Weapons')!.on, false); // still off, just no warning
  }
});

test('every other light stays as it is in the zone; a weapons light that is not lit too', () => {
  const lit = vehicle(all('MAJOR_ON'));
  assert.deepEqual(buildShip(lit, undefined, true).lamps.filter((l) => l.key !== 'wpn'), buildShip(lit, undefined).lamps.filter((l) => l.key !== 'wpn'));
  for (const state of ['OFF', 'NOMINAL']) assert.deepEqual(buildShip(vehicle(all(state)), undefined, true).lamps, buildShip(vehicle(all(state)), undefined).lamps);
});

test('guns without power read Locked in the zone; a gun that is on stays as it is', () => {
  const rows = (locked: boolean) => gunRows(buildShip(vehicle({}), guns, locked)).map((g) => [g.name, g.text]);
  assert.deepEqual(rows(true), [['A', 'Locked'], ['B', 'Ready'], ['C', 'Powered']]);
  assert.deepEqual(rows(false), [['A', 'No power'], ['B', 'Ready'], ['C', 'Powered']]);
});

test('leaving the zone: held a moment so a light that clears late does not flash, then it is back', () => {
  assert.equal(weaponsLocked(true, 0, 1_000_000), true);
  assert.equal(weaponsLocked(false, 1_000, 1_000 + ZONE_HOLD_MS - 1), true);
  assert.equal(weaponsLocked(false, 1_000, 1_000 + ZONE_HOLD_MS), false);
  assert.equal(weaponsLocked(false, 0, Date.now()), false);
});

test("the master warning goes by it only for your own row; somebody else's row has no zone and no sign of one", () => {
  const p: Live = { userId: 'x', username: 'X', clientId: '', snapshot: { vehicle: { state: vehicle({ wpn: 'ANNUNCIATOR_STATE_MAJOR_ON' }) }, weapons: guns }, capturedAt: '', receivedAt: new Date(0).toISOString() };
  const theirs = buildRow(p, { now: 0, events: [] });
  const warned = (r: typeof theirs) => r.flags.some((f) => f.label === 'Master warning');
  assert.equal(warned(theirs), true);
  assert.equal(theirs.ship!.lamps.find((l) => l.key === 'wpn')!.level, 'bad');
  assert.equal(theirs.ship!.weapons[0].state, 'off');
  assert.equal(warned(buildRow(p, { now: 0, events: [], locked: true })), false);
});

/** The timeline's own lines, made on this PC: `[seconds, in the zone, lights on]` per frame. */
const lines = (steps: Array<[number, boolean, string[]]>) => {
  let zone = false;
  const state = new TelemetryState({ armistice: () => zone });
  return steps.flatMap(([s, inZone, lit]) => {
    zone = inZone;
    const ann = { ...all('NOMINAL'), ...Object.fromEntries(lit.map((k) => [k, 'ANNUNCIATOR_STATE_MAJOR_ON'])) };
    return state.applyFrame({ vehicle: { state: vehicle(ann) } }, 100_000 + s * 1000).filter((e) => e.type === 'annunciator_warning').map((e) => [s, e.summary]);
  });
};

test('timeline: into the zone with the light on writes nothing more', () => {
  assert.deepEqual(lines([[0, false, []], [1, false, ['wpn']], [2, true, ['wpn']], [3, true, []], [4, true, ['wpn']], [5, true, []], [12, false, []]]), [[1, 'Warning light: WPN']]);
  assert.deepEqual(lines([[0, false, []], [1, false, ['wpn']], [2, true, ['wpn']], [3, false, ['wpn']], [9, false, ['wpn']]]), [[1, 'Warning light: WPN']]);
});

test('timeline: out of the zone with the light on writes the line when the lock ends, once', () => {
  assert.deepEqual(lines([[0, true, []], [1, true, ['wpn']], [2, true, ['wpn']], [3, false, ['wpn']], [5, false, ['wpn']], [6, false, ['wpn']], [7, false, ['wpn']]]), [[6, 'Warning light: WPN']]);
  assert.deepEqual(lines([[0, true, []], [1, true, ['wpn']], [2, true, []], [3, false, []], [9, false, []]]), []);
});

test('timeline: other lights are written in the zone as ever', () => {
  assert.deepEqual(lines([[0, true, []], [1, true, ['thr', 'wpn']]]), [[1, 'Warning light: THR']]);
});
