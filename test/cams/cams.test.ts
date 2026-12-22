import test from 'node:test';
import assert from 'node:assert/strict';
import { camFeed, camOnly, camOrder, camStamp, MAX_LIVE, STALL_MS, STILL_MS } from '../../src/telemetry/cams/rules/cams';
import type { Source } from '../../src/telemetry/cams/rules/feed';
import type { Person, State } from '../../src/telemetry/cams/rules/room';

const tick = () => new Promise((r) => setTimeout(r, 0));
const JPG = new Uint8Array([1, 2, 3]);
const who = (id: string, state: State = 'ok'): Person => ({ id, name: id, state, bpm: null, heart: 'na', gauges: [], ship: null });

function rig(rows: any[], source: Source = { kind: 'org', tag: 'TEST' }, self: string | null = null) {
  const on = new Map<string, any>();
  const sent: Array<[string, any]> = [];
  const fetched: string[] = [];
  const r = { rows, sent, fetched, t: 1_000_000, answer: { ok: true } as any, watching: null as any, fail: false, hold: null as null | Promise<void> };
  const socket = { connected: true, on: (e: string, f: any) => on.set(e, f), off: (e: string) => on.delete(e), emit: (e: string, p: any, ack?: any) => { sent.push([e, p]); if (e === 'bodycam_live_watch') ack?.(r.answer); if (e === 'bodycam_live_heartbeat') ack?.({ ok: true, watching: r.watching }); } };
  const feed = camFeed(socket, source, {
    json: async (p) => { fetched.push(p); return { frames: r.rows }; },
    blob: async (p) => { fetched.push(p); await r.hold; if (r.fail) throw new Error('404'); return new Blob([JPG]); },
  }, self, () => r.t);
  return Object.assign(r, { feed, socket, on, push: (e: string, m?: any) => on.get(e)?.(m), cam: (id: string) => feed.read().cams.get(id), names: (e: string) => sent.filter(([n]) => n === e).map(([, p]) => p.userId) });
}
const share = (userId: string, live = true, ageMs = 1000) => ({ userId, username: `n-${userId}`, ageMs, live });

test('stills only for people on screen; nothing is watched live until it is switched on', async () => {
  const r = rig([share('a'), share('b')]);
  await tick();
  r.feed.show(['a'], null);
  await tick();
  assert.equal(r.cam('a')?.kind, 'still');
  assert.equal(r.cam('b'), undefined);
  assert.deepEqual(r.names('bodycam_live_watch'), []);
  assert.equal(r.feed.read().offered, true);
});

test('live: at most four, only who allows it, never yourself; switched off they all end', async () => {
  const r = rig(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((i) => share(i, i !== 'b')), undefined, 'a');
  await tick();
  r.feed.show(['a', 'b', 'c', 'd', 'e', 'f', 'g'], null);
  r.feed.setLive(true);
  assert.deepEqual(r.names('bodycam_live_watch'), ['c', 'd', 'e', 'f']);
  assert.equal(MAX_LIVE, 4);
  assert.ok(r.sent.every(([e, p]) => e !== 'bodycam_live_watch' || (p.room === true && p.tag === 'TEST')));
  r.feed.setLive(false);
  assert.deepEqual(r.names('bodycam_live_unwatch').sort(), ['c', 'd', 'e', 'f']);
});

test('the picked person takes a live place, the last one gives it back', async () => {
  const r = rig(['a', 'b', 'c', 'd', 'e'].map((i) => share(i)));
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a', 'b', 'c', 'd', 'e'], null);
  r.feed.show(['e', 'a', 'b', 'c', 'd'], 'e');
  assert.deepEqual(r.names('bodycam_live_unwatch'), ['d']);
  assert.equal(r.sent.at(-1)![1].focus, 'e');
});

test('live pictures that stop are lost after 4 s, never shown as live; they come back by themselves', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  assert.equal(r.cam('a')?.kind, 'live');
  r.t += STALL_MS + 1;
  assert.equal(r.cam('a')?.kind, 'lost');
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  assert.equal(r.cam('a')?.kind, 'live');
});

