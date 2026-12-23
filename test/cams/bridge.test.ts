import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedPath, createWallBridge } from '../../electron/modules/telemetry/page-wall-bridge';
import { bridgeSocket } from '../../src/telemetry/cams/app-host';

function fake(opts: { signedIn?: boolean } = {}) {
  const sent: Array<[string, any]> = [];
  const args: unknown[][] = [];
  const on = new Map<string, Set<(d: any) => void>>();
  const socket = {
    connected: true,
    emit: function (ev: string, payload: unknown, ack?: (r: any) => void) {
      args.push([...arguments]);
      const cb = typeof payload === 'function' ? (payload as (r: any) => void) : ack;
      sent.push([ev, typeof payload === 'function' ? undefined : payload]);
      cb?.({ ok: true });
    },
    on: (ev: string, fn: any) => void (on.get(ev) ?? on.set(ev, new Set()).get(ev)!).add(fn),
    off: (ev: string, fn: any) => void on.get(ev)?.delete(fn),
  };
  let current: typeof socket | null = socket;
  let look = () => {};
  const asked: string[] = [];
  let waiting: (() => void) | null = null;
  const tick = () => { const fn = waiting; waiting = null; fn?.(); };
  const bridge = createWallBridge({
    isSignedIn: () => opts.signedIn !== false,
    get: async (p) => (asked.push(p), { status: 200, body: {} }),
    getBytes: async (p) => (asked.push(p), { status: 200, bytes: new Uint8Array([1]) }),
    socket: () => current,
    setTimer: (fn) => ((look = fn), 1),
    clearTimer: () => {},
    after: (fn) => ((waiting = fn), 2),
    cancel: () => void (waiting = null),
  });
  const got = new Map<number, Array<[string, any]>>();
  const open = (id: number) => (got.set(id, []), bridge.open({ id, send: (e, d) => got.get(id)!.push([e, d]) }));
  const server = (ev: string, data: unknown) => on.get(ev)?.forEach((fn) => fn(data));
  return { bridge, sent, args, asked, got, open, server, tick, drop: () => ((current = null), look()), back: () => ((current = socket), look()) };
}

test('only the routes the wall needs are asked for', async () => {
  const f = fake();
  for (const p of ['/overlay/my-orgs', '/telemetry/board/party', '/telemetry/bodycam/party', '/telemetry/bodycam/org/TEST', '/starmap/people?scope=party', '/starmap/people?scope=org&tag=TEST']) assert.equal(allowedPath(p, false), true, p);
  for (const p of ['/telemetry/bodycam/party/u1/frame', '/telemetry/bodycam/org/TEST/u1/frame']) assert.equal(allowedPath(p, true), true, p);
  for (const p of ['/auth/profile', '/telemetry/bodycam/org/../admin', '/telemetry/board/org/TEST?x=1', '/starmap/people?scope=admin', '/overlay/my-orgs/x', 5]) assert.equal(allowedPath(p, false), false, String(p));
  assert.equal(await f.bridge.get('/auth/profile'), null);
  assert.deepEqual(f.asked, []);
});

test('signed out nothing is asked and the answer says so', async () => {
  const f = fake({ signedIn: false });
  assert.deepEqual(await f.bridge.get('/overlay/my-orgs'), { status: 401, body: null });
  assert.equal(await f.bridge.getBytes('/telemetry/bodycam/party/u1/frame'), null);
  assert.deepEqual(f.asked, []);
});

test('two windows share a room and a live view: the last one to leave ends it', async () => {
  const f = fake();
  f.open(1);
  f.open(2);
  for (const id of [1, 2]) {
    await f.bridge.emit(id, 'subscribe_telemetry_board', { scope: 'org', tag: 'TEST' });
    await f.bridge.emit(id, 'bodycam_live_watch', { tag: 'TEST', userId: 'u1' });
  }
  f.sent.length = 0;
  f.bridge.close(1);
  assert.deepEqual(f.sent, []);
  f.bridge.close(2);
  assert.deepEqual(f.sent.map(([e]) => e).sort(), ['bodycam_live_unwatch', 'unsubscribe_telemetry_board']);
});

test('a message is sent with the arguments it has, none more: the server reads an extra one as part of the message', async () => {
  const f = fake();
  f.open(1);
  await f.bridge.emit(1, 'subscribe_telemetry_board', { scope: 'org', tag: 'TEST' });
  await f.bridge.emit(1, 'bodycam_live_watch', { tag: 'TEST', userId: 'u1' });
  await f.bridge.emit(1, 'bodycam_live_unwatch', { userId: 'u1' });
  await f.bridge.emit(1, 'subscribe_party_board', undefined);
  f.bridge.close(1);
  assert.deepEqual(f.args.map((a) => [a[0], a.length - 1, typeof a.at(-1)]), [
    ['subscribe_telemetry_board', 1, 'object'],
    ['bodycam_live_watch', 2, 'function'],
    ['bodycam_live_unwatch', 1, 'object'],
    ['subscribe_party_board', 1, 'function'],
    ['unsubscribe_telemetry_board', 1, 'object'],
    ['unsubscribe_party_board', 0, 'string'],
  ]);
});

