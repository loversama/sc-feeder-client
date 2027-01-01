/** The local link with real sockets. */
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connect, createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { changeOn, type Post } from '../../electron/modules/location/marker-change';
import { readMarker } from '../../shared/display/marker';
import { RouteHolder } from '../../shared/location/route';
import { DisplayActs, type ActDeps } from '../../electron/modules/display/acts';
import { DisplayAnswers, STILL_MAX } from '../../electron/modules/display/answers';
import { sessionKeys } from '../../electron/modules/display/keys';
import { DisplayEveryone, EVERYONE_PATH, OPTIONS_PATH, ROLE_MS } from '../../electron/modules/display/everyone';
import { DisplayFigure, GEAR_FILE_MAX } from '../../electron/modules/display/figure';
import { DisplayLink, MAX_ASKS, MAX_STRANGERS, MAX_WAITING } from '../../electron/modules/display/link';
import { DisplayStore } from '../../electron/modules/display/store';
import { ACTS, ASKS, type OwnFrame } from '../../shared/display/protocol';

const freePort = () => new Promise<number>((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); }); });
const until = async (ok: () => unknown, what = 'it') => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`waited for ${what}`); };
const me = (more: Partial<OwnFrame> = {}): OwnFrame => ({ t: 'me', at: 1, status: 'streaming', cfg: true, channel: 'LIVE', fps: 10, lastFrameAt: 1, name: 'Test_Ava', account: '', look: 'default', figure: '', snapshot: {}, local: null, ...more });

async function setup(t: TestContext, o: { pairMs?: number; answers?: DisplayAnswers; acts?: DisplayActs; everyone?: DisplayEveryone } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'displays-'));
  const file = path.join(dir, 'displays.json');
  const port = await freePort();
  const follows: boolean[] = [];
  const asked: string[] = [];
  const make = () => new DisplayLink({
    store: new DisplayStore(file), appVersion: '9.9.9', port, pairMs: o.pairMs, acts: o.acts, everyone: o.everyone, whole: () => me({ events: [] }), follow: (on) => follows.push(on),
    answers: o.answers ?? { ask: async (what, tag) => (asked.push(`${what} ${tag}`), { status: 200, body: { what } }) },
  });
  const link = make();
  const open = new Set<WebSocket>();
  /** A display: what it hears, and whether it was let in at all. */
  const display = (headers: Record<string, string> = { origin: 'null' }, url = `ws://127.0.0.1:${port}/v1`) => {
    const ws = new WebSocket(url, { headers });
    open.add(ws);
    const d = { ws, heard: [] as any[], bytes: [] as Buffer[], closed: false, opened: false, say: (m: unknown) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)), ready: Promise.resolve() };
    ws.on('message', (x, bin) => (bin ? d.bytes.push(x as Buffer) : d.heard.push(JSON.parse(String(x)))));
    ws.on('error', () => undefined);
    ws.on('close', () => (d.closed = true));
    d.ready = new Promise((done) => { ws.on('open', () => { d.opened = true; done(); }); ws.on('close', () => done()); });
    return d;
  };
  const paired = async (l = link) => {
    await l.setOn(true);
    await l.pair(true);
    const d = display();
    await d.ready;
    d.say({ t: 'hello', name: 'iCUE' });
    await until(() => l.state().waiting.length, 'the number');
    l.allow(l.state().waiting[0].id);
    await until(() => d.heard.some((m) => m.t === 'ok'), 'ok');
    return { d, key: d.heard.find((m) => m.t === 'key').key as string };
  };
  t.after(async () => { for (const ws of open) ws.terminate(); await link.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { link, make, display, paired, follows, asked, port, file };
}

test('on, but nothing listens before the player adds a display; off closes it', async (t) => {
  const { link, display, paired } = await setup(t);
  await link.setOn(true);
  assert.equal(link.listening, false);
  const none = display();
  await none.ready;
  assert.equal(none.opened, false);
  const { d } = await paired();
  await link.pair(false);
  assert.equal(link.listening, true, 'stays open for the display that was added');
  await link.setOn(false);
  await until(() => d.closed);
  assert.equal(link.listening, false);
  await link.pair(true);
  assert.equal(link.listening, false, 'adding does nothing while it is off');
});

test('websites and other names for this PC are refused before a word is said', async (t) => {
  const { link, display, port } = await setup(t);
  await link.setOn(true);
  await link.pair(true);
  const tries: [Record<string, string>, string?][] = [
    [{ origin: 'https://evil.example' }], [{ origin: 'http://localhost:3000' }], [{ origin: `http://127.0.0.1:${port}` }], [{ origin: 'https://voidlog.gg' }], [{ origin: 'chrome-extension://abc' }],
    [{ origin: 'null', host: 'evil.example' }], [{ origin: 'null', host: `evil.example:${port}` }], [{ origin: 'null', host: 'localhost' }], [{ origin: 'null' }, `ws://127.0.0.1:${port}/`],
  ];
  for (const [h, url] of tries) {
    const d = display(h, url);
    await d.ready;
    assert.equal(d.opened, false, JSON.stringify(h));
  }
  const plain = await fetch(`http://127.0.0.1:${port}/v1`);
  assert.deepEqual([plain.status, plain.headers.get('access-control-allow-origin'), await plain.text()], [404, null, '']);
  for (const h of [{ origin: 'null' }, { origin: 'file://' }, {}]) {
    const d = display(h as Record<string, string>);
    await d.ready;
    assert.equal(d.opened, true, JSON.stringify(h));
  }
});

test('nothing but a number before Allow, and only while the player is adding displays', async (t) => {
  const { link, display, paired, follows, asked } = await setup(t);
  const { key } = await paired();
  await link.pair(false);
  // a hidden frame on a website looks like this
  const frame = display();
  await frame.ready;
  frame.say({ t: 'hello' });
  await until(() => frame.closed);
  assert.deepEqual(frame.heard, [{ t: 'no', why: 'pair' }]);
  assert.equal(link.state().waiting.length, 0);

  await link.pair(true);
  const w = display();
  await w.ready;
  w.say({ t: 'hello', name: 'iCUE' });
  await until(() => w.heard.length);
  assert.deepEqual(w.heard, [{ t: 'code', code: link.state().waiting[0].code }]);
  link.push(me());
  w.say({ t: 'show', on: true });
  await until(() => w.closed, 'thrown out for asking too early');
  assert.equal(w.heard.length, 1);
  assert.deepEqual([follows, asked], [[], []]);

  const wrong = display();
  await wrong.ready;
  wrong.say({ t: 'hello', key: key.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) });
  await until(() => wrong.closed);
  assert.deepEqual(wrong.heard, [{ t: 'no', why: 'removed' }]);
});

