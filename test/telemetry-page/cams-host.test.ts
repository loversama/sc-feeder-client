/** Body cam walls: what the main process lets through (page-cams-host.ts) and the page's end of it. Made-up people. */
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { CamsHost, FALLBACK_AFTER_MS, POLL_MS, SETTLE_MS, type HostSocket } from '../../electron/modules/telemetry/page-cams-host';
import { bridgeRequests, bridgeSocket } from '../../src/telemetry/cams/appHost';
import type { CamsBridge, CamsMessage } from '../../shared/telemetry/cams-host';

function fakeSocket(connected = true) {
  const on = new Map<string, Array<(...a: any[]) => void>>();
  const s = {
    connected,
    sent: [] as any[][],
    answers: {} as Record<string, unknown>,
    /** The last question without an answer yet. */
    ack: null as null | ((a: unknown) => void),
    emit(event: string, ...args: any[]) {
      const ack = typeof args[args.length - 1] === 'function' ? args.pop() : null;
      s.sent.push([event, ...args]);
      if (ack && event in s.answers) ack(s.answers[event]);
      else if (ack) s.ack = ack;
    },
    on: (e: string, fn: any) => void on.set(e, [...(on.get(e) ?? []), fn]),
    off: (e: string, fn: any) => void on.set(e, (on.get(e) ?? []).filter((f) => f !== fn)),
    hear: (e: string, data?: unknown) => [...(on.get(e) ?? [])].forEach((f) => f(data)),
    listening: () => [...on.values()].flat().length,
    names: () => s.sent.map(([e]) => e),
  };
  return s;
}

function setup(connected = true) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const socket = fakeSocket(connected);
  const world = { signedIn: true, opened: 0, closed: 0, asked: [] as string[], answers: {} as Record<string, { status: number; body: any }> };
  const host = new CamsHost({
    open: () => (world.opened++, socket as HostSocket),
    close: () => void world.closed++,
    get: async (path) => (world.asked.push(path), world.answers[path] ?? { status: 404, body: null }),
    getBytes: async (path) => (world.asked.push(path), { status: 200, bytes: new Uint8Array([1, 2]) }),
    isSignedIn: () => world.signedIn,
    selfId: () => 'u-me',
  });
  const heard: CamsMessage[] = [];
  const other: CamsMessage[] = [];
  const events = (list = heard) => list.map((m) => m.event);
  const attach = (id = 1, list = heard) => host.attach(id, (m) => list.push(m));
  return { socket, world, host, heard, other, events, attach };
}
const settle = () => mock.timers.tick(SETTLE_MS);
const flush = async () => {
  for (let i = 0; i < 20; i++) await null;
};

test('the connection is open only while a wall is on screen, and questions wait until the server knows us', () => {
  const t = setup();
  assert.equal(t.world.opened, 0);
  assert.deepEqual(t.attach(), { connected: false, selfId: 'u-me' });
  assert.equal(t.world.opened, 1);
  settle();
  assert.deepEqual(t.events(), ['connect']);
  t.host.detach(1);
  assert.equal(t.world.closed, 1);
  assert.equal(t.socket.listening(), 0);
});

test('signed out: nothing is opened or asked', async () => {
  const t = setup();
  t.world.signedIn = false;
  t.attach();
  assert.equal(t.world.opened, 0);
  assert.deepEqual(await t.host.get(1, '/telemetry/board/party'), { status: 0, data: null });
  assert.deepEqual(t.world.asked, []);
});

test('only the routes and questions of the walls go through', async () => {
  const t = setup();
  t.attach();
  settle();
  for (const p of ['/telemetry/board/party', '/starmap/people?scope=org&tag=WING', '/starmap/people?scope=party&tag=', '/telemetry/bodycam/party', '/telemetry/bodycam/org/WING']) await t.host.get(1, p);
  await t.host.bytes(1, '/telemetry/bodycam/org/WING/u-ava/frame');
  await t.host.bytes(1, '/telemetry/bodycam/party/x-cy/frame');
  assert.equal(t.world.asked.length, 7);
  for (const p of ['/users/me', '/telemetry/board/org/WING', '/starmap/people?scope=admin', '/telemetry/bodycam/org/WING/../../users', '/telemetry/bodycam/party?x=1', 5]) await t.host.get(1, p);
  for (const p of ['/telemetry/bodycam/org/WING/../frame', '/telemetry/bodycam/org/WING/%2e%2e/frame', '/telemetry/bodycam/party/a/b/frame', '/users/me']) await t.host.bytes(1, p);
  assert.equal(t.world.asked.length, 7);
  await t.host.emit(1, 'subscribe_telemetry_board', { scope: 'admin' }, false);
  await t.host.emit(1, 'subscribe_telemetry_board', { scope: 'me', tag: 'WING' }, false);
  await t.host.emit(1, 'starmap_subscribe', {}, false);
  assert.deepEqual(t.socket.sent, []);
  assert.deepEqual(await t.host.get(2, '/telemetry/board/party'), { status: 0, data: null }, 'a page without a wall');
});

