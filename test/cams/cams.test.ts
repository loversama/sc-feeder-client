import test from 'node:test';
import assert from 'node:assert/strict';
import { camFeed, camOnly, camOrder, camStamp, GRACE_MS, HELD_MS, MAX_GAP_MS, MAX_LIVE, STALL_MS } from '../../src/telemetry/cams/rules/cams';
import type { Source } from '../../src/telemetry/cams/rules/feed';
import type { Person, State } from '../../src/telemetry/cams/rules/room';

const tick = () => new Promise((r) => setTimeout(r, 0));
const JPG = new Uint8Array([1, 2, 3]);
const who = (id: string, state: State = 'ok'): Person => ({ id, name: id, state, bpm: null, heart: 'na', gauges: [], ship: null });

function rig(rows: any[], source: Source = { kind: 'org', tag: 'TEST' }, self: string | null = null) {
  const on = new Map<string, any>();
  const sent: Array<[string, any]> = [];
  const fetched: string[] = [];
  const r = { rows, sent, fetched, t: 1_000_000, answer: { ok: true } as any, watching: null as any, fail: null as null | number | false, listFail: null as null | number, hold: null as null | Promise<void> };
  const socket = { connected: true, on: (e: string, f: any) => on.set(e, f), off: (e: string) => on.delete(e), emit: (e: string, p: any, ack?: any) => { sent.push([e, p]); if (e === 'bodycam_live_watch') ack?.(r.answer); if (e === 'bodycam_live_heartbeat') ack?.({ ok: true, watching: r.watching }); } };
  const feed = camFeed(socket, source, {
    json: async (p) => { fetched.push(p); if (r.listFail !== null) throw Object.assign(new Error('list'), { status: r.listFail }); return { frames: r.rows }; },
    blob: async (p) => { fetched.push(p); await r.hold; if (r.fail !== null && r.fail !== false) throw Object.assign(new Error('frame'), { status: r.fail }); return new Blob([JPG]); },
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

test('live pictures that stop are lost after 4 s: the last one stays with its age, never as live; they come back by themselves', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  assert.equal(r.cam('a')?.kind, 'live');
  r.t += STALL_MS + 1;
  assert.equal(r.cam('a')?.kind, 'still');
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

test('old stills disappear; a refused picture takes the share away (never seen: no box)', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.show(['a'], null);
  await tick();
  r.t += MAX_GAP_MS + GRACE_MS;
  assert.equal(r.cam('a'), undefined);
  const q = rig([share('a')]);
  q.fail = 404;
  await tick();
  q.feed.show(['a'], null);
  await tick();
  assert.equal(q.feed.read().names.size, 0);
});

test('connection lost: live cams turn into their last picture, and asked for again when it is back', async () => {
  const r = rig([share('a')]);
  await tick();
  r.feed.setLive(true);
  r.feed.show(['a'], null);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  r.socket.connected = false;
  r.push('disconnect');
  assert.equal(r.cam('a')?.kind, 'still');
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

// ---- no flicker: one place per person, 'picture', 'held' or slim (absent) ----

const place = (r: ReturnType<typeof rig>, id = 'a') => r.feed.read().place.get(id);
/** One person on screen with a picture taken at the rig's time now. */
async function one(over: Partial<{ source: Source }> = {}) {
  const r = rig([share('a', true, 0)], over.source);
  await tick();
  r.feed.show(['a'], null);
  await tick();
  assert.equal(place(r), 'picture');
  return r;
}
/** The server says a new one is there. */
async function next(r: ReturnType<typeof rig>, after: number) {
  r.t += after;
  r.push('bodycamUpdated', { userId: 'a' });
  await tick();
}

test('a new picture replaces the old one only when it has arrived; never empty in between', async () => {
  const r = await one();
  const first = r.cam('a')!;
  let arrive!: () => void;
  r.hold = new Promise<void>((done) => (arrive = done));
  await next(r, 8_000);
  assert.equal(r.cam('a'), first);
  assert.equal(place(r), 'picture');
  arrive();
  await tick();
  assert.ok(r.cam('a')!.seq > first.seq);
});

test('a slow sender (60 s) never loses the picture between two', async () => {
  const r = await one();
  for (let i = 0; i < 3; i++) {
    for (let s = 0; s < 60; s += 5) {
      r.t += 5_000;
      assert.equal(place(r), 'picture', `${i}:${s}`);
    }
    r.push('bodycamUpdated', { userId: 'a' });
    await tick();
  }
});

test('missing (500, 429, no answer): stays until 10 s after it was due, then its box 30 s, then slim', async () => {
  for (const status of [500, 429, 0]) {
    const r = await one();
    await next(r, 5_000); // the sender's rhythm: 5 s
    const shot = r.cam('a')!;
    r.fail = status;
    await next(r, 5_000);
    r.t = shot.at + 5_000 + GRACE_MS - 1;
    assert.equal(r.cam('a'), shot, `${status}`);
    r.t += 1;
    assert.equal(r.cam('a'), undefined);
    assert.equal(place(r), 'held');
    r.t += HELD_MS - 1;
    assert.equal(place(r), 'held');
    r.t += 1;
    assert.equal(place(r), undefined);
  }
});

test('a picture while the box is held goes straight into it; from slim it comes back at once', async () => {
  const r = await one();
  r.t += MAX_GAP_MS + GRACE_MS; // no rhythm known: 60 s
  assert.equal(place(r), 'held');
  await next(r, 3_000);
  assert.equal(place(r), 'picture');
  r.t += MAX_GAP_MS + GRACE_MS + HELD_MS;
  assert.equal(place(r), undefined);
  await next(r, 3_000);
  assert.equal(place(r), 'picture');
});

test('a picture that could not be fetched is asked for again', async () => {
  const r = await one();
  r.fail = 500;
  await next(r, 6_000);
  const before = r.fetched.length;
  r.feed.read();
  assert.equal(r.fetched.length, before, 'not at once');
  r.fail = null;
  r.t += 5_000;
  r.feed.read();
  await tick();
  assert.equal(r.cam('a')?.at, r.t - 5_000);
});

test('privacy: switched off, unticked or left: the picture is gone at once, only its box is held', async () => {
  const r = await one();
  r.push('bodycamCleared', { userId: 'a' });
  assert.equal(r.cam('a'), undefined);
  assert.equal(place(r), 'held');
  r.t += HELD_MS;
  assert.equal(place(r), undefined);
  assert.equal(r.feed.read().names.has('a'), false);
});

test('privacy: refused (401, 403, 404) on a picture takes it away at once', async () => {
  for (const status of [401, 403, 404]) {
    const r = await one();
    r.fail = status;
    await next(r, 6_000);
    assert.equal(r.cam('a'), undefined, `${status}`);
    assert.equal(place(r), 'held');
  }
});

test('privacy: missing in the list, or the list refused: gone at once. A list that fails otherwise changes nothing', async () => {
  const gone = await one();
  gone.rows = [];
  gone.push('connect');
  await tick();
  assert.equal(gone.cam('a'), undefined);
  assert.equal(place(gone), 'held');

  const no = await one();
  no.listFail = 403;
  no.push('connect');
  await tick();
  assert.equal(no.cam('a'), undefined);

  for (const status of [500, 429, 0]) {
    const r = await one();
    r.listFail = status;
    r.push('connect');
    await tick();
    assert.equal(r.feed.read().cams.has('a'), true, `${status}`);
  }
});

test('privacy: a picture still on its way when they switch off is never shown, and the held box does not start again', async () => {
  const r = await one();
  let arrive!: () => void;
  r.hold = new Promise<void>((done) => (arrive = done));
  await next(r, 8_000);
  r.push('bodycamCleared', { userId: 'a' });
  r.t += 20_000;
  r.push('bodycamCleared', { userId: 'a' });
  arrive();
  await tick();
  assert.equal(r.cam('a'), undefined);
  r.t += HELD_MS - 20_000;
  assert.equal(place(r), undefined);
});

test('never had a picture since the page opened: slim at once, no waiting box', async () => {
  const r = rig([share('a', true, MAX_GAP_MS + GRACE_MS)]);
  r.fail = 500;
  await tick();
  r.feed.show(['a'], null);
  await tick();
  assert.equal(place(r), undefined);
  const s = rig([share('a')]);
  s.fail = 500;
  await tick();
  s.feed.show(['a'], null);
  await tick();
  assert.equal(place(s), undefined);
});

test('live view ending or stalling: the picture stays with its age', async () => {
  const r = await one();
  r.feed.setLive(true);
  r.t += 1_000;
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  const at = r.t;
  r.feed.setLive(false); // switched off by the viewer: an ordinary still from here
  await tick();
  assert.equal(r.cam('a')?.kind, 'still');
  assert.equal(r.cam('a')?.at, at);
  r.feed.setLive(true);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  r.push('bodycamLiveEnded', { userId: 'a' });
  assert.equal(r.cam('a')?.kind, 'still');
  assert.equal(place(r), 'picture');
});

test('connection lost: the live picture stays 10 s, its box 30 s more; back in time, nothing moved', async () => {
  const r = await one();
  r.feed.setLive(true);
  r.push('bodycamLiveFrame', { userId: 'a', frame: JPG });
  r.t += 500;
  r.socket.connected = false;
  r.push('disconnect');
  r.t += GRACE_MS - 1;
  assert.equal(r.cam('a')?.kind, 'still');
  r.t += 1;
  assert.equal(place(r), 'held');
  r.socket.connected = true;
  r.rows = [share('a', true, 1_000)];
  r.t += 10_000;
  r.push('connect');
  await tick();
  assert.equal(place(r), 'picture');
});

test('page hidden and back: a fresh enough picture is still there; an old one leaves its box for the new one', async () => {
  const r = await one();
  r.feed.setVisible(false);
  r.t += 20_000;
  r.feed.setVisible(true);
  await tick();
  assert.equal(place(r), 'picture');
  r.feed.setVisible(false);
  r.t += 10 * 60_000;
  let arrive!: () => void;
  r.hold = new Promise<void>((done) => (arrive = done));
  r.rows = [share('a', true, 2_000)];
  r.feed.setVisible(true);
  await tick();
  assert.equal(r.cam('a'), undefined, 'ten minutes old: not shown');
  assert.equal(place(r), 'held', 'counted from the return');
  arrive();
  await tick();
  assert.equal(place(r), 'picture');
});

test('switching between people: the picture is still there on the way back', async () => {
  const r = rig([share('a', true, 0), share('b', true, 0)]);
  await tick();
  r.feed.show(['a'], null);
  await tick();
  const shot = r.cam('a');
  r.feed.show(['b'], 'b');
  r.t += 5_000;
  assert.equal(r.cam('a'), shot);
  r.feed.show(['a'], 'a');
  assert.equal(r.cam('a'), shot);
  // longer away: the picture has gone, its box is there while the newer one is fetched
  r.feed.show(['b'], 'b');
  r.t += MAX_GAP_MS + GRACE_MS + HELD_MS;
  r.push('bodycamUpdated', { userId: 'a' });
  r.feed.read();
  let arrive!: () => void;
  r.hold = new Promise<void>((done) => (arrive = done));
  r.feed.show(['a'], 'a');
  assert.equal(place(r), 'held');
  arrive();
  await tick();
  assert.equal(place(r), 'picture');
});

test('after a server update every cam may answer 404 until the party is known again: same boxes, back by themselves', async () => {
  for (const how of ['list', 'empty'] as const) {
    const r = await one({ source: { kind: 'party' } });
    r.push('disconnect');
    r.t += 6_000;
    if (how === 'list') r.listFail = 404;
    else r.rows = [];
    r.fail = 404;
    r.push('connect');
    await tick();
    assert.equal(r.cam('a'), undefined, how);
    assert.equal(place(r), 'held');
    // a notice while the party is still unknown: refused again, the box neither grows its time nor goes
    r.t += 5_000;
    r.push('bodycamUpdated', { userId: 'a', party: true });
    await tick();
    assert.equal(place(r), 'held');
    r.listFail = r.fail = null;
    r.rows = [share('a', true, 0)];
    r.t += 5_000;
    r.push('bodycamUpdated', { userId: 'a', party: true });
    await tick();
    assert.equal(place(r), 'picture');
  }
});
