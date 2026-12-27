import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BodycamSync, partyAnswer, takesAway, SYNC_SLOW_MS, type SyncAck } from '../../electron/modules/bodycam-sync';

/** Timers by hand, and a server that answers what the test says. */
function world(answers: SyncAck[] = [], start = { pending: false, online: true }) {
  let now = 0;
  let timers: Array<{ at: number; fn: () => void }> = [];
  const w = {
    online: start.online,
    pending: start.pending,
    sends: 0,
    slow: [] as boolean[],
    answers,
    /** When set, the answer is held back until the test gives it. */
    held: null as null | Array<(a: SyncAck) => void>,
    async pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = next.at;
        next.fn();
        await new Promise((r) => setImmediate(r));
      }
      now = end;
    },
  };
  const sync = new BodycamSync({
    isOnline: () => w.online,
    send: () => (w.sends++, w.held ? new Promise((r) => w.held!.push(r)) : Promise.resolve(w.answers.shift())),
    pending: { get: () => w.pending, set: (v) => (w.pending = v) },
    onSlow: (v) => w.slow.push(v),
    setTimer: (fn, ms) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => (timers = timers.filter((x) => x !== t)),
  });
  return { w, sync };
}

test('takes away: an org, the party, a live view or all of it; adding and other settings do not', () => {
  const on = { enabled: true, orgs: ['AAA'], allowLive: true, party: true, partyLive: true };
  assert.equal(takesAway(on, { ...on, party: false }), true);
  assert.equal(takesAway(on, { ...on, orgs: [] }), true);
  assert.equal(takesAway(on, { ...on, allowLive: false }), true);
  assert.equal(takesAway(on, { ...on, partyLive: false }), true);
  assert.equal(takesAway(on, { ...on, enabled: false }), true);
  assert.equal(takesAway(on, { ...on, orgs: ['AAA', 'BBB'] }), false);
  assert.equal(takesAway({ ...on, enabled: false }, { ...on, enabled: false, orgs: [] }), false);
});

test('refused as too many changes: what was taken away stands, what was added is sent again when the server says', async () => {
  const { w, sync } = world([{ ok: false, error: 'rate limited', retryInMs: 5000 }, { ok: true }]);
  await sync.changed(true);
  assert.equal(sync.held, false, 'the removal is applied');
  await w.pass(4999);
  assert.equal(w.sends, 1);
  await w.pass(1);
  assert.equal(w.sends, 2);
  await w.pass(60_000);
  assert.equal(w.sends, 2);
});

test('refused as unavailable or silent: held, sent again after 1, 2, 5, 10, 10 s, and the pages hear after 5 s', async () => {
  const { w, sync } = world([{ ok: false, error: 'unavailable' }, undefined, { ok: false, error: 'stop failed' }]);
  await sync.changed(true);
  for (const [wait, sends] of [[1000, 2], [2000, 3], [1999, 3]] as const) {
    await w.pass(wait);
    assert.equal(w.sends, sends);
    assert.equal(sync.held, true);
  }
  assert.deepEqual(w.slow, []);
  await w.pass(SYNC_SLOW_MS - 4999);
  assert.deepEqual(w.slow, [true]);
  assert.equal(sync.slow, true);
  await w.pass(3000);
  assert.equal(w.sends, 4);
  await w.pass(10_000);
  assert.equal(w.sends, 5);
  w.answers.push({ ok: true });
  await w.pass(10_000);
  assert.equal(w.sends, 6);
  assert.equal(sync.held, false);
  assert.deepEqual(w.slow, [true, false]);
});

test('offline: nothing is sent and nothing leaves; the reconnect sends it', async () => {
  const { w, sync } = world([{ ok: true }], { pending: false, online: false });
  await sync.changed(true);
  await w.pass(60_000);
  assert.equal(w.sends, 0);
  assert.equal(sync.held, true);
  assert.equal(sync.slow, true);
  w.online = true;
  await sync.sync();
  assert.equal(sync.held, false);
  assert.equal(sync.slow, false);
});

test('an answer to older settings counts for nothing', async () => {
  const { w, sync } = world();
  w.held = [];
  const first = sync.changed(false);
  const second = sync.changed(true);
  w.held[0]({ ok: true });
  await first;
  assert.equal(sync.held, true, 'sent before the switch-off');
  w.held[1]({ ok: true });
  await second;
  assert.equal(sync.held, false);
});

test('switched off before a restart and never confirmed: still held, and sent until it is', async () => {
  const { w, sync } = world([undefined, { ok: true }], { pending: true, online: true });
  assert.equal(sync.held, true);
  await sync.sync();
  await w.pass(1000);
  assert.equal(sync.held, false);
});

test('switched off on the server: not asked again and again', async () => {
  const { w, sync } = world([{ ok: false, error: 'disabled' }]);
  await sync.changed(true);
  await w.pass(60_000);
  assert.equal(w.sends, 1);
  assert.equal(sync.held, false);
});

test('the party choice on this PC goes only when the player turned it off', () => {
  assert.equal(partyAnswer(false, true, { party: false, partyOff: true }), 'turned-off');
  // no word why (lost on the server, or a server from before the field): kept
  assert.equal(partyAnswer(false, true, { party: false }), 'not-shared');
  assert.equal(partyAnswer(false, true, { party: false, partyOff: false }), 'not-shared');
  assert.equal(partyAnswer(false, true, {}), 'stands');
  assert.equal(partyAnswer(false, true, { party: true }), 'stands');
  assert.equal(partyAnswer(true, true, { party: false, partyOff: true }), 'stands');
  assert.equal(partyAnswer(false, undefined, { party: false, partyOff: true }), 'stands');
});