test('a page hears only what it subscribed to', async () => {
  const t = setup();
  t.attach();
  t.attach(2, t.other);
  settle();
  await t.host.emit(1, 'subscribe_telemetry_board', { scope: 'org', tag: 'wing' }, false);
  t.socket.answers.subscribe_party_board = { ok: true, selfId: 'x-me', roster: { id: 'p', members: [], ships: [] } };
  assert.equal((await t.host.emit(2, 'subscribe_party_board', undefined, true) as any).selfId, 'x-me');
  t.heard.length = t.other.length = 0;
  t.socket.hear('telemetryBoard', { ok: true, scope: 'org', tag: 'WING', board: {} });
  t.socket.hear('telemetryBoard', { ok: true, scope: 'org', tag: 'OTHER', board: {} });
  t.socket.hear('telemetryBoardUpdate', { userId: 'u-ava', kind: 'snapshot' });
  t.socket.hear('overlay_roster', { id: 'p' });
  t.socket.hear('bodycamUpdated', { userId: 'x-cy', party: true });
  t.socket.hear('bodycamCleared', { userId: 'u-ava' });
  assert.deepEqual(t.events(), ['telemetryBoard', 'telemetryBoardUpdate', 'bodycamCleared']);
  assert.deepEqual(t.events(t.other), ['overlay_roster', 'bodycamUpdated']);
});

test('live pictures reach only who watches; a view ends with the last who holds it', async () => {
  const t = setup();
  t.attach();
  t.attach(2, t.other);
  settle();
  t.socket.answers.bodycam_live_watch = { ok: true };
  for (const id of [1, 2]) await t.host.emit(id, 'bodycam_live_watch', { tag: 'WING', userId: 'u-ava', room: false }, true);
  assert.deepEqual(t.socket.sent[0], ['bodycam_live_watch', { tag: 'WING', userId: 'u-ava', room: true }]);
  t.heard.length = t.other.length = 0;
  t.socket.hear('bodycamLiveFrame', { userId: 'u-ava', frame: new Uint8Array(1) });
  t.socket.hear('bodycamLiveFrame', { userId: 'u-bo', frame: new Uint8Array(1) });
  assert.equal(t.heard.length, 1);
  assert.equal(t.other.length, 1);
  // one window hides while the other watches: the server is not told to hide the connection
  assert.deepEqual(await t.host.emit(1, 'bodycam_live_heartbeat', { visible: false }, true), { ok: true, watching: [] });
  assert.ok(!t.socket.names().includes('bodycam_live_heartbeat'));
  assert.ok(!t.socket.names().includes('bodycam_live_unwatch'));
  t.socket.hear('bodycamLiveFrame', { userId: 'u-ava', frame: new Uint8Array(1) });
  assert.equal(t.heard.length, 1, 'no more pictures for the page that left the view');
  t.host.detach(2);
  assert.ok(t.socket.names().includes('bodycam_live_unwatch'));
});

test('a view given up while the server was answering is ended', async () => {
  const t = setup();
  t.attach();
  settle();
  const asked = t.host.emit(1, 'bodycam_live_watch', { party: true, userId: 'x-cy' }, true);
  await t.host.emit(1, 'bodycam_live_unwatch', { userId: 'x-cy' }, false);
  t.socket.ack!({ ok: true });
  await asked;
  assert.equal(t.socket.names().filter((e) => e === 'bodycam_live_unwatch').length, 2, 'once when given up, once for the view the server then opened');
});

test('another account: the connection is dropped, the pages are told, late answers are not handed on', async () => {
  const t = setup();
  t.attach();
  settle();
  t.world.answers['/telemetry/bodycam/party'] = { status: 200, body: { frames: [{ userId: 'x-cy' }] } };
  const late = t.host.get(1, '/telemetry/bodycam/party');
  t.host.reset();
  assert.deepEqual(await late, { status: 0, data: null });
  assert.equal(t.world.closed, 1);
  assert.equal(t.events().at(-1), 'reset');
  t.heard.length = 0;
  t.socket.hear('telemetryBoard', { ok: true, scope: 'org', tag: 'WING' });
  assert.deepEqual(t.heard, []);
});

