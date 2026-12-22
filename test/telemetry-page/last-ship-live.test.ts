/** The ship you left, live from a friend still aboard. Made-up orgs, players and ships. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_MS, LastShipLive, liveShipOf, LIVE_MS } from '../../electron/modules/telemetry/page-lastship';
import type { LiveShip } from '../../shared/telemetry/last-ship';

const at = '2030-01-01T12:00:00.000Z';
const player = (userId: string, shipKey: string | null, more: object = {}) => ({
  userId, username: userId, shipKey, capturedAt: at, receivedAt: at,
  snapshot: { actor: {}, ...(shipKey ? { vehicle: { class_name: 'TEST_Ship', name: 'Test Ship', health: 0.5 } } : {}) }, ...more,
});
const board = (lastShipKey: string | undefined, ...players: object[]) => ({ generatedAt: at, lastShipKey, players, timeline: [], alerts: [] });

test('only the ship the server names, with those aboard; party rows cannot be opened', () => {
  assert.equal(liveShipOf(board(undefined, player('Friend', 'k1')), 'ORG', 0), null);
  assert.equal(liveShipOf(board('k2', player('Friend', 'k1')), 'ORG', 0), null);
  const s = liveShipOf(board('k1', player('Friend', 'k1'), player('Other', 'k9'), player('Me', 'k1', { you: true })), 'ORG', 0)!;
  assert.deepEqual(s.crew.map((c) => c.name), ['Friend']);
  assert.deepEqual([s.person?.userId, s.person?.org], ['Friend', 'ORG']);
  assert.equal(liveShipOf(board('k1', player('Friend', 'k1')), '', 0)!.person, null);
});

function world() {
  const answers: Record<string, { status: number; body: unknown }> = {
    '/overlay/my-orgs': { status: 200, body: { orgs: [{ tag: 'AAA' }, { tag: 'BBB' }] } },
    '/telemetry/board/org/AAA': { status: 200, body: board(undefined) },
    '/telemetry/board/org/BBB': { status: 200, body: board(undefined) },
    '/telemetry/board/party': { status: 404, body: null },
  };
  const asked: string[] = [];
  const sent: (LiveShip | null)[] = [];
  let next: { fn: () => void; ms: number } | null = null;
  const live = new LastShipLive({
    get: async (p) => (asked.push(p), answers[p] ?? null),
    isSignedIn: () => true,
    setTimer: (fn, ms) => (next = { fn, ms }),
    clearTimer: () => (next = null),
  });
  const settle = () => new Promise((r) => setImmediate(r));
  const tick = async () => {
    asked.length = 0;
    next!.fn();
    await settle();
  };
  return { answers, asked, sent, live, tick, settle, wait: () => next?.ms };
}

test('found on one board it is asked alone and often, and it ends as soon as the server stops naming it', async () => {
  const w = world();
  w.live.show(1, (s) => w.sent.push(s));
  await w.settle();
  assert.equal(w.sent.at(-1), null);
  assert.equal(w.wait(), IDLE_MS);

  w.answers['/telemetry/board/org/BBB'] = { status: 200, body: board('k1', player('Friend', 'k1')) };
  await w.tick();
  assert.equal(w.sent.at(-1)?.person?.org, 'BBB');
  assert.equal(w.wait(), LIVE_MS);
  await w.tick();
  assert.deepEqual(w.asked, ['/telemetry/board/org/BBB']);

  w.answers['/telemetry/board/org/BBB'] = { status: 200, body: board(undefined, player('Friend', 'k1')) };
  await w.tick();
  assert.equal(w.sent.at(-1), null);

  w.answers['/telemetry/board/party'] = { status: 200, body: board('p1', player('cam-1', 'p1', { username: 'Friend' })) };
  await w.tick();
  assert.deepEqual([w.sent.at(-1)?.crew[0].name, w.sent.at(-1)?.person], ['Friend', null]);

  w.live.hide(1);
  assert.equal(w.wait(), undefined);
});
