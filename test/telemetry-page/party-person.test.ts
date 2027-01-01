import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SHARE_MS, PARTY_BOARD, PARTY_EVERY_MS, shareParty } from '../../electron/modules/telemetry/page-party-board';
import { TelemetryPeople } from '../../electron/modules/telemetry/page-people';
import { partyPeople } from '../../electron/modules/telemetry/page-roster';
import type { PersonFrame } from '../../shared/telemetry/page-types';

const mate = { userId: 'cam-1', username: 'Test_Ava', capturedAt: '2026-01-01T00:00:00Z', receivedAt: '2026-01-01T00:00:00Z', snapshot: {} };
const person = { userId: 'cam-1', username: 'Test_Ava', org: '', ship: '', receivedAt: '' };
const settle = () => new Promise((r) => setImmediate(r));

test('a party member is read from the party board, and ends within one poll when they or you are gone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer: { status: number; body: unknown } = { status: 200, body: { players: [mate], timeline: [{ userId: 'cam-1', type: 'x' }, { userId: 'cam-2', type: 'y' }] } };
  const asked: string[] = [];
  const got: PersonFrame[] = [];
  const people = new TelemetryPeople({ isSignedIn: () => true, selfId: () => 'me', get: async (p) => (asked.push(p), answer) });
  const next = async () => {
    t.mock.timers.tick(PARTY_EVERY_MS);
    await settle();
    return got.at(-1)!;
  };

  people.watch(1, person, (f) => got.push(f));
  await settle();
  const first = got[0];
  assert.ok(first.ok && first.person.org === '' && first.events.length === 1);

  // stopped sharing, or left the party
  answer = { status: 200, body: { players: [], timeline: [] } };
  const gone = await next();
  assert.deepEqual([gone.ok, !gone.ok && gone.reason], [false, 'not-live']);

  answer = { status: 200, body: { players: [mate], timeline: [] } };
  assert.equal((await next()).ok, true);

  // you left: 403 is the same plain "not live", not an error that keeps the last picture
  answer = { status: 403, body: null };
  const left = await next();
  assert.deepEqual([left.ok, !left.ok && left.reason], [false, 'not-live']);
  // the board, and the party's list for their place and jump: nothing else
  assert.deepEqual([...new Set(asked)], [PARTY_BOARD, '/starmap/people?scope=party']);
  people.unwatch(1);
});

test('everybody who reads the party board within 5 s gets one answer', async () => {
  let now = 1000;
  const asked: string[] = [];
  const get = shareParty(async (p) => (asked.push(p), { status: 200, body: asked.length }), () => now);
  const a = get(PARTY_BOARD);
  now += PARTY_EVERY_MS - 1;
  assert.equal(await get(PARTY_BOARD), await a);
  await get('/overlay/my-orgs');
  await get('/overlay/my-orgs');
  now += 1;
  await get(PARTY_BOARD);
  get.forget();
  await get(PARTY_BOARD);
  assert.deepEqual(asked, [PARTY_BOARD, '/overlay/my-orgs', '/overlay/my-orgs', PARTY_BOARD, PARTY_BOARD]);
});

test('four windows on the same org view ask the server once', async () => {
  let now = 1000;
  const asked: string[] = [];
  const get = shareParty(async (p) => (asked.push(p), { status: 200, body: asked.length }), () => now);
  const paths = ['/telemetry/board/org/TEST', '/overlay/party/me', '/starmap/people?scope=party'];
  for (let window = 0; window < 4; window++, now += 100) for (const p of paths) await get(p);
  assert.deepEqual(asked, paths);
  // and a poller 3 s later, the quickest there is, gets a new answer
  now = 1000 + BOARD_SHARE_MS;
  await get(paths[0]);
  assert.equal(asked.length, 4);
  await get('/telemetry/bodycam/status');
  await get('/telemetry/bodycam/status');
  assert.equal(asked.length, 6, 'anything else is asked each time');
});

test('an answer past its time is dropped when another one is stored', async () => {
  let now = 1000;
  const get = shareParty(async () => ({ status: 200, body: 0 }), () => now);
  await get('/starmap/people?scope=party');
  await get(PARTY_BOARD);
  now += BOARD_SHARE_MS;
  await get('/starmap/people?scope=org&tag=TEST');
  assert.deepEqual(get.kept(), [PARTY_BOARD, '/starmap/people?scope=org&tag=TEST'], 'the party board still counts for its 5 s');
});

test('party tab: live members of the in-game party open, those of an invite-code party do not', () => {
  const body = (source: string) => ({
    party: { source, selfId: 'me' },
    roster: { ships: [], members: [
      { userId: 'me', name: 'Me_Test', status: 'foot' },
      { userId: 'a', name: 'Test_Ava', status: 'foot' },
      { userId: 'b', name: 'Test_Ben', status: 'offline' },
    ] },
  });
  const open = (source: string) => partyPeople(body(source)).people.filter((p) => p.canOpen).map((p) => [p.name, p.via]);
  assert.deepEqual(open('game'), [['Test_Ava', '']]);
  assert.deepEqual(open('code'), []);
});
