import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crewOf, joinCrews } from '../../shared/telemetry/crew';
import { builtInLayout } from '../../src/telemetry/layout/views';
import { SIZE_ORDER } from '../../src/telemetry/layout/grid';
import { PageCrew } from '../../electron/modules/telemetry/page-crew';

const now = Date.parse('2026-01-01T12:00:00Z');
const at = new Date(now).toISOString();
const player = (userId: string, shipKey?: string, role = 'GUNNER') => ({
  userId, username: `Test_${userId}`, clientId: '', capturedAt: at, receivedAt: at, shipKey,
  snapshot: { actor: { state: { crew_role: `ACTOR_CREW_ROLE_${role}` } } },
});

test('crew: only those the server says share your ship, never you', () => {
  const body = { players: [player('me', 'a'), player('b', 'a'), player('c', 'z'), player('d')], timeline: [] };
  assert.deepEqual(crewOf(body, 'TAG', now, 'me')!.map((m) => m.id), ['b']);
  assert.equal(crewOf({ players: [player('me'), player('b', 'a')] }, 'TAG', now, 'me'), null, 'you are in no ship there');
});

test('crew: each once, the first board wins, the pilot first', () => {
  const a = crewOf({ players: [player('me', 'a'), player('g', 'a'), player('p', 'a', 'PILOT')] }, 'ONE', now, 'me');
  const b = crewOf({ players: [player('me', 'a'), player('g', 'a')] }, '', now, 'me');
  assert.deepEqual(joinCrews([a, null, b]).map((m) => [m.id, m.org]), [['p', 'ONE'], ['g', 'ONE']]);
});

test('crew: asked while shown, emptied for another account, silent after hide', async () => {
  const asked: string[] = [];
  const sent: number[] = [];
  let next: (() => void) | null = null;
  const crew = new PageCrew({
    isSignedIn: () => true, selfId: () => 'me', now: () => now,
    setTimer: (fn) => ((next = fn), 1), clearTimer: () => (next = null),
    get: async (path) => {
      asked.push(path);
      if (path === '/overlay/my-orgs') return { status: 200, body: { orgs: [{ tag: 'ONE' }] } };
      return { status: 200, body: { players: [player('me', 'a'), player('b', 'a')] } };
    },
  });
  const wait = () => new Promise((r) => setTimeout(r, 5));
  crew.show(1, (c) => sent.push(c.length));
  await wait();
  assert.deepEqual(sent, [1]);
  assert.deepEqual(asked.sort(), ['/overlay/my-orgs', '/telemetry/board/org/ONE', '/telemetry/board/party']);
  crew.reset();
  assert.equal(sent[1], 0);
  await wait();
  crew.hide(1);
  assert.equal(next, null);
});

test('crew page: the crew panel in every size, the jump inside it and no panel of its own', () => {
  for (const size of SIZE_ORDER) for (const local of [false, true]) {
    const ids = builtInLayout('crew', size, local).map((i) => i.id);
    assert.ok(ids.includes('crew'), `${size} ${local}`);
    assert.ok(!ids.includes('quantum') && !ids.includes('hull'), `${size} ${local}`);
  }
});