test('the key lets it in again after a restart; only its hash is on disk; Remove ends it at once', async (t) => {
  const { link, make, display, paired, file } = await setup(t);
  const { key } = await paired();
  assert.ok(!fs.readFileSync(file, 'utf8').includes(key));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o77, 0);
  await link.stop();
  const second = make();
  t.after(() => second.stop());
  await second.setOn(true);
  const d = display();
  await d.ready;
  d.say({ t: 'hello', key });
  await until(() => d.heard.length);
  assert.deepEqual(d.heard, [{ t: 'ok', app: '9.9.9', asks: [...ASKS], acts: [] }]);
  assert.deepEqual(second.state().displays.map((x) => [x.name, x.connected]), [['iCUE', true]]);
  await second.remove(second.state().displays[0].id);
  await until(() => d.closed);
  assert.deepEqual(d.heard.at(-1), { t: 'no', why: 'removed' });
  assert.equal(second.listening, false);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), '[]');
});

test('Remove ends the connection even when the file cannot be written, says so, and works the next time', async (t) => {
  const { link, paired, file } = await setup(t);
  const { d } = await paired();
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; });
  fs.renameSync = () => { throw Object.assign(new Error('in use'), { code: 'EBUSY' }); };
  const { id } = link.state().displays[0];
  await link.remove(id);
  await until(() => d.closed);
  assert.match(link.state().problem, /could not be removed/);
  assert.deepEqual(link.state().displays.map((x) => [x.id, x.connected]), [[id, false]], 'still listed: it is still in the file');
  fs.renameSync = rename;
  await link.remove(id);
  assert.deepEqual([link.state().problem, link.state().displays, fs.readFileSync(file, 'utf8').trim()], ['', [], '[]']);
});

test('off closes the port for good, whatever a refused program leaves open', async (t) => {
  const { link, port } = await setup(t);
  await link.setOn(true);
  await link.pair(true);
  const s = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  t.after(() => s.destroy());
  s.on('error', () => undefined);
  let said = '';
  s.on('data', (x) => (said += x));
  s.write(`GET /v1 HTTP/1.1\r\nHost: evil.example\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\n\r\n`);
  await until(() => said.includes('403'));
  const at = Date.now();
  await link.setOn(false);
  assert.ok(Date.now() - at < 1000);
  await link.setOn(true);
  await link.pair(true);
  assert.equal(link.listening, true);
});

test('silent frames and frames that wait keep neither a paired display nor a new one out', async (t) => {
  const { link, display, paired } = await setup(t);
  const { key } = await paired();
  const silent = Array.from({ length: MAX_STRANGERS + 6 }, () => display());
  await Promise.all(silent.map((d) => d.ready));
  await until(() => silent.filter((d) => d.closed).length >= 6);
  const back = display();
  await back.ready;
  back.say({ t: 'hello', key });
  await until(() => back.heard.some((m) => m.t === 'ok'));
  for (const d of silent) d.ws.terminate();
  const frames = Array.from({ length: MAX_WAITING }, () => display());
  for (const d of frames) { await d.ready; d.say({ t: 'hello' }); }
  await until(() => link.state().waiting.length === MAX_WAITING);
  const widget = display({ origin: 'file://' });
  await widget.ready;
  widget.say({ t: 'hello', name: 'iCUE' });
  await until(() => widget.heard.length);
  assert.equal(widget.heard[0].t, 'code');
  assert.equal(link.state().waiting.length, MAX_WAITING);
});

