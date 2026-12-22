/** The ship you left, live from a friend still aboard. Made-up orgs, players and ships. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LastShipLive, liveShipOf, LIVE_MS, ORG_MS, PARTY_LIVE_MS, PARTY_MS } from '../../electron/modules/telemetry/page-lastship';
import { lampRows, warningWords } from '../../shared/telemetry/systems';
import type { LiveShip } from '../../shared/telemetry/last-ship';
import { buildRow, buildShip } from '../../shared/telemetry/live-model';
import { sharedSnapshot } from '../telemetry/shared-frame';

const at = '2030-01-01T12:00:00.000Z';
const player = (userId: string, shipKey: string | null, more: object = {}) => ({
  userId, username: userId, shipKey, capturedAt: at, receivedAt: at,
  snapshot: shipKey ? sharedSnapshot() : { actor: {} }, ...more,
});
const board = (lastShipKey: string | undefined, ...players: object[]) => ({ generatedAt: at, lastShipKey, players, timeline: [], alerts: [] });

test('only the ship the server names, with those aboard; party rows cannot be opened', () => {
  assert.equal(liveShipOf(board(undefined, player('Friend', 'k1')), 'ORG', 0), null);
  assert.equal(liveShipOf(board('k2', player('Friend', 'k1')), 'ORG', 0), null);
  const s = liveShipOf(board('k1', player('Friend', 'k1'), player('Other', 'k9'), player('Me', 'k1', { you: true })), 'ORG', 0)!;
  assert.deepEqual(s.crew.map((c) => c.name), ['Friend']);
  assert.deepEqual([s.person?.userId, s.person?.org], ['Friend', 'ORG']);
  assert.equal(liveShipOf(board('k1', player('Friend', 'k1')), '', 0)!.person?.org, '');
});

test('a frame as the app sends it: the board row and the live ship are the same ship', () => {
  const p = player('Friend', 'k1');
  const row = buildRow(p as any, { now: Date.parse(at), events: [] }).ship!;
  const live = buildShip(liveShipOf(board('k1', p), 'ORG', Date.parse(at))!.vehicle, undefined);
  assert.ok(row.className && row.name && row.hull !== null, 'the fixture has a ship to read');
  assert.deepEqual([live.className, live.name, live.hull, live.shields], [row.className, row.name, row.hull, row.shields]);
});

test('a row with a vehicle section but no ship state in it is not aboard', () => {
  assert.equal(liveShipOf(board('k1', player('Friend', 'k1', { snapshot: { actor: {}, vehicle: {} } })), 'ORG', 0), null);
});

const PARTY = '/telemetry/board/party';
const AAA = '/telemetry/board/org/AAA';
const BBB = '/telemetry/board/org/BBB';

/** A clock that runs from timer to timer; every request is noted with its time. */
function world(orgs = ['AAA', 'BBB']) {
  const answers: Record<string, { status: number; body: unknown }> = { '/overlay/my-orgs': { status: 200, body: { orgs: orgs.map((tag) => ({ tag })) } }, [PARTY]: { status: 403, body: null } };
  for (const tag of orgs) answers[`/telemetry/board/org/${tag}`] = { status: 200, body: board(undefined) };
  let now = 1_000_000;
  const asked: [number, string][] = [];
  const sent: (LiveShip | null)[] = [];
  let next: { fn: () => void; at: number } | null = null;
  const live = new LastShipLive({
    get: async (p) => (asked.push([now - 1_000_000, p]), answers[p] ?? null),
    isSignedIn: () => true,
    now: () => now,
    setTimer: (fn, ms) => (next = { fn, at: now + ms }),
    clearTimer: () => (next = null),
  });
  const settle = () => new Promise((r) => setImmediate(r));
  const run = async (ms: number) => {
    const end = now + ms;
    while (next && next.at <= end) {
      const t: { fn: () => void; at: number } = next;
      next = null;
      now = t.at;
      t.fn();
      await settle();
    }
    now = end;
  };
  const times = (path: string) => asked.filter(([, p]) => p === path).map(([t]) => t);
  return { answers, asked, sent, live, run, settle, times, waiting: () => !!next };
}

