/**
 * The Telemetry page's requests against a real local HTTP server that, like the real one, only knows /api paths and
 * answers 404 to everything else. The real IPC module (page-ipc.ts) runs with Electron and the rest of the app
 * stubbed (run.mjs), so this fails when any request goes out without /api. Made-up players only.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handlers, listeners, world } from './stubs.cjs';
import { registerTelemetryPageIpc } from '../../electron/modules/telemetry/page-ipc';

const TOKEN = 'secret-test-token';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const iso = () => new Date().toISOString();
const seen: string[] = [];
let mode: 'ok' | number = 'ok';
const routes: Record<string, () => unknown> = {
  '/api/overlay/my-orgs': () => ({ orgs: [{ tag: 'WING', name: 'Wingmen' }] }),
  '/api/telemetry/bodycam/status': () => ({ enabled: true }),
  '/api/telemetry/bodycam/org/WING': () => ({ tag: 'WING', frames: [{ userId: 'u-ava', username: 'Ava_Test', ageMs: 500, allowLive: true }] }),
  '/api/telemetry/bodycam/org/WING/u-ava/frame': () => JPEG,
  '/api/overlay/party/me': () => ({ selfId: 'x-me', party: { id: 'p1', name: 'Test party', selfId: 'x-me' }, roster: { members: [{ userId: 'x-me', name: 'Me_Test', status: 'foot' }, { userId: 'x-cy', name: 'Cy_Test', status: 'foot', health: 80, o2: 90, shipKey: null }], ships: [] } }),
  '/api/telemetry/board/org/WING': () => ({ players: [{ userId: 'u-ava', username: 'Ava_Test', clientId: '', snapshot: {}, capturedAt: iso(), receivedAt: iso() }], timeline: [] }),
};
const server = http.createServer((req, res) => {
  seen.push(req.url!);
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return void res.writeHead(401).end();
  const hit = routes[req.url!];
  if (!hit) return void res.writeHead(404, { 'content-type': 'application/json' }).end('{"statusCode":404}');
  if (mode !== 'ok') return void res.writeHead(mode).end('{}');
  const body = hit();
  res.writeHead(200).end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
});

const sender = { id: 1, isDestroyed: () => false, on() {}, once() {}, send: (ch: string, x: any) => void sent.push([ch, x]) };
const sent: Array<[string, any]> = [];
const event = { sender, senderFrame: { url: 'file:///app/dist/web-content.html', parent: null } };
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!(event, ...a);
const cams = (on: boolean) => listeners.get('telemetry-page:cams')!.forEach((f: any) => f(event, on));
const until = async <T>(what: string, fn: () => T | undefined | null | false): Promise<T> => {
  for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    const v = fn();
    if (v) return v;
  }
  throw new Error(`timed out: ${what}; asked ${seen.join(', ')}`);
};
const settled = () => until('body cams', () => sent.filter(([c]) => c === 'telemetry-page:cams').map(([, w]) => w).find((w) => w.status !== 'loading'));

before(async () => {
  await new Promise<void>((r) => server.listen(world.port, '127.0.0.1', r));
  world.token = TOKEN;
  registerTelemetryPageIpc();
});
after(() => {
  cams(false);
  void call('telemetry-page:watch', null);
  server.close();
  server.closeAllConnections();
});
beforeEach(() => {
  cams(false);
  void call('telemetry-page:watch', null);
  mode = 'ok';
  world.signedIn = true;
  seen.length = sent.length = world.log.length = 0;
  // another account: every list starts empty
  world.userId = `me-${Math.random()}`;
  listeners.get('auth-status-changed-internal')!.forEach((f: any) => f());
  sent.length = 0;
});

test('org people: my-orgs and the org board are asked under /api and the org mate shows', async () => {
  const people: any = await call('telemetry-page:people');
  assert.deepEqual(people.map((p: any) => [p.username, p.org]), [['Ava_Test', 'WING']]);
  assert.deepEqual(seen, ['/api/overlay/my-orgs', '/api/telemetry/board/org/WING']);
});

test('body cams: status, listing, picture and vitals are all asked under /api', async () => {
  cams(true);
  const w = await settled();
  assert.equal(w.status, 'ready');
  assert.deepEqual(w.people.map((p: any) => p.username), ['Ava_Test']);
  assert.equal(w.people[0].image, `data:image/jpeg;base64,${JPEG.toString('base64')}`);
  assert.ok(seen.includes('/api/telemetry/bodycam/org/WING/u-ava/frame'));
  assert.deepEqual(seen.filter((p) => !p.startsWith('/api/')), []);
});

test('an HTTP error is not "no connection": its own status with the code, for body cams and for a person', async () => {
  mode = 503;
  cams(true);
  const w = await settled();
  assert.deepEqual([w.status, w.httpStatus], ['server-error', 503]);
  await call('telemetry-page:watch', { userId: 'u-ava', org: 'WING', username: 'Ava_Test' });
  const f = await until('person frame', () => sent.find(([c]) => c === 'telemetry-page:person')?.[1]);
  assert.deepEqual([f.ok, f.reason, f.status], [false, 'server-error', 503]);
});

const roster = (...a: unknown[]) => listeners.get('telemetry-page:roster')!.forEach((f: any) => f(event, ...a));
test('Org and Party views: asked under /api only while shown', async () => {
  for (const [kind, name] of [['org', 'Ava_Test'], ['party', 'Cy_Test']] as const) {
    sent.length = 0;
    roster(kind, '');
    const r = await until(kind, () => sent.filter(([c]) => c === 'telemetry-page:roster').map(([, x]) => x).find((x) => x.status !== 'loading'));
    assert.deepEqual([r.kind, r.status, r.people.map((p: any) => p.name)], [kind, 'ready', [name]]);
    roster(null, '');
  }
  assert.deepEqual(seen, ['/api/overlay/my-orgs', '/api/telemetry/board/org/WING', '/api/overlay/party/me']);
});

test('failures are logged once per change, with status and route only', async () => {
  mode = 500;
  await call('telemetry-page:watch', { userId: 'u-ava', org: 'WING', username: 'Ava_Test' });
  await until('person frame', () => sent.find(([c]) => c === 'telemetry-page:person'));
  await call('telemetry-page:watch', { userId: 'u-ava', org: 'WING', username: 'Ava_Test' });
  await until('second frame', () => sent.filter(([c]) => c === 'telemetry-page:person').length > 1);
  assert.deepEqual(world.log.filter((l: string) => l.includes('/board/')), ['GET /api/telemetry/board/org/:tag failed: HTTP 500']);
  assert.ok(!/secret-test-token|WING|u-ava|Ava_Test/.test(world.log.join('\n')), world.log.join('\n'));
});

test('no answer at all is the only "no connection"', async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  try {
    cams(true);
    const w = await settled();
    assert.deepEqual([w.status, w.httpStatus], ['offline', undefined]);
  } finally {
    cams(false);
    await new Promise<void>((r) => server.listen(world.port, '127.0.0.1', r));
  }
});

test('figure colours: the page is told the setting', () => {
  assert.equal(call('telemetry-page:figure-colours'), 'voidlog');
  world.figureColours = 'real';
  assert.equal(call('telemetry-page:figure-colours'), 'real');
  delete world.figureColours;
});

// The live connection is opened by nobody else: without these calls no board update and no live picture ever arrives.
test('the live connection is asked for while a wall or the cams widget is on screen, and let go after', async () => {
  const holds = () => [...((world as any).holds ?? [])].sort();
  await call('telemetry-page:wall-open');
  assert.deepEqual(holds(), ['wall']);
  cams(true);
  assert.deepEqual(holds(), ['cams', 'wall']);
  cams(false);
  await call('telemetry-page:wall-close');
  assert.deepEqual(holds(), []);
  await call('telemetry-page:wall-open');
  world.userId = 'another';
  (world as any).renewed = [];
  listeners.get('auth-status-changed-internal')!.forEach((f: any) => f());
  assert.deepEqual((world as any).renewed, [true]);
  assert.deepEqual(holds(), []);
});

test("an event's page is not opened without a connection, or for anything but its id", async () => {
  world.connected = false;
  assert.equal(await call('event-page:event', '11111111-2222-3333-4444-555555555555'), false);
  world.connected = true;
  assert.equal(await call('event-page:event', '../settings'), false);
});