test('files a display does not take in are not piled up', async (t) => {
  let given = 0;
  const answers = { ask: async () => (given++, await new Promise((r) => setTimeout(r, 5)), { status: 200, bytes: new Uint8Array(4 * 1024 * 1024) }) } as unknown as DisplayAnswers;
  const { paired } = await setup(t, { answers });
  const { d } = await paired();
  d.ws.pause();
  for (let i = 0; i < 100; i++) d.say({ t: 'ask', id: i, what: 'gear', file: 'a.b' });
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(given <= MAX_ASKS, `${given} read`);
  d.ws.resume();
  await until(() => d.bytes.length + d.heard.filter((m) => m.t === 're').length === 100);
  assert.ok(d.heard.some((m) => m.status === 503) && d.bytes.length < 12, `${d.bytes.length} sent`);
  d.say({ t: 'ask', id: 200, what: 'gear', file: 'a.b' });
  await until(() => d.bytes.some((b) => b.readUInt32BE(0) === 200), 'files again once it reads');
});

test('data goes to displays on screen only, and is collected for nobody else', async (t) => {
  const { link, paired, follows, asked } = await setup(t);
  const { d } = await paired();
  link.push(me({ name: 'not yet' }));
  d.say({ t: 'show', on: true });
  await until(() => d.heard.some((m) => m.t === 'me'));
  link.push(me({ name: 'second' }));
  await until(() => d.heard.at(-1).name === 'second');
  assert.ok(!d.heard.some((m) => m.name === 'not yet'));
  d.say({ t: 'ask', id: 7, what: 'board', tag: 'VOID' });
  await until(() => d.heard.at(-1).t === 're');
  assert.deepEqual([d.heard.at(-1), asked], [{ t: 're', id: 7, status: 200, body: { what: 'board' } }, ['board VOID']]);
  d.say({ t: 'show', on: false });
  await until(() => follows.length === 2);
  d.say({ t: 'show', on: true });
  await until(() => follows.length === 3);
  d.ws.close();
  await until(() => follows.length === 4);
  assert.deepEqual(follows, [true, false, true, false]);
});

test('noise, big messages and floods end the connection; waiting displays are few and time out', async (t) => {
  const { link, display, paired } = await setup(t, { pairMs: 700 });
  const bad = ['x', '{"t":"ask","id":1,"what":"token"}', JSON.stringify({ t: 'hello', name: 'a'.repeat(5000) })];
  await link.setOn(true);
  await link.pair(true);
  for (const m of bad) {
    const d = display();
    await d.ready;
    d.say(m);
    await until(() => d.closed, m.slice(0, 30));
  }
  const many = Array.from({ length: MAX_WAITING + 1 }, () => display());
  for (const d of many) { await d.ready; d.say({ t: 'hello' }); }
  await until(() => many.every((d) => d.heard.length));
  assert.deepEqual(many.at(-1)!.heard, [{ t: 'no', why: 'busy' }]);
  assert.equal(new Set(link.state().waiting.map((w) => w.code)).size, MAX_WAITING);
  await until(() => many.every((d) => d.closed), 'the end of adding');
  assert.deepEqual([link.state().pairing, link.listening], [false, false]);
  const { d } = await paired();
  for (let i = 0; i < 200; i++) d.say({ t: 'show', on: true });
  await until(() => d.closed, 'the flood');
});

test('a port in use is said in Settings', async (t) => {
  const { link, port } = await setup(t);
  const other = createServer();
  await new Promise<void>((done) => other.listen(port, '127.0.0.1', done));
  await link.setOn(true);
  await link.pair(true);
  assert.match(link.state().problem, /Another program/);
  assert.equal(link.listening, false);
  await new Promise((done) => other.close(done));
  await link.pair(true);
  assert.deepEqual([link.state().problem, link.listening], ['', true]);
});