test('switched off by the person: gone at once, without "no signal"', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  r.push('bodycamCleared', { userId: 'a' });
  assert.equal(r.cam('a'), undefined);
  assert.equal(r.feed.read().names.size, 0);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  assert.equal(r.cam('a'), undefined);
});

test('a still that arrives after sharing was switched off is not shown', async () => {
  const r = rig([share('a')]);
  let go = () => {};
  r.hold = new Promise((ok) => (go = ok));
  await tick();
  r.feed.show(['a'], null);
  r.push('bodycamCleared', { userId: 'a' });
  go();
  await tick();
  assert.equal(r.cam('a'), undefined);
});

test('party and org notices do not mix; a party is asked by party', async () => {
  const r = rig([share('x1')], { kind: 'party' });
  await tick();
  r.feed.setLive(true);
  r.feed.show(['x1'], null);
  assert.deepEqual(r.sent[0], ['bodycam_live_watch', { party: true, userId: 'x1', room: true }]);
  assert.equal(r.fetched[0], '/telemetry/bodycam/party');
  r.push('bodycamCleared', { userId: 'x1' });
  assert.equal(r.feed.read().names.size, 1);
  r.push('bodycamCleared', { userId: 'x1', party: true });
  assert.equal(r.feed.read().names.size, 0);
});

test('hidden: every live view ends and nothing is asked for; visible again it goes on', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.feed.setVisible(false);
  assert.deepEqual(r.sent.at(-1), ['bodycam_live_heartbeat', { visible: false }]);
  const n = r.sent.length;
  r.push('bodycamUpdated', { userId: 'a', live: true });
  assert.equal(r.sent.length, n);
  r.feed.setVisible(true);
  await tick();
  assert.equal(r.names('bodycam_live_watch').length, 2);
});

test('refused: the still stays, the place goes to the next one, no hammering', async () => {
  const r = rig([share('a')]);
  await tick();
  r.answer = { ok: false, error: 'too many viewers' };
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  await tick();
  r.push('bodycamUpdated', { userId: 'a', live: true });
  assert.equal(r.names('bodycam_live_watch').length, 1);
  assert.equal(r.cam('a')?.kind, 'still');
});

test('old stills disappear; a refused picture takes the share away', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.show(['a'], null);
  await tick();
  r.t += STILL_MS;
  assert.equal(r.cam('a'), undefined);
  const q = rig([share('a')]);
  q.fail = true;
  await tick();
  q.feed.show(['a'], null);
  await tick();
  assert.equal(q.feed.read().names.size, 0);
});

test('connection lost: live cams are lost, and asked for again when it is back', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  r.socket.connected = false;
  r.push('disconnect');
  assert.equal(r.cam('a')?.kind, 'lost');
  r.socket.connected = true;
  r.push('connect');
  await tick();
  assert.equal(r.names('bodycam_live_watch').length, 2);
});

test('leaving: watches end, listeners go', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.feed.stop();
  assert.deepEqual(r.sent.at(-1), ['bodycam_live_unwatch', { userId: 'a' }]);
  assert.equal(r.on.size, 0);
});

test('order: picked, trouble, then the wall; cam only for people without telemetry; stamps', () => {
  assert.deepEqual(camOrder([who('a'), who('b', 'hurt'), who('c', 'dead'), who('d')], 'd'), ['d', 'c', 'b', 'a']);
  assert.deepEqual(camOnly(new Set(['a']), new Map([['a', 'A'], ['b', 'B'], ['c', '']])).map((p) => p.name), ['B']);
  const cam = { at: 0, blob: new Blob(), seq: 1 };
  assert.deepEqual([camStamp({ ...cam, kind: 'live' }, 9000), camStamp({ ...cam, kind: 'still' }, 8200)], ['LIVE', '8 s ago']);
});

test('live accepted but no picture comes: the stills go on', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  await tick();
  assert.equal(r.cam('a')?.kind, 'still');
  r.t += 5000;
  r.push('bodycamUpdated', { userId: 'a', live: true });
  await tick();
  assert.equal(r.cam('a')?.at, r.t);
});