test('the connection is lost and comes back: the pages hear both', () => {
  const t = setup();
  t.attach();
  settle();
  t.socket.connected = false;
  t.socket.hear('disconnect');
  t.socket.connected = true;
  t.socket.hear('connect');
  settle();
  assert.deepEqual(t.events(), ['connect', 'disconnect', 'connect']);
});

test('no connection: the boards are asked instead, until it is there', async () => {
  const t = setup(false);
  t.attach();
  t.world.answers['/telemetry/board/org/WING'] = { status: 200, body: { players: [] } };
  t.world.answers['/overlay/party/me'] = { status: 200, body: { selfId: 'x-me', party: { id: 'p' }, roster: { id: 'p', members: [], ships: [] } } };
  mock.timers.tick(FALLBACK_AFTER_MS);
  assert.deepEqual(t.events(), ['connect']);
  await t.host.emit(1, 'subscribe_telemetry_board', { scope: 'org', tag: 'WING' }, false);
  await flush();
  assert.equal((await t.host.emit(1, 'subscribe_party_board', undefined, true) as any).ok, true);
  assert.deepEqual(t.socket.sent, [], 'nothing is kept for later');
  t.heard.length = 0;
  mock.timers.tick(POLL_MS);
  await flush();
  assert.deepEqual(t.events(), ['telemetryBoard', 'overlay_roster']);
  t.heard.length = t.world.asked.length = 0;
  t.socket.connected = true;
  t.socket.hear('connect');
  settle();
  assert.deepEqual(t.events(), ['disconnect', 'connect']);
  mock.timers.tick(POLL_MS * 3);
  await flush();
  assert.deepEqual(t.world.asked, [], 'no more asking');
});

test('no connection: a new cam picture and a cam that is gone are still heard of', async () => {
  const t = setup(false);
  t.attach();
  t.world.answers['/telemetry/bodycam/org/WING'] = { status: 200, body: { frames: [{ userId: 'u-ava', ageMs: 100 }] } };
  mock.timers.tick(FALLBACK_AFTER_MS);
  await t.host.emit(1, 'subscribe_telemetry_board', { scope: 'org', tag: 'WING' }, false);
  t.heard.length = 0;
  mock.timers.tick(POLL_MS);
  await flush();
  assert.deepEqual(t.heard, [{ event: 'bodycamUpdated', data: { userId: 'u-ava' } }]);
  t.world.answers['/telemetry/bodycam/org/WING'] = { status: 200, body: { frames: [] } };
  t.heard.length = 0;
  mock.timers.tick(POLL_MS);
  await flush();
  assert.deepEqual(t.heard, [{ event: 'bodycamCleared', data: { userId: 'u-ava' } }]);
});

test("the page's end: answers, the connection state, and nothing after closing", async () => {
  const emitted: unknown[][] = [];
  const bridge = {
    emit: async (...a: unknown[]) => (emitted.push(a), a[2] ? { ok: true } : null),
    get: async (path: string) => (path === '/x' ? { status: 403, data: null } : { status: 200, data: { a: 1 } }),
    bytes: async () => ({ status: 200, bytes: new Uint8Array([9]) }),
  } as unknown as CamsBridge;
  const link = bridgeSocket(bridge, false);
  const got: unknown[] = [];
  link.socket.on('connect', () => got.push(link.socket.connected));
  link.socket.on('telemetryBoard', (b) => got.push(b));
  link.hear({ event: 'connect' });
  link.socket.emit('subscribe_party_board', (a: unknown) => got.push(a));
  await flush();
  assert.deepEqual(got, [true, { ok: true }]);
  assert.deepEqual(emitted, [['subscribe_party_board', undefined, true]]);
  link.close();
  link.hear({ event: 'telemetryBoard', data: {} });
  link.socket.emit('unsubscribe_party_board');
  assert.equal(got.length, 2);
  assert.equal(emitted.length, 1);
  const r = bridgeRequests(bridge);
  assert.deepEqual(await r.json('/y'), { a: 1 });
  await assert.rejects(r.json('/x'), { status: 403 });
  assert.equal((await r.blob('/z')).size, 1);
});