test('questions: one request for several displays, stills by key only, nothing kept of another account', async (t) => {
  let now = 0;
  let signedIn = true;
  const gets: string[] = [];
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2]);
  let still = jpeg;
  let status = 200;
  const key = sessionKeys();
  const answers = new DisplayAnswers({
    key, now: () => now, isSignedIn: () => signedIn,
    get: async (p) => (gets.push(p), { status, body: { players: [], frames: [{ userId: 'user-0002', username: 'Test_Bo', at: '2026-01-01T00:00:00Z' }] } }),
    getBytes: async (p) => (gets.push(p), { status: 200, bytes: still }),
  });
  const { paired } = await setup(t, { answers });
  await Promise.all([answers.ask('board', 'VOID', ''), answers.ask('board', 'void', '')]);
  assert.deepEqual(gets.splice(0), ['/telemetry/board/org/VOID']);
  now += 5000;
  await answers.ask('board', 'VOID', '');
  assert.equal(gets.splice(0).length, 1);
  await Promise.all([answers.ask('people', '', ''), answers.ask('people', '', '')]);
  assert.deepEqual(gets.splice(0), ['/starmap/people?scope=shared']);

  const who = key.person('user-0002');
  assert.deepEqual(await answers.ask('cam', '', who), { status: 404 }, 'not listed yet');
  now += 20_000;
  await answers.ask('cams', 'VOID', '');
  const { d } = await paired();
  d.say({ t: 'ask', id: 9, what: 'cam', who });
  await until(() => d.bytes.length);
  assert.deepEqual([...d.bytes[0]], [0, 0, 0, 9, ...jpeg]);
  assert.deepEqual(gets.splice(0), ['/telemetry/bodycam/org/VOID', '/telemetry/bodycam/org/VOID/user-0002/frame']);
  still = new Uint8Array(STILL_MAX + 1).fill(0xff);
  now += 20_000;
  assert.equal((await answers.ask('cam', '', who)).status, 415);

  status = 429;
  await answers.ask('orgs', '', '');
  gets.length = 0;
  now += 59_000;
  assert.equal((await answers.ask('orgs', '', '')).status, 429);
  assert.equal(gets.length, 0, 'waits a minute after a 429');

  answers.forget();
  now += 20_000;
  assert.deepEqual(await answers.ask('cam', '', who), { status: 404 });
  signedIn = false;
  assert.deepEqual(await answers.ask('orgs', '', ''), { status: 401 });
});

test('the figure: only files of the figure answered last, this body only, and nothing with 3D off', async (t) => {
  const file = (n: string) => ({ file: `${n}.0123456789ab.bin`, bytes: 3, sha256: 'x' });
  let on = true;
  let worn = 'test_armor_core_01';
  let size = 3;
  let asked = 0;
  const figure = new DisplayFigure({
    kit: () => ({ slots: { core: { cls: worn, name: 'Test Core', lost: false, id: '877609015558' } as any, helmet: null }, helmetAt: 'head', handFrom: null, lost: false, fullAt: '2026-01-01T00:00:00Z', injuries: { armL: { tier: 2, at: '2026-01-01T00:00:00Z' } } }),
    name: (cls) => cls, body: () => 'f', real: () => false, on: () => on, pending: () => [`${worn}.f`, 'somebody_elses_01.m'],
    models: () => ({
      set: async (classes) => (asked++, { items: { [String(classes[0])]: { slot: 'core', name: 'Test Core', paint: ['ffffff'], files: { m: file('m_core'), f: file(`f_${classes[0]}`) } } }, bodies: { m: file('body_m'), f: file('body_f') } }),
      file: async () => new Uint8Array(size).fill(7),
    }),
  });
  const answers = new DisplayAnswers({ key: sessionKeys(), isSignedIn: () => false, get: async () => null, getBytes: async () => null, figure });
  const { paired } = await setup(t, { answers });
  const { d } = await paired();
  const ask = async (id: number, more: object) => { d.say({ t: 'ask', id, ...more }); await until(() => d.heard.some((m) => m.t === 're' && m.id === id) || d.bytes.some((b) => b.readUInt32BE(0) === id)); return d.heard.find((m) => m.t === 're' && m.id === id); };
  const core = `f_${worn}.0123456789ab.bin`;
  assert.equal((await ask(1, { what: 'gear', file: core })).status, 404, 'no figure asked for yet');
  const { body } = await ask(2, { what: 'figure' });
  assert.deepEqual([body.on, body.body, body.waits, body.set.items[worn].files, Object.keys(body.set.bodies)], [true, 'f', [`${worn}.f`], { f: { file: core } }, ['f']]);
  assert.ok(!JSON.stringify(body).includes('877609015558'));
  assert.equal(await ask(3, { what: 'gear', file: core }), undefined);
  assert.deepEqual([...d.bytes[0]], [0, 0, 0, 3, 7, 7, 7]);
  assert.equal((await ask(4, { what: 'gear', file: 'm_core.0123456789ab.bin' })).status, 404, 'the other body');
  size = GEAR_FILE_MAX + 1;
  assert.equal((await ask(5, { what: 'gear', file: core })).status, 404, 'too large');
  size = 3;
  worn = 'test_other_core_01';
  const rev = figure.rev;
  figure.changed();
  assert.notEqual(figure.rev, rev);
  await ask(6, { what: 'figure' });
  assert.equal((await ask(7, { what: 'gear', file: core })).status, 404, 'taken off');
  on = false;
  asked = 0;
  const flat = (await ask(8, { what: 'figure' })).body;
  assert.deepEqual([flat.on, flat.set, flat.waits, asked, flat.kit.slots.core.cls], [false, { items: {}, bodies: {} }, [], 0, worn]);
  assert.equal((await ask(9, { what: 'gear', file: `f_${worn}.0123456789ab.bin` })).status, 404);
  // a way out of the folder is no name at all
  d.say({ t: 'ask', id: 10, what: 'gear', file: '../displays.json' });
  await until(() => d.closed);
});

