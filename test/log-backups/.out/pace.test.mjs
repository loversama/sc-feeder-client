// test/log-backups/pace.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

// electron/modules/log-backup-pace.ts
var CHUNK_SIZE = 512 * 1024;
var SEND_GAP_MS = 1e3;
var READ_GAP_MS = 75;
var WAIT_MS = 5e3;
async function sendPaced(d) {
  for (; ; ) {
    while (!d.gameRunning() && d.signedIn() && !d.connected()) await d.sleep(WAIT_MS);
    if (d.gameRunning()) return "stopped";
    const send = await d.next();
    if (!send) return "done";
    const goes = d.connected();
    send();
    await d.sleep(goes ? SEND_GAP_MS : READ_GAP_MS);
  }
}

// test/log-backups/pace.test.ts
function fake(pieces, o = {}) {
  const state = { game: false, signedIn: o.signedIn ?? true, connected: o.connected ?? true, t: 0 };
  const sentAt = [];
  let left = pieces;
  let onSleep = () => {
  };
  const d = {
    gameRunning: () => state.game,
    signedIn: () => state.signedIn,
    connected: () => state.connected,
    sleep: async (ms) => {
      state.t += ms;
      onSleep();
    },
    next: async () => left ? (left--, () => void sentAt.push(state.t)) : false
  };
  return { d, state, sentAt, onSleep: (f) => onSleep = f };
}
test("one piece a second while the server takes them", async () => {
  const f = fake(3);
  assert.equal(await sendPaced(f.d), "done");
  assert.deepEqual(f.sentAt, [0, SEND_GAP_MS, 2 * SEND_GAP_MS]);
});
test("the game starting stops it before the next piece", async () => {
  const f = fake(10);
  f.onSleep(() => f.state.game = f.sentAt.length >= 2);
  assert.equal(await sendPaced(f.d), "stopped");
  assert.equal(f.sentAt.length, 2);
});
test("signed in but not connected: nothing is read or sent until the server is back", async () => {
  const f = fake(2, { connected: false });
  f.onSleep(() => f.state.connected = f.state.t >= 2e4);
  assert.equal(await sendPaced(f.d), "done");
  assert.equal(f.sentAt[0], 2e4);
});
test("signed out: read at the old pace", async () => {
  const f = fake(2, { signedIn: false, connected: false });
  assert.equal(await sendPaced(f.d), "done");
  assert.deepEqual(f.sentAt, [0, READ_GAP_MS]);
});
