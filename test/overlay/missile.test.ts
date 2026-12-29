/** The missile lamp: flashing is an alarm, steady is a short warning and then only a lamp, nothing stays stuck. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOG_LINES_AN_HOUR, missileLamp, missileLog, stepShown, type MissileLamp, type MissileShown } from '../../shared/telemetry/missile';
import { stepSituation, type SituationState } from '../../shared/telemetry/situation';
import { buildShip } from '../../shared/telemetry/live-model';

const A = 'ANNUNCIATOR_STATE_';
const ship = (misl: string, name = 'RSI_Zeus_1234567') => buildShip({ name, class_name: 'RSI_Zeus', annunciators: { misl: A + misl, radr: `${A}NOMINAL` } }, undefined);

/** Seconds and lamp states in, what is said at each look out. */
function watch(looks: [number, string, string?, number?][]) {
  let s: SituationState | null = null;
  return looks.map(([sec, misl, name, ageMs]) => {
    s = stepSituation(s, { at: sec * 1000, ship: ship(misl, name), trip: null, ageMs });
    return [s.problems.find((p) => p.key === 'missile')?.title ?? '', s.now === 'fight' ? 'fight' : ''].join('/').replace(/\/$/, '');
  });
}

test('the game words', () => {
  assert.equal(missileLamp(`${A}MAJOR_FLASHING`), 'flashing');
  assert.equal(missileLamp(`${A}MAJOR_ON`), 'on');
  for (const other of [`${A}MINOR_FLASHING`, `${A}MINOR_ON`, `${A}NOMINAL`, `${A}OFF`, undefined, null]) assert.equal(missileLamp(other), null);
});

test('flashing: incoming at once, and it counts as struck', () => {
  assert.deepEqual(watch([[0, 'NOMINAL'], [1, 'MAJOR_FLASHING'], [2, 'MAJOR_FLASHING']]), ['', 'Missile incoming/fight', 'Missile incoming/fight']);
});

test('steady from on watched: a warning for 10 s, then nothing; flashing again is an alarm at once', () => {
  const looks: [number, string][] = [[0, 'NOMINAL'], [1, 'MAJOR_ON']];
  for (let t = 2; t <= 25; t++) looks.push([t, 'MAJOR_ON']);
  looks.push([26, 'MAJOR_FLASHING']);
  const said = watch(looks);
  assert.equal(said[1], 'Missile warning');
  assert.equal(said[looks.findIndex(([t]) => t === 10)], 'Missile warning');
  assert.equal(said[looks.findIndex(([t]) => t === 11)], '');
  assert.equal(said[looks.findIndex(([t]) => t === 25)], '');
  assert.equal(said.at(-1), 'Missile incoming/fight');
});

test('already steady when the ship is first seen: no alarm, also after another ship or a gap', () => {
  assert.deepEqual(watch([[0, 'MAJOR_ON'], [1, 'MAJOR_ON']]), ['', '']);
  assert.deepEqual(watch([[0, 'NOMINAL'], [1, 'MAJOR_ON', 'RSI_Zeus_7654321']]), ['', '']);
  assert.deepEqual(watch([[0, 'NOMINAL'], [60, 'MAJOR_ON']]), ['', '']);
});

test('lamp out, ship left, old data: gone at once', () => {
  assert.equal(watch([[0, 'NOMINAL'], [1, 'MAJOR_ON'], [2, 'NOMINAL']])[2], '');
  assert.equal(watch([[0, 'NOMINAL'], [1, 'MAJOR_FLASHING'], [2, 'NOMINAL', 'RSI_Zeus_7654321']])[2].startsWith('Missile'), false);
  assert.equal(watch([[0, 'NOMINAL'], [1, 'MAJOR_FLASHING'], [6, 'MAJOR_FLASHING', undefined, 5_000]])[2].startsWith('Missile'), false);
});

test('a steady lamp is lit but no ship warning; a flashing one is', () => {
  assert.equal(ship('MAJOR_ON').lamps.find((l) => l.key === 'misl')?.level, 'bad');
  assert.deepEqual(ship('MAJOR_ON').warnings.filter((w) => w.key === 'misl'), []);
  assert.equal(ship('MAJOR_FLASHING').warnings.filter((w) => w.key === 'misl').length, 1);
});

test('overlay rows: at least 1.5 s, off at once for whoever left, never stuck on old data', () => {
  let s: MissileShown | null = null;
  const step = (lamps: Record<string, MissileLamp>, now: number, heard = now) => Object.keys((s = stepShown(s, lamps, now, heard)).from);
  assert.deepEqual(step({ a: 'on', b: null }, 0), []);
  assert.deepEqual(step({ a: 'flashing', b: null }, 1000), ['a']);
  assert.deepEqual(step({ a: null, b: null }, 1200), ['a']); // too short to be seen otherwise
  assert.equal(s!.next, 2500);
  assert.deepEqual(step({ a: null, b: null }, 2520, 1200), []);
  assert.deepEqual(step({ a: 'flashing' }, 3000), ['a']);
  assert.deepEqual(step({}, 3100), []); // left the ship
  assert.deepEqual(step({ a: 'flashing' }, 4000), ['a']);
  assert.equal(s!.next, 9000);
  assert.deepEqual(step({ a: 'flashing' }, 9020, 4000), []); // nothing new for 5 s
  assert.deepEqual(step({ a: 'flashing' }, 20_000, 4000), []);
});

test('the log: state and duration only, at most 20 lines an hour', () => {
  const lines: string[] = [];
  const note = missileLog((l) => lines.push(l));
  note(`${A}NOMINAL`, 0);
  note(`${A}MAJOR_ON`, 5_000);
  note(`${A}MAJOR_ON`, 20_000);
  note(`${A}NOMINAL`, 30_000);
  note('Some <name> here', 31_000);
  assert.deepEqual(lines, ['Missile lamp: NOMINAL for 5 s, then MAJOR_ON', 'Missile lamp: MAJOR_ON for 25 s, then NOMINAL', 'Missile lamp: NOMINAL for 1 s, then none']);
  for (let i = 0; i < 100; i++) note(`${A}${i % 2 ? 'NOMINAL' : 'MAJOR_FLASHING'}`, 40_000 + i * 1000);
  assert.equal(lines.length, LOG_LINES_AN_HOUR);
  note(`${A}MINOR_ON`, 3_700_000);
  assert.equal(lines.length, LOG_LINES_AN_HOUR + 1);
});