test("a mate's figure: only of the gear their board shares, and nothing after signing out", async () => {
  const file = (n: string) => ({ file: `${n}.0123456789ab.bin`, bytes: 3, sha256: 'x' });
  const mine: boolean[] = [];
  let signedIn = true;
  let players: object[] = [{ userId: 'user-0002', username: 'Test_Bo', gear: { slots: { core: 'test_core_01' }, body: 'f' } }, { userId: 'user-0003', username: 'Test_Cy' }];
  const figure = new DisplayFigure({
    kit: () => undefined, name: (cls) => `Name of ${cls}`, body: () => 'm', real: () => false, on: () => true, pending: () => [],
    models: () => ({
      set: async (classes, _body, own) => (mine.push(own === true), { items: Object.fromEntries(classes.map((c) => [c, { slot: 'core', name: c, paint: [], files: { f: file(`f_${c}`) } }])), bodies: { f: file('body_f') } }) as any,
      file: async () => new Uint8Array(3),
    }),
  });
  const key = sessionKeys();
  let now = 0;
  const asked: string[] = [];
  const answers = new DisplayAnswers({ key, now: () => now, isSignedIn: () => signedIn, get: async (p) => (asked.push(p), { status: 200, body: p.includes('bodycam') ? { frames: [{ userId: 'user-0002', username: 'Test_Bo', at: '2026-01-01T00:00:00Z', ageMs: 5 }] } : { players } }), getBytes: async (p) => (asked.push(p), { status: 200, bytes: new Uint8Array([0xff, 0xd8, 1]) }), figure });
  const [bo, cy] = [key.person('user-0002'), key.person('user-0003')];
  const core = 'f_test_core_01.0123456789ab.bin';
  assert.equal((await answers.ask('figure', '', bo)).status, 404, 'no board was asked for yet');
  await answers.ask('party', '', '');
  const { body } = (await answers.ask('figure', '', bo)) as { body: any };
  assert.deepEqual([body.body, body.kit.slots.core.name, body.set.items.test_core_01.files.f.file, mine], ['f', 'Name of test_core_01', core, [false]]);
  assert.equal((await answers.ask('gear', '', '', core)).status, 200);
  assert.equal((await answers.ask('figure', '', cy)).status, 404, 'shares no gear');
  assert.equal((await answers.ask('figure', '', 'user-0002')).status, 404, 'an account id is no key');
  // the party's cams, by the party's own way
  await answers.ask('cams', '', '');
  assert.equal((await answers.ask('cam', '', bo)).status, 200);
  assert.deepEqual(asked.slice(-2), ['/telemetry/bodycam/party', '/telemetry/bodycam/party/user-0002/frame']);
  // no longer shared: no longer answered
  players = [];
  now = 10_000;
  await answers.ask('party', '', '');
  assert.equal((await answers.ask('figure', '', bo)).status, 404);
  signedIn = false;
  answers.forget();
  assert.equal((await answers.ask('gear', '', '', core)).status, 404);
});

const MARKER = { id: 'marker-0001', icon: 'flag', spot: { name: 'Camp', system: 'stanton', body: 'hurston', lat: 10, lon: 20 } };
const actsWith = (over: Partial<ActDeps> = {}) => {
  const did: unknown[] = [];
  const acts = new DisplayActs({
    isSignedIn: () => true, route: () => null, setRoute: (x) => (did.push(['route', x]), 'ok'), markers: async () => [MARKER as any],
    change: async (id, m, may) => (may() ? (did.push(['marker', id, m]), 200) : 403), ...over,
  });
  return { acts, did };
};

test('a new display only reads: route and markers are refused until the player allows that one, and again right after', async (t) => {
  const { acts, did } = actsWith();
  const { link, paired, display, file } = await setup(t, { acts });
  const { d, key } = await paired();
  const other = display();
  await other.ready;
  other.say({ t: 'hello' });
  await until(() => link.state().waiting.length);
  link.allow(link.state().waiting[0].id);
  let id = 0;
  const say = async (x: typeof d, m: object) => { const n = ++id; x.say({ id: n, ...m }); await until(() => x.heard.some((h) => h.t === 're' && h.id === n)); return x.heard.find((h) => h.t === 're' && h.id === n); };
  const all = [{ t: 'ask', what: 'route' }, { t: 'ask', what: 'markers' }, { t: 'do', what: 'route', value: null }, { t: 'do', what: 'marker', value: MARKER }, { t: 'do', what: 'unmark', value: MARKER.id }];
  assert.deepEqual(d.heard.find((m) => m.t === 'ok').acts, []);
  for (const m of all) assert.equal((await say(d, m)).status, 403);
  assert.deepEqual(did, []);

  const [one] = link.state().displays;
  assert.equal(one.acts, false);
  link.setMay(one.id, 'acts', true);
  await until(() => d.heard.some((m) => m.t === 'may'));
  assert.deepEqual(d.heard.at(-1), { t: 'may', acts: [...ACTS] });
  for (const m of all) assert.equal((await say(d, m)).status, 200);
  assert.deepEqual(did, [['route', null], ['marker', MARKER.id, MARKER], ['marker', MARKER.id, null]]);
  for (const m of all) assert.equal((await say(other, m)).status, 403, 'the other display was not allowed to');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).map((x: any) => x.acts), [true, undefined]);

  // kept over a reconnect, and gone with the switch even when the file cannot be written
  const back = display();
  await back.ready;
  back.say({ t: 'hello', key });
  await until(() => back.heard.length);
  assert.deepEqual(back.heard[0].acts, [...ACTS]);
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; });
  fs.renameSync = () => { throw new Error('in use'); };
  link.setMay(one.id, 'acts', false);
  fs.renameSync = rename;
  assert.deepEqual([link.state().displays[0].acts, /could not be saved/.test(link.state().problem)], [false, true]);
  for (const m of all) assert.equal((await say(back, m)).status, 403);
  assert.equal(did.length, 3);
});

