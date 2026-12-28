/**
 * The app's own connection module with both ways: the real server-connection, server-link and live-link against the
 * fake VOIDLOG.GG server and a fake live service. Built by run-live.mjs, which stands in for the app around it.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer, type WebSocket } from 'ws';
import { FakeVoidlogServer, makeToken } from './fake-voidlog-server';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 4000, what = 'condition'): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await wait(10);
  }
}

class FakeService {
  port = 0;
  got: any[] = [];
  sockets = new Set<WebSocket>();
  takes: Record<string, number> = { snapshot: 10, position: 10, motion: 10, map: 10, events: 10 };
  #wss: WebSocketServer | null = null;
  async start(port = this.port): Promise<void> {
    this.#wss = new WebSocketServer({ port, host: '127.0.0.1' });
    this.#wss.on('connection', (ws) => {
      this.sockets.add(ws);
      ws.on('close', () => this.sockets.delete(ws));
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString());
        this.got.push(m);
        if (m.kind === 'hello') ws.send(JSON.stringify({ kind: 'welcome', v: 1, takes: this.takes, ship: true, jump: true, ping: 10 }));
      });
    });
    await new Promise<void>((r) => this.#wss!.on('listening', () => r()));
    this.port = (this.#wss.address() as { port: number }).port;
  }
  async stop(): Promise<void> {
    for (const s of this.sockets) s.terminate();
    this.sockets.clear();
    await new Promise<void>((r) => this.#wss!.close(() => r()));
  }
  kinds() { return this.got.map((m) => m.kind); }
}

const server = new FakeVoidlogServer();
const service = new FakeService();
await server.start(0);
await service.start(0);
process.env.LIVE_TEST_URL = `ws://127.0.0.1:${server.port}`;
process.env.LIVE_TEST_TOKEN = makeToken('u1', Date.now() + 3600_000);
process.env.NODE_ENV = 'development';
const app = await import('../../electron/modules/server-connection');
const { state, logged } = await import('./stubs-live');

after(async () => {
  app.disconnectFromServer();
  await service.stop();
  await server.stop();
});

const at = () => new Date().toISOString();
const position = () => ({ at: at(), fixAt: at(), system: 'nyx', body: 'nyx-i', lat: 1, lon: 2, alt: 3, error: 5 });
const values = () => [
  { kind: 'snapshot', snapshot: { actor: {} }, capturedAt: at(), fps: 60 },
  { kind: 'position', position: position() },
  { kind: 'map', place: [{ id: 'Nyx' }], quantum: null },
  { kind: 'events', events: [{ type: 'x', at: at() }] },
] as any[];
const motion = () => ({ v: 1, n: 1, at: at(), position: position() as any });
const sendAll = (channel = 'LIVE') => {
  const sent = values();
  const results = sent.map((v) => app.sendTelemetry(v, channel));
  app.motionLink.send(motion(), () => {});
  app.motionLink.sendNow({ v: 1, ship: null } as any, () => {});
  return { sent, results };
};
const expected = (v: any, channel = 'LIVE') => ({ clientId: 'test-client', channel, ...v });
async function signIn(greeting: unknown) {
  app.disconnectFromServer();
  server.greeting = greeting;
  server.telemetry.length = 0;
  service.got.length = 0;
  app.connectToServer();
  await until(() => app.isServerAuthenticated(), 4000, 'sign-in');
}
const live = (extra: object = {}) => ({ v: 1, url: `ws://127.0.0.1:${service.port}/live`, ticket: 'SECRET-TICKET', lasts: 600, ...extra });

test('no address named: nothing opens, and every message is byte for byte as before', async () => {
  for (const greeting of [undefined, { logAck: true, motion: { perSecond: 4, ship: true, jump: true } }, { live: null }, { live: { ...live(), v: 2 } }]) {
    await signIn(greeting);
    const { sent, results } = sendAll();
    assert.deepEqual(results, [true, true, true, true]);
    await until(() => server.telemetry.length >= 4);
    await wait(1200);
    assert.equal(service.sockets.size, 0);
    assert.equal(JSON.stringify(server.telemetry.slice(0, 4)), JSON.stringify(sent.map((v) => expected(v))));
  }
});

test('a guest is named an address: not used', async () => {
  state.signedIn = false;
  await signIn({ live: live() });
  await wait(1500);
  assert.equal(service.sockets.size, 0);
  state.signedIn = true;
});

test('open: the values arrive on the live way as they are; events and log pieces stay on the main one', async () => {
  await signIn({ live: live(), motion: { perSecond: 4 }, logAck: false });
  await until(() => app.motionLink.perSecond() === 10, 4000, 'open');
  assert.equal(service.got[0].kind, 'hello');
  const { sent, results } = sendAll();
  app.ensureConnectedAndSendLogChunk('a line\n', 'LIVE');
  assert.deepEqual(results, [true, true, true, true]);
  await until(() => service.got.length >= 6 && server.telemetry.length >= 1 && server.logChunks.length >= 1);
  await wait(200);
  assert.deepEqual(service.kinds(), ['hello', 'snapshot', 'position', 'map', 'motion', 'now']);
  assert.equal(JSON.stringify(service.got.slice(1, 4)), JSON.stringify(sent.slice(0, 3).map((v) => expected(v))));
  assert.deepEqual(Object.keys(service.got[4]), ['clientId', 'kind', 'v', 'n', 'at', 'position']);
  assert.deepEqual(service.got[5], { clientId: 'test-client', kind: 'now', v: 1, ship: null });
  assert.deepEqual(server.telemetry.map((m) => m.kind), ['events']);
  assert.ok(!JSON.stringify([server.telemetry, server.logChunks, logged, server.handshakes]).includes('SECRET'));
});

test('a position that ends goes both ways, whatever the reason: open, in the 10 s and while failing', async () => {
  await signIn({ live: live() });
  await until(() => app.motionLink.perSecond() === 10);
  const end = async (reason: string) => {
    const before = [server.telemetry.length, service.got.filter((m) => m.kind === 'position').length];
    assert.equal(app.sendTelemetry({ kind: 'position', position: null, reason } as any), true);
    await until(() => server.telemetry.length === before[0]! + 1);
    await wait(50);
    return service.got.filter((m) => m.kind === 'position').length - before[1]!;
  };
  for (const reason of ['off', 'none', 'stale']) assert.equal(await end(reason), 1);
  await service.stop();
  await wait(100);
  await end('off');
  await wait(10_500);
  await end('none');
  await service.start();
});

test('the service gone: nothing on the main way for 10 s, then at the old pace; back to live when it returns', async () => {
  await signIn({ live: live({ old: { snapshot: 0.5 } }), motion: { perSecond: 4, ship: true, jump: true } });
  await until(() => app.motionLink.perSecond() === 10);
  const first = app.motionLink.connection();
  await service.stop();
  await wait(200);
  server.telemetry.length = 0;
  const snap = () => app.sendTelemetry(values()[0]);
  assert.equal(snap(), false);
  assert.equal(app.motionLink.perSecond(), 0);
  assert.ok(app.motionLink.connection() > first);
  await wait(200);
  assert.equal(server.telemetry.length, 0);
  await wait(9800);
  assert.equal(app.motionLink.perSecond(), 4);
  assert.deepEqual(app.motionLink.takes(), { ship: true, jump: true });
  assert.equal(snap(), true);
  assert.equal(snap(), false);
  const lost = app.motionLink.connection();
  service.got.length = 0;
  await service.start();
  await until(() => app.motionLink.perSecond() === 10, 40_000, 'back');
  assert.ok(app.motionLink.connection() > lost);
});

test('100 KB and binary frames break nothing; the main connection stays signed in', async () => {
  await signIn({ live: live() });
  await until(() => app.motionLink.perSecond() === 10);
  const [ws] = [...service.sockets];
  ws!.send(Buffer.from([1, 2, 3]));
  ws!.send('{');
  ws!.send('x'.repeat(100_000));
  await until(() => app.motionLink.perSecond() === 0, 4000, 'the big frame closes it');
  assert.equal(app.isServerAuthenticated(), true);
});

test('offline mode, stop and a lost main connection close the live one, and nothing tries again', async () => {
  for (const end of [() => app.disconnectFromServer(), () => { state.offline = true; app.reconnectNow(); }, () => server.stop()]) {
    await signIn({ live: live() });
    await until(() => app.motionLink.perSecond() === 10);
    await end();
    await until(() => service.sockets.size === 0, 2000, 'closed');
    service.got.length = 0;
    await wait(1500);
    assert.deepEqual(service.got, []);
    state.offline = false;
    if (!server.openSockets && end.toString().includes('server.stop')) await server.start();
  }
});
