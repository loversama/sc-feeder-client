/** The ship you left: remembered, and forgotten when it should be. Made-up ship, player and server names. */
import { lastSpeed } from '../../src/telemetry/widgets/flight-format';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { LastShipStore } from '../../electron/modules/telemetry/last-ship';

const T = Date.parse('2030-01-01T12:00:00.000Z');
const at = (ms: number) => `<${new Date(ms).toISOString()}>`;
const HEADER = `${at(T)} Log started on Tue Jan  1 12:00:00 2030\n${at(T)} [Notice] <AccountLoginCharacterStatus_Character> Character: geid 100000000001 - name Test_Pilot\n`;
const join = (shard: string) => `${at(T)} [Notice] <Join PU> address[x] port[1] shard[${shard}] locationId[1]\n`;
const destroyed = (ms: number, id: string, owner: string, level = 2, cls = 'TEST_Ship') =>
  `${at(ms)} [Notice] <Vehicle Destroyed> Vehicle '${cls}_${id}' [${id}] class '${cls}' (owner player [${owner}], driver [0]) destroyed: reason [Combat] level [1] -> [${level}] flags [0] killer 'x' [2] authority [3]\n`;
const SHIP = { class_name: 'TEST_Ship', name: 'Test Ship', health: 0.8 };
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vl-ship-')), 'last-ship.json');

function left(file: string | null = null, entity: string | null = null): LastShipStore {
  const s = new LastShipStore(file);
  s.noteLog(HEADER + join('made_up_shard_1'));
  s.observe(T + 1000, SHIP, 'Test Place', entity);
  s.observe(T + 2000, undefined, 'Test Place', null);
  s.observe(T + 6000, undefined, '', null);
  return s;
}

test('aboard shows nothing; out for a few seconds it is the ship left, with where and when', () => {
  const s = new LastShipStore(null);
  s.noteLog(HEADER);
  s.observe(T, SHIP, 'Test Place', null);
  assert.equal(s.view(T), null);
  s.observe(T + 1000, undefined, '', null);
  assert.equal(s.view(T + 1000), null);
  s.observe(T + 2000, SHIP, '', null); // one frame without it
  s.observe(T + 9000, undefined, '', null);
  s.observe(T + 13_000, undefined, '', null);
  assert.deepEqual(s.view(T + 13_000), { vehicle: SHIP, place: 'Test Place', leftAt: T + 9000, destroyedAt: null });
});

test('another ship takes its place; a new server or game start removes it', () => {
  const s = left();
  s.observe(T + 10_000, { class_name: 'TEST_Other' }, '', null);
  s.observe(T + 11_000, undefined, '', null);
  s.observe(T + 15_000, undefined, '', null);
  assert.equal(s.view(T + 15_000)?.vehicle.class_name, 'TEST_Other');
  assert.equal(s.view(T + 15_000)?.place, '');
  const b = left();
  b.noteLog(join('made_up_shard_2'));
  assert.equal(b.view(T + 8000), null);
  const c = left();
  c.noteLog(`${at(T + 9000)} Log started on Tue Jan  1 13:00:00 2030\n`);
  assert.equal(c.view(T + 10_000), null);
});

test('it is still there after a restart of the app in the same game session, and only then', () => {
  const file = tmp();
  left(file);
  const again = new LastShipStore(file);
  assert.equal(again.view(T + 20_000), null, 'not before the log says it is the same session');
  again.noteLog(HEADER + join('made_up_shard_1'));
  assert.equal(again.view(T + 20_000)?.leftAt, T + 2000);
  const other = new LastShipStore(file);
  other.noteLog(HEADER + join('made_up_shard_2'));
  assert.equal(other.view(T + 20_000), null);
});

test('destroyed: said for five minutes, then gone; other ships of the kind do not count', () => {
  const s = left(null, '600000000001');
  s.noteLog(destroyed(T + 8000, '600000000002', '100000000001'));
  s.noteLog(destroyed(T + 8000, '600000000001', '7', 1)); // disabled, not destroyed
  assert.equal(s.view(T + 9000)?.destroyedAt, null);
  s.noteLog(destroyed(T + 10_000, '600000000001', '7'));
  assert.equal(s.view(T + 11_000)?.destroyedAt, T + 10_000);
  assert.equal(s.view(T + 10_000 + 5 * 60_000), null);
  // without a proven id: only the player's own ship of that class
  const b = left();
  b.noteLog(destroyed(T + 8000, '600000000002', '7'));
  assert.equal(b.view(T + 9000)?.destroyedAt, null);
  b.noteLog(destroyed(T + 8000, '600000000003', '100000000001'));
  assert.equal(b.view(T + 9000)?.destroyedAt, T + 8000);
});

test('a friend flying your last ship: no 0 m/s in NAV mode, where it is most likely a jump', () => {
  assert.equal(lastSpeed({ landed: false, speed: 0, mode: 'navigation' }), '');
  assert.equal(lastSpeed({ landed: false, speed: 0, mode: 'scm' }), '0 m/s');
  assert.equal(lastSpeed({ landed: false, speed: 412.4, mode: 'navigation' }), '412 m/s');
  assert.equal(lastSpeed({ landed: true, speed: 0, mode: 'scm' }), '');
});