test('acting before the key ends the connection; a long text only after it', async (t) => {
  const { acts, did } = actsWith();
  const { link, display, paired } = await setup(t, { acts });
  const { d } = await paired();
  link.setMay(link.state().displays[0].id, 'acts', true);
  const early = display();
  await early.ready;
  early.say({ t: 'do', id: 1, what: 'route', value: null });
  await until(() => early.closed);
  d.say({ t: 'do', id: 1, what: 'route', value: { pad: 'x'.repeat(30_000) } });
  await until(() => d.heard.some((m) => m.t === 're'));
  assert.equal(did.length, 1);
  d.say({ t: 'do', id: 2, what: 'route', value: { pad: 'x'.repeat(41_000) } });
  await until(() => d.closed);
  assert.equal(did.length, 1);
});

test('what a display may set: checked markers of the player, no automatic ones, no route to a person, not too many', async () => {
  let now = 0;
  const { acts, did } = actsWith({ now: () => now });
  const yes = () => true;
  const status = async (what: any, value: unknown, may = yes) => (await acts.act(what, value, may)).status;
  assert.equal(await status('route', { v: 1, target: { kind: 'person' } }), 400);
  for (const bad of [null, 'x', { ...MARKER, id: 'moment-ship' }, { ...MARKER, id: 'moments-off' }, { ...MARKER, id: '../../x' }, { ...MARKER, spot: { ...MARKER.spot, lat: 'x' } }, { ...MARKER, spot: { ...MARKER.spot, name: '\u0000 ' } }, { ...MARKER, spot: { ...MARKER.spot, system: 'sol' } }]) assert.equal(await status('marker', bad), 400);
  for (const bad of ['death-1800000000000', 'moment-ship', 'moments-off', 7, null, { id: MARKER.id }]) assert.equal(await status('unmark', bad), 400);
  assert.deepEqual(did, []);
  assert.equal(await status('marker', { ...MARKER, shared: true, to: ['VOID'], spot: { ...MARKER.spot, extra: 1 } }), 200);
  assert.deepEqual(did, [['marker', MARKER.id, MARKER]], 'nothing but the known fields');
  assert.deepEqual(readMarker({ ...MARKER, spot: { ...MARKER.spot, place: 'Newer_Place-1' } })?.spot.place, 'Newer_Place-1', 'a place this app does not know stays');
  assert.equal(await status('marker', MARKER, () => false), 403);
  for (let i = 0; i < 9; i++) await status('unmark', MARKER.id);
  assert.equal(await status('unmark', MARKER.id), 429);
  now += 60_000;
  assert.equal(await status('unmark', MARKER.id), 200);
  assert.equal((await new DisplayActs({ ...actsWith().acts, isSignedIn: () => false, route: () => null, setRoute: () => 'soon', markers: async () => null, change: async () => 200 }).act('marker', MARKER, yes)).status, 401);
});

test('a marker is changed only by the request that refuses shared ones', async () => {
  const sent: any[] = [];
  const run = async (status: number, body: any, marker: any = null) => {
    sent.length = 0;
    const post: Post = async (path, b) => (sent.push([path, b]), { ok: status === 200, status, json: async () => body });
    return (await changeOn(post, 'user-0001', MARKER.id, marker)).status;
  };
  const no = (why: string) => ({ markers: [], refused: [{ id: MARKER.id, why }] });
  assert.equal(await run(200, { markers: [], refused: [] }, MARKER), 200);
  assert.deepEqual(sent, [['private', { owner: 'user-0001', change: { id: MARKER.id, age: 1, marker: { spot: MARKER.spot, icon: 'flag' } } }]]);
  assert.equal(await run(200, { markers: [], refused: [] }), 200);
  assert.deepEqual(sent[0][1].change, { id: MARKER.id, age: 1, gone: true });
  assert.deepEqual([await run(200, no('shared')), await run(200, no('limit')), await run(200, no('bad'))], [409, 507, 400]);
  assert.deepEqual([await run(404, null), await run(401, null), await run(429, null), await run(500, null), await run(200, null)], [501, 401, 429, 502, 502]);
});

