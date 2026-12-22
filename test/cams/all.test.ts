import test from 'node:test';
import assert from 'node:assert/strict';
import { allCameras, allFeeds } from '../../src/telemetry/cams/rules/all';
import { camFeed, MAX_LIVE } from '../../src/telemetry/cams/rules/cams';
import { commandFeed, type SocketLike } from '../../src/telemetry/cams/rules/feed';

const T0 = Date.parse('2026-12-22T20:00:00Z');
const iso = new Date(T0).toISOString();
const live = (userId: string) => ({ userId, username: userId, clientId: '', capturedAt: iso, receivedAt: iso, snapshot: {} });

function rig() {
  const on = new Map<string, Set<any>>();
  const sent: any[] = [];
  const socket: SocketLike = {
    connected: true,
    on: (ev, fn) => (on.get(ev) ?? on.set(ev, new Set()).get(ev)!).add(fn),
    off: (ev, fn) => on.get(ev)?.delete(fn),
    emit: (ev, a) => void sent.push([ev, a]),
  };
  return { socket, sent, push: (ev: string, m: any) => on.get(ev)?.forEach((fn) => fn(m)) };
}

test('All: the people of every org once; an org that refuses takes nobody else away', () => {
  const r = rig();
  const feed = allFeeds(['AAA', 'BBB', 'CCC'].map((tag) => commandFeed(r.socket, { kind: 'org', tag }, () => T0)));
  const board = (tag: string, ids: string[]) => ({ ok: true, scope: 'org', tag, board: { generatedAt: iso, players: ids.map(live), timeline: [] } });
  assert.equal(feed.read().status, 'connecting');
  r.push('telemetryBoard', board('AAA', ['ann', 'bo']));
  r.push('telemetryBoard', board('BBB', ['bo', 'cy']));
  r.push('telemetryBoard', { ok: false, scope: 'org', tag: 'CCC', error: 'org members only' });
  const view = feed.read();
  assert.equal(view.status, 'live');
  assert.deepEqual(view.mates.map((m) => m.row.id).sort(), ['ann', 'bo', 'cy']);
  feed.stop();
  assert.equal(r.sent.filter(([ev]) => ev === 'unsubscribe_telemetry_board').length, 3);
});

test('All: somebody in two orgs is watched once, and no more than four views run altogether', async () => {
  const r = rig();
  const rows: Record<string, string[]> = { AAA: ['a', 'b', 'c', 'both'], BBB: ['both', 'd', 'e', 'f'] };
  const fetchers = { json: async (p: string) => ({ frames: rows[p.split('/').pop()!].map((userId) => ({ userId, username: userId, ageMs: 100, live: true })) }), blob: async () => new Blob(['x']) };
  const cameras = allCameras(['AAA', 'BBB'].map((tag) => camFeed(r.socket, { kind: 'org', tag }, fetchers, null, () => T0)));
  await new Promise((done) => setImmediate(done));
  cameras.setLive(true);
  cameras.read();
  cameras.show(['both', 'a', 'd', 'b', 'e', 'c', 'f'], null);
  cameras.read();
  const watched = new Set<string>();
  for (const [ev, a] of r.sent) {
    if (ev === 'bodycam_live_watch') assert.ok(!watched.has(a.userId), `twice: ${a.userId}`), watched.add(a.userId);
    if (ev === 'bodycam_live_unwatch') watched.delete(a.userId);
  }
  assert.equal(watched.size, MAX_LIVE);
  assert.deepEqual([...watched].sort(), ['a', 'b', 'both', 'd']);
  cameras.stop();
});
