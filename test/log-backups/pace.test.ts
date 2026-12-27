import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendPaced, SEND_GAP_MS, READ_GAP_MS, type PaceDeps } from '../../electron/modules/log-backup-pace';

function fake(pieces: number, o: { signedIn?: boolean; connected?: boolean } = {}) {
  const state = { game: false, signedIn: o.signedIn ?? true, connected: o.connected ?? true, t: 0 };
  const sentAt: number[] = [];
  let left = pieces;
  let onSleep = () => {};
  const d: PaceDeps = {
    gameRunning: () => state.game,
    signedIn: () => state.signedIn,
    connected: () => state.connected,
    sleep: async (ms) => {
      state.t += ms;
      onSleep();
    },
    next: async () => (left ? (left--, () => void sentAt.push(state.t)) : false),
  };
  return { d, state, sentAt, onSleep: (f: () => void) => (onSleep = f) };
}

test('one piece a second while the server takes them', async () => {
  const f = fake(3);
  assert.equal(await sendPaced(f.d), 'done');
  assert.deepEqual(f.sentAt, [0, SEND_GAP_MS, 2 * SEND_GAP_MS]);
});

test('the game starting stops it before the next piece', async () => {
  const f = fake(10);
  f.onSleep(() => (f.state.game = f.sentAt.length >= 2));
  assert.equal(await sendPaced(f.d), 'stopped');
  assert.equal(f.sentAt.length, 2);
});

test('signed in but not connected: nothing is read or sent until the server is back', async () => {
  const f = fake(2, { connected: false });
  f.onSleep(() => (f.state.connected = f.state.t >= 20_000));
  assert.equal(await sendPaced(f.d), 'done');
  assert.equal(f.sentAt[0], 20_000);
});

test('signed out: read at the old pace', async () => {
  const f = fake(2, { signedIn: false, connected: false });
  assert.equal(await sendPaced(f.d), 'done');
  assert.deepEqual(f.sentAt, [0, READ_GAP_MS]);
});