test('a permission taken away that could not be written goes into the file with the next thing saved', async (t) => {
  const { link, paired, file } = await setup(t, { acts: actsWith().acts });
  await paired();
  await paired();
  const [one, two] = link.state().displays;
  link.setMay(one.id, 'acts', true);
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; });
  fs.renameSync = () => { throw new Error('in use'); };
  link.setMay(one.id, 'acts', false);
  assert.match(link.state().problem, /could not be saved/);
  fs.renameSync = rename;
  link.setMay(two.id, 'acts', true);
  assert.equal(link.state().problem, '');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).map((x: any) => x.acts), [undefined, true]);
});

test('off or gone: what a display asked for before is not done any more', async (t) => {
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const done: string[] = [];
  const { acts } = actsWith({ change: async (id, _m, may) => { await held; if (!may()) return 403; done.push(id); return 200; } });
  const { link, paired } = await setup(t, { acts });
  const { d } = await paired();
  link.setMay(link.state().displays[0].id, 'acts', true);
  d.say({ t: 'do', id: 1, what: 'unmark', value: MARKER.id });
  await new Promise((r) => setTimeout(r, 50));
  await link.setOn(false);
  go();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(done, []);
});

test('a route from a display: a person\'s is not ended, the held one not changed behind the page, ten a minute', async () => {
  const to = { name: 'Camp', system: 'stanton', body: 'hurston', lat: 1, lon: 2 };
  const route = (id: string, rev = 1, kind = 'ground') => ({ v: 1, id, rev, target: { ...to, kind }, steps: [{ kind: 'ground', say: 'Fly to Camp', to }] });
  const h = new RouteHolder();
  assert.equal(h.set(route('person-0001', 1, 'person'), 1000), true);
  assert.equal(h.setFromDisplay(null, 2000), 'person');
  assert.equal(h.setFromDisplay(route('display-01'), 3000), 'ok');
  assert.equal(h.setFromDisplay(route('display-01', 2), 4000), 'bad');
  assert.equal(h.setFromDisplay(route('display-01'), 5000), 'ok');
  assert.equal(h.setFromDisplay(route('display-02', 1, 'person'), 6000), 'bad');
  assert.equal(h.setFromDisplay(route('display-03'), 5100), 'soon');
  assert.equal(h.setFromDisplay(null, 7000), 'ok');
  assert.equal(h.run, null);
  const { acts } = actsWith({ now: () => 0 });
  const got = [];
  for (let i = 0; i < 11; i++) got.push((await acts.act('route', route(`display-1${i}`), () => true)).status);
  assert.deepEqual(got, [...Array(10).fill(200), 429]);
  assert.equal((await acts.act('route', null, () => true)).status, 200, 'ending one always goes');
});

/** A server that knows who is an admin, and an app that is signed in to it. */
function adminServer() {
  const at = new Date().toISOString();
  const s = { admin: true, status: 200, account: 'x-ava' as string | null, now: 1_000_000, paths: [] as string[], hold: null as Promise<void> | null, link: null as DisplayLink | null };
  const everyone = new DisplayEveryone({
    account: () => s.account, key: sessionKeys(), now: () => s.now, changed: () => s.link?.roleChanged(),
    get: async (path) => {
      s.paths.push(path);
      const { admin, status } = s;
      if (path === OPTIONS_PATH) return { status: 200, body: { orgs: [], ...(admin ? { admin: true } : {}) } };
      await s.hold;
      return admin ? { status, body: { generatedAt: at, total: 1, people: [{ id: 'x1', name: 'Test_Bo', via: ['admin'], position: null, signal: 'live' }] } } : { status: 400, body: null };
    },
  });
  return { s, everyone, lists: () => s.paths.filter((p) => p === EVERYONE_PATH).length };
}
const last = (d: { heard: any[] }, t: string) => d.heard.filter((m) => m.t === t).at(-1);
let asks = 100;
const askAll = async (d: { heard: any[]; say: (m: unknown) => void }) => { const id = ++asks; d.say({ t: 'ask', id, what: 'everyone' }); await until(() => d.heard.some((m) => m.t === 're' && m.id === id)); return d.heard.find((m) => m.t === 're' && m.id === id); };

test('the admin list: not there for a new display, only for the one it is switched on for, and gone when switched off', async (t) => {
  const { s, everyone, lists } = adminServer();
  const { link, paired, file } = await setup(t, { everyone });
  s.link = link;
  await everyone.look();
  const { d } = await paired();
  const { d: other } = await paired();
  const id = link.state().displays[0].id;
  assert.equal(link.state().admin, true);
  assert.deepEqual([last(d, 'ok').sees, last(d, 'ok').asks.includes('everyone')], [undefined, false]);
  assert.equal((await askAll(d)).status, 403);
  // the switch for route and markers is another one
  link.setMay(id, 'acts', true);
  assert.equal((await askAll(d)).status, 403);
  assert.equal(lists(), 0, 'the server was not even asked');

  link.setMay(id, 'everyone', true);
  await until(() => last(d, 'may').sees);
  assert.deepEqual(last(d, 'may').sees, ['everyone']);
  const got = await askAll(d);
  assert.deepEqual([got.status, got.body.total, got.body.people[0].name], [200, 1, 'Test_Bo']);
  assert.equal((await askAll(d)).status, 200);
  assert.equal(lists(), 1, 'asked again at once: from what is held');
  assert.equal((await askAll(other)).status, 403);
  assert.match(fs.readFileSync(file, 'utf8'), /"everyone": "[0-9a-f]{64}"/);

  link.setMay(id, 'everyone', false);
  assert.equal((await askAll(d)).status, 403);
  assert.deepEqual([last(d, 'may').sees, last(d, 'may').acts.length > 0], [undefined, false]);
  assert.equal(link.state().displays[0].acts, true, 'the other switch is as it was');
});