test('a live picture goes only to the window that watches', async () => {
  const f = fake();
  f.open(1);
  f.open(2);
  await f.bridge.emit(1, 'bodycam_live_watch', { party: true, userId: 'u1' });
  f.server('bodycamLiveFrame', { userId: 'u1' });
  f.server('overlay_roster', {});
  assert.deepEqual(f.got.get(1)!.map(([e]) => e).filter((e) => e !== 'connect'), ['bodycamLiveFrame', 'overlay_roster']);
  assert.deepEqual(f.got.get(2)!.map(([e]) => e).filter((e) => e !== 'connect'), ['overlay_roster']);
});

test('other messages never reach the server', async () => {
  const f = fake();
  f.open(1);
  for (const [e, p] of [['send_chat', {}], ['subscribe_telemetry_board', { scope: 'admin' }], ['bodycam_live_watch', { userId: 'u1' }], ['bodycam_live_watch', { tag: 'TEST', userId: 'a b' }]] as const)
    assert.equal(await f.bridge.emit(1, e, p), null);
  assert.deepEqual(f.sent, []);
});

test('a lost connection is told, and on return the wall is told to ask again', () => {
  const f = fake();
  f.open(1);
  f.got.get(1)!.length = 0;
  f.drop();
  f.back();
  assert.deepEqual(f.got.get(1)!.map(([e]) => e), ['disconnect', 'connect']);
});

test("the page's socket passes events on and answers acknowledgements", async () => {
  let tell: (e: string, d: unknown) => void = () => {};
  const s = bridgeSocket({
    open: async () => ({ connected: true, selfId: 'me' }),
    close: () => {},
    get: async () => null,
    bytes: async () => null,
    emit: async () => ({ ok: true }),
    onEvent: (cb) => ((tell = cb), () => {}),
  });
  await s.open();
  assert.equal(s.socket.connected, true);
  const seen: unknown[] = [];
  s.socket.on('telemetryBoard', (d: unknown) => seen.push(d));
  tell('telemetryBoard', 1);
  const answer = await new Promise((done) => s.socket.emit('subscribe_party_board', done));
  assert.deepEqual([seen, answer], [[1], { ok: true }]);
});

/** A window on an org board, with the bundle's clock in hand. */
function board() {
  const f = fake();
  f.open(1);
  const update = (userId: string, live: unknown) => f.server('telemetryBoardUpdate', { scope: 'org', tag: 'TEST', userId, kind: 'snapshot', live });
  const got = () => f.got.get(1)!.splice(0).filter(([e]) => e !== 'connect').flatMap(([e, d]) => (e === 'bundle' ? (d as Array<[string, any]>) : [[e, d] as [string, any]]));
  got();
  return { ...f, update, got };
}
const row = (more: object = {}) => ({ health: 80, gear: { helmet: 'h' }, position: { x: 1 }, ...more });

test('board updates wait and arrive together, in order', () => {
  const f = board();
  f.update('u1', row());
  f.update('u2', row());
  f.update('u1', row({ health: 70 }));
  assert.deepEqual(f.got(), []);
  f.tick();
  assert.deepEqual(f.got().map(([, d]) => [d.userId, d.live.health]), [['u1', 80], ['u2', 80], ['u1', 70]]);
});

test('a stop never waits, and nothing older arrives after it', () => {
  const stops: Array<[string, (f: ReturnType<typeof board>) => void]> = [
    ['gear unticked', (f) => f.update('u1', { health: 80, position: { x: 1 } })],
    ['position unknown', (f) => f.update('u1', row({ position: 'unknown' }))],
    ['nothing left', (f) => f.update('u1', row({ gear: null }))],
    ['left the board', (f) => f.server('telemetryBoardShips', { scope: 'org', tag: 'TEST', ships: {} })],
    ['body cam off', (f) => f.server('bodycamCleared', { userId: 'u1' })],
    ['contracts not shared', (f) => f.server('telemetryBoardContracts', { scope: 'org', tag: 'TEST', unknown: true })],
    ['party over', (f) => f.server('overlay_party', null)],
  ];
  for (const [name, stop] of stops) {
    const f = board();
    f.update('u1', row());
    f.tick();
    f.got();
    f.update('u1', row({ health: 60 })); // waiting
    stop(f);
    const out = f.got();
    assert.equal(out.length, 2, name); // at once, without the clock
    assert.equal((out[0][1] as any).live.health, 60, `${name}: the older one is ahead of it`);
    f.tick();
    assert.deepEqual(f.got(), [], name);
  }
});

test('what waits is not delivered after the connection or the account went', () => {
  for (const gone of ['drop', 'reset'] as const) {
    const f = board();
    f.update('u1', row());
    if (gone === 'drop') f.drop();
    else f.bridge.reset();
    f.tick();
    assert.equal(f.got().filter(([e]) => e === 'telemetryBoardUpdate').length, 0, gone);
  }
});