test('nobody aboard: the party every 10 s, each org every minute, never two at the same time', async () => {
  const w = world(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
  w.live.show(1, (s) => w.sent.push(s));
  await w.settle();
  await w.run(120_000);
  assert.deepEqual(w.times(PARTY).slice(0, 4), [0, PARTY_MS, 2 * PARTY_MS, 3 * PARTY_MS]);
  assert.deepEqual(w.times(AAA), [0, ORG_MS, 2 * ORG_MS]);
  assert.deepEqual(w.times('/telemetry/board/org/CCC'), [24_000, 24_000 + ORG_MS]);
  const boards = w.asked.filter(([t, p]) => t > 0 && p.includes('/board/org/')).map(([t]) => t);
  assert.equal(new Set(boards).size, boards.length);
  // five orgs and the party: 11 board requests in a minute, not 36
  assert.equal(w.asked.filter(([t, p]) => t > 0 && t <= ORG_MS && p.includes('/board/')).length, 11);
});

test('two windows share one poll, and it stops when both are gone', async () => {
  const w = world(['AAA']);
  const other: (LiveShip | null)[] = [];
  w.answers[PARTY] = { status: 200, body: board('p1', player('cam-1', 'p1', { username: 'Friend' })) };
  w.live.show(1, (s) => w.sent.push(s));
  await w.settle();
  w.live.show(2, (s) => other.push(s));
  assert.equal(other.at(-1)?.crew[0].name, 'Friend');
  await w.run(20_000);
  assert.deepEqual(w.times(PARTY), [0, 5000, 10_000, 15_000, 20_000]);
  w.live.hide(1);
  await w.run(5000);
  assert.equal(other.at(-1)?.crew[0].name, 'Friend');
  w.live.hide(2);
  assert.equal(w.waiting(), false);
  // shown again at once: the party is still not asked sooner than every 5 s
  w.live.show(1, () => {});
  await w.settle();
  await w.run(5000);
  assert.deepEqual(w.times(PARTY).slice(-2), [25_000, 30_000]);
});

test('found on a board it is asked alone and often, and it ends as soon as the server stops naming it', async () => {
  const w = world();
  w.answers[BBB] = { status: 200, body: board('k1', player('Friend', 'k1')) };
  w.live.show(1, (s) => w.sent.push(s));
  await w.settle();
  await w.run(ORG_MS / 2);
  assert.equal(w.sent.at(-1)?.person?.org, 'BBB');
  const before = w.asked.length;
  await w.run(4 * LIVE_MS);
  assert.deepEqual([...new Set(w.asked.slice(before).map(([, p]) => p))], [BBB]);
  assert.equal(w.asked.length - before, 4);

  w.answers[BBB] = { status: 200, body: board(undefined, player('Friend', 'k1')) };
  await w.run(LIVE_MS);
  assert.equal(w.sent.at(-1), null);

  w.answers[PARTY] = { status: 200, body: board('p1', player('cam-1', 'p1', { username: 'Friend' })) };
  await w.run(PARTY_MS);
  assert.deepEqual([w.sent.at(-1)?.crew[0].name, w.sent.at(-1)?.person?.org], ['Friend', '']);
  const at = w.times(PARTY).at(-1)!;
  await w.run(PARTY_LIVE_MS);
  assert.equal(w.times(PARTY).at(-1)! - at, PARTY_LIVE_MS);
});

test('warnings in the words of the ship and Warning lights panels', () => {
  const rows = lampRows({ hasLamps: true, lamps: [{ key: 'shld', level: 'bad', blink: false }, { key: 'hit', level: 'warn', blink: false }, { key: 'cool', level: 'warn', blink: false }] });
  assert.deepEqual(warningWords(rows, [{ key: 'shields', level: 'bad', title: 'Shields down' }]).map((w) => w.text), ['Shields down', 'Cooling caution', 'Taking hits']);
  assert.deepEqual(warningWords(rows, []).map((w) => w.text)[0], 'Shields warning');
});
