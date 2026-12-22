/** Another player's jump and place, from the map's list; and that the person page's frames carry them. Made-up people. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personWhere, type MapPersonShared } from '../../shared/telemetry/person-trip';
import { TelemetryPeople } from '../../electron/modules/telemetry/page-people';

const T0 = Date.parse('2030-01-01T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const flying = (over: object = {}, who = 'Ava_Test'): MapPersonShared => ({
  name: who,
  position: { seenAt: iso(T0), place: { id: 'x', name: 'Test Station' }, trip: { id: 't1', phase: 'travelling', from: { id: 'a', name: 'Test Station' }, to: { id: 'b', name: 'Far Outpost' }, startedAt: iso(T0 - 10_000), updatedAt: iso(T0), etaSeconds: 40, remainingM: 8_000_000, totalM: 10_000_000, ...over } },
});

test('a shared jump: time left, distance, share of the way, ends; speed from the second reading', () => {
  const a = personWhere([flying()], 'ava_test', T0 + 2000, null);
  const t = a.where.trip!;
  assert.deepEqual([t.stage, t.eta, t.distance, t.origin?.name, t.target?.name, t.speed], ['travelling', 38, 8_000_000, 'Test Station', 'Far Outpost', null]);
  assert.ok(Math.abs(t.progress! - 0.2) < 1e-9);
  assert.equal(a.where.place?.name, 'Test Station');
  const b = personWhere([flying({ updatedAt: iso(T0 + 4000), remainingM: 6_000_000 })], 'Ava_Test', T0 + 4000, a.sample);
  assert.equal(b.where.trip!.speed, 500_000);
  // the same reading again: no standstill
  assert.equal(personWhere([flying({ updatedAt: iso(T0 + 4000), remainingM: 6_000_000 })], 'Ava_Test', T0 + 6000, b.sample).where.trip!.speed, 500_000);
});

test('what is not shared stays absent', () => {
  const none = (people: MapPersonShared[], name = 'Ava_Test', now = T0) => personWhere(people, name, now, null).where;
  assert.deepEqual(none([]), {});
  assert.deepEqual(none([flying()], 'Bo_Test'), {}, 'somebody else');
  assert.deepEqual(none([{ ...flying(), you: true }]), {}, 'never your own jump');
  assert.deepEqual(none([flying(), flying()]), {}, 'two with one name: neither');
  assert.deepEqual(none([{ name: 'Ava_Test' }]), {});
  assert.deepEqual(none([flying()], 'Ava_Test', T0 + 61_000), {}, 'an old position');
  assert.equal(none([flying()], 'Ava_Test', T0 + 16_000).trip, undefined, 'a jump that stopped reporting');
  assert.equal(none([flying({ phase: 'planned' })]).trip, undefined);
  const bare = none([flying({ from: undefined, to: undefined, etaSeconds: undefined, remainingM: undefined, totalM: undefined })]).trip!;
  assert.deepEqual([bare.origin, bare.target, bare.eta, bare.distance, bare.progress, bare.speed], [null, null, null, null, null, null]);
});

test('arrived, interrupted, joined half way, and "near"', () => {
  const trip = (over: object) => personWhere([flying(over)], 'Ava_Test', T0, null).where.trip!;
  assert.deepEqual([trip({ phase: 'arrived' }).stage, trip({ phase: 'arrived' }).progress, trip({ phase: 'arrived' }).distance], ['arrived', 1, 0]);
  assert.equal(trip({ phase: 'obstructed' }).stage, 'interrupted');
  const j = trip({ joined: true });
  assert.deepEqual([j.joined, j.origin, j.progress], [true, null, null]);
  assert.equal(trip({ near: true }).near, true);
});

test('the person page asks the list of the same org or party, and nothing of it stays when it stops', async () => {
  const asked: string[] = [];
  let people: MapPersonShared[] = [flying()];
  const row = { userId: 'u-ava', username: 'Ava_Test', clientId: '', snapshot: {}, capturedAt: iso(T0), receivedAt: iso(T0) };
  const watcher = new TelemetryPeople({
    isSignedIn: () => true,
    selfId: () => 'u-me',
    get: async (path) => {
      asked.push(path);
      return path.startsWith('/starmap') ? { status: 200, body: { generatedAt: iso(T0), people } } : { status: 200, body: { players: [row], timeline: [] } };
    },
  });
  const frame = (org: string) => new Promise<any>((done) => watcher.watch(1, { userId: 'u-ava', username: 'Ava_Test', org, ship: '', receivedAt: '' }, done));
  assert.equal((await frame('WING')).trip.stage, 'travelling');
  assert.ok(asked.includes('/starmap/people?scope=org&tag=WING'));
  people = [];
  const gone = await frame('');
  assert.ok(asked.includes('/starmap/people?scope=party'));
  assert.ok(gone.ok && !('trip' in gone) && !('place' in gone));
  watcher.unwatch(1);
});