test('the admin list: only the server says who is an admin', async (t) => {
  const { s, everyone, lists } = adminServer();
  const { link, paired } = await setup(t, { everyone });
  s.link = link;
  s.admin = false;
  await everyone.look();
  const { d } = await paired();
  const id = link.state().displays[0].id;
  assert.equal(link.state().admin, false);
  link.setMay(id, 'everyone', true);
  assert.equal(link.state().displays[0].everyone, false, 'cannot be switched on');

  s.admin = true;
  s.now += ROLE_MS;
  await everyone.look();
  link.setMay(id, 'everyone', true);
  assert.equal((await askAll(d)).status, 200);
  // the role is taken away: the server's refusal ends it here too, before the role is asked for again
  s.admin = false;
  s.now += 10_000;
  assert.equal((await askAll(d)).status, 403);
  assert.equal(link.state().admin, false);
  await until(() => last(d, 'may') && !last(d, 'may').sees);
  const before = lists();
  assert.equal((await askAll(d)).status, 403);
  assert.equal(lists(), before);
});

test('the admin list: another account gets nothing of the last one, also not an answer on its way', async (t) => {
  const { s, everyone } = adminServer();
  const { link, paired } = await setup(t, { everyone });
  s.link = link;
  await everyone.look();
  const { d } = await paired();
  link.setMay(link.state().displays[0].id, 'everyone', true);
  let go = () => {};
  s.hold = new Promise((done) => (go = done));
  d.say({ t: 'ask', id: 7, what: 'everyone' });
  await until(() => s.paths.includes(EVERYONE_PATH));
  s.admin = false;
  everyone.forget();
  go();
  await until(() => d.heard.some((m) => m.t === 're' && m.id === 7));
  const late = d.heard.find((m) => m.t === 're' && m.id === 7);
  assert.deepEqual([[401, 403].includes(late.status), late.body], [true, undefined]);
  await everyone.look();
  assert.equal((await askAll(d)).status, 403);
  s.account = null;
  assert.equal(link.state().admin, false);
});

test('the admin list: the switch belongs to the account that used it', async (t) => {
  const { s, everyone, lists } = adminServer();
  const { link, make, paired, file } = await setup(t, { everyone });
  s.link = link;
  const change = (to: string | null) => { s.account = to; everyone.forget(); link.accountChanged(); };
  await everyone.look();
  const { d } = await paired();
  const id = link.state().displays[0].id;
  link.setMay(id, 'acts', true);
  link.setMay(id, 'everyone', true);
  assert.equal((await askAll(d)).status, 200);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /x-ava/, 'the file names no account');

  // signed out: nothing is shown; the same account again: as it was
  change(null);
  assert.equal(link.state().displays[0].everyone, false);
  await until(() => !last(d, 'may').sees, 'the display to be told');
  change('x-ava');
  await everyone.look();
  assert.equal((await askAll(d)).status, 200);

  // another app start with another admin: not theirs, also when nobody told of the change
  s.account = 'x-cy';
  assert.equal(make().state().displays[0].everyone, false);
  assert.equal(everyone.admin, false, 'the role was the last account\'s');

  // another admin signs in: off, and the first one has to switch it on again
  const before = lists();
  change('x-cy');
  await everyone.look();
  assert.deepEqual([link.state().admin, link.state().displays[0].everyone, link.state().displays[0].acts], [true, false, true]);
  assert.equal((await askAll(d)).status, 403);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].everyone, undefined);
  change('x-ava');
  await everyone.look();
  assert.equal((await askAll(d)).status, 403);
  assert.equal(lists(), before, 'the server was not asked for the list');
});

test('a permission that could not be written as taken away does not take another one with it', async (t) => {
  const { s, everyone } = adminServer();
  const { link, paired, file } = await setup(t, { everyone });
  s.link = link;
  await everyone.look();
  await paired();
  const id = link.state().displays[0].id;
  link.setMay(id, 'acts', true);
  link.setMay(id, 'everyone', true);
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; });
  fs.renameSync = () => { throw Object.assign(new Error('in use'), { code: 'EBUSY' }); };
  link.setMay(id, 'everyone', false);
  assert.equal(link.state().displays[0].everyone, false, 'holds at once');
  fs.renameSync = rename;
  await link.setOn(false); // written now
  const [kept] = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([kept.acts, kept.everyone], [true, undefined]);
});
