/** The 5.0.205 fields: read correctly, remembered where the game sends them once, and never leaving this PC. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as grpc from '@grpc/grpc-js';
import session from '../telemetry/fixtures/session.json';
import { encodeFull } from '../telemetry/full-frame';
import { decodeLocal } from '../../electron/modules/telemetry/local-schema';
import { LocalTelemetry } from '../../electron/modules/telemetry/local-telemetry';
import { etaText, farText, lightText, placeText } from '../../src/telemetry/widgets/local-format';
import { TelemetryPageFeed, type FeedSource } from '../../electron/modules/telemetry/page-feed';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';
import { TelemetryRecorder } from '../../electron/modules/telemetry/telemetry-recorder';
import { loadTelemetryRoot, TELEMETRY_PACKAGE, TELEMETRY_SERVICE } from '../../electron/modules/telemetry/telemetry-client';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';

const frames = expandSession(session as unknown as SessionFixture);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const T0 = 1_800_000_000_000;

/** Through the wire format, like the real thing. */
const play = (l: LocalTelemetry, from: number, to: number) => {
  for (const f of frames) if (f.t >= from * 1000 && f.t <= to * 1000) l.apply(decodeLocal(encodeFull(f.frame, f.local)), T0 + f.t);
};

test('contract: details come once and are remembered; another revision or a missed one shows no stale text', () => {
  const l = new LocalTelemetry();
  const c = (contract: any, at: number) => l.apply({ actor: { state: { contract } } }, T0 + at);
  c({ revision: 4 }, 0);
  assert.equal(l.snapshot(T0).contract?.title, '', 'tracked, details missed');
  c({ revision: 5, details: { title: 'Haul', from: 'Someone', step: { text: 'Go' }, total: 3 } }, 100);
  for (let i = 0; i < 50; i++) c({ revision: 5 }, 200 + i * 50);
  assert.equal(l.snapshot(T0 + 2700).contract?.title, 'Haul');
  c({ revision: 6 }, 2800);
  assert.equal(l.snapshot(T0 + 2800).contract?.title, '');
  c(undefined, 2900);
  assert.equal(l.snapshot(T0 + 2900).contract, null);
  c({ revision: 5 }, 2900 + 10 * 60_000);
  assert.equal(l.snapshot(T0 + 2900 + 10 * 60_000).contract?.title, '', 'not from another session');
});

test('zeros are left out by the game: CrimeStat 0 is 0, no data is unknown, stale data goes away', () => {
  const l = new LocalTelemetry();
  assert.equal(l.snapshot(T0).crime, null);
  l.apply({ actor: { state: {} } }, T0);
  assert.equal(l.snapshot(T0).crime, 0);
  l.apply({ actor: { state: { crime: 3 } } }, T0 + 100);
  assert.equal(l.events[0].severity, 'warn');
  assert.equal(l.snapshot(T0 + 100).crime, 3);
  assert.equal(l.snapshot(T0 + 5000).crime, null);
});

test('a future number the game adds does not break anything', () => {
  const l = new LocalTelemetry();
  l.apply({ actor: { state: { operator: 42 } }, vehicle: { state: { quantum: { phase: 17 } } }, game: { stage: 9 } }, T0);
  const s = l.snapshot(T0);
  assert.equal(s.operator, '');
  assert.equal(s.quantum?.phase, 'unknown');
  assert.equal(s.game?.stage, '');
});

test('wording', () => {
  assert.deepEqual(farText(4_343_552_217), ['4.34', 'million km']);
  assert.deepEqual([etaText(31.7), etaText(3725), etaText(null), etaText(-2)], ['0:32', '1:02:05', '—', '0:00']);
  assert.equal(lightText(2.7e8), '0.90 c');
  assert.deepEqual(placeText({ path: ['Stanton System', 'Stanton', 'microTech', 'New Babbage'].map((name) => ({ id: name, name })), law: '', armistice: false }), { id: 'New Babbage', here: 'New Babbage', trail: ['Stanton System', 'microTech'] });
  assert.equal(placeText({ path: [{ id: 's', name: 'Stanton System' }], law: '', armistice: false }).here, 'Open space');
});

// --- the limit -----------------------------------------------------------------------------------------------
const MARK = 'ZZLOCALONLY';
/** Every new field filled, text with a marker and numbers nobody else uses. */
const marked = (n: number) => ({
  vehicle: { state: { quantum: { phase: 2 + (n % 4), spool: 0.7654321, calibration: 0.6543217, target: { id: `${MARK}_tid`, label: `${MARK}_target` }, eta: 7654.5, distance: 76543217654 } } },
  actor: { state: { operator: 11, crime: 4 + (n % 2), whereabouts: { path: [{ id: `${MARK}_pid`, label: `${MARK}_path` }], law: { id: `${MARK}_lid`, label: `${MARK}_law${n % 2}` }, armistice: n % 2 === 0 }, contract: { revision: 987654 + n, details: { title: `${MARK}_title${n}`, from: `${MARK}_from`, step: { text: `${MARK}_step` }, done: n, total: 98765 } } } },
  game: { stage: 3, menu: true, mode: `${MARK}_mode` },
});
const NUMBERS = /0\.76543|0\.65432|7654\.5|76543217654|98765/;

test('LIMIT: the new fields reach the page, and nothing that leaves or is written down', async () => {
  // A game speaking the 5.0.205 wire format over real gRPC, and the real service, recorder and uploads.
  const server = new grpc.Server();
  const req = loadTelemetryRoot().lookupType(`${TELEMETRY_PACKAGE}.TelemetryStreamRequest`);
  const base = frames.find((f) => f.frame.vehicle?.state?.flight?.instruments?.speed > 100)!.frame;
  server.addService(
    { TelemetryStream: { path: `/${TELEMETRY_SERVICE}/TelemetryStream`, requestStream: false, responseStream: true, requestSerialize: (o: any) => Buffer.from(req.encode(o).finish()), requestDeserialize: (b: Buffer) => req.decode(b), responseSerialize: (b: any) => Buffer.from(b), responseDeserialize: (b: Buffer) => b } } as any,
    { TelemetryStream: (call: any) => { let n = 0; const t = setInterval(() => { n++; call.write(encodeFull({ ...base, vehicle: { state: { ...base.vehicle.state, health: n % 20 < 10 ? 1 : 0.5 } } }, marked(n))); }, 10); call.on('cancelled', () => clearInterval(t)); } },
  );
  const port = await new Promise<number>((r) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (_e, p) => r(p)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-local-'));
  const uploads: TelemetryUploadPayload[] = [];
  const logs: string[] = [];
  const emitted: unknown[] = [];
  const service = new TelemetryService({ address: `127.0.0.1:${port}`, clientId: () => 'c1', isSharingEnabled: () => true, includeBalance: () => true, upload: (p) => (uploads.push(structuredClone(p)), true), log: (_l, m) => logs.push(m), snapshotIntervalMs: 20, eventFlushMs: 20 });
  for (const e of ['frame', 'event', 'event-shared', 'status']) service.on(e, (...a) => emitted.push(structuredClone(a)));
  const recorder = new TelemetryRecorder({ dir, isEnabled: () => true, getContext: () => ({ channel: 'LIVE' }), schemaBuild: 't', clientVersion: 't', log: (_l, m) => logs.push(m) } as any);
  recorder.attach(service);
  const feed = new TelemetryPageFeed({ source: service as unknown as FeedSource });
  service.start();
  for (let i = 0; i < 100 && uploads.filter((u) => u.kind === 'snapshot').length < 5; i++) await sleep(30);
  await sleep(300);

  const onPage = JSON.stringify(feed.snapshot());
  for (const part of ['_target', '_path', '_law', '_title', '_from', '_step', '_mode']) assert.ok(onPage.includes(MARK + part), `the page has ${part}`);

  assert.ok(uploads.some((u) => u.kind === 'snapshot') && uploads.some((u) => u.kind === 'events'), 'both kinds of upload were seen');
  await recorder.close('test');
  feed.stop();
  service.stop();
  server.forceShutdown();
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile());
  const zlib = await import('node:zlib');
  const written = files.map((f) => { const b = fs.readFileSync(f); return f.endsWith('.gz') ? zlib.gunzipSync(b).toString() : b.toString(); }).join('\n');
  assert.ok(written.length > 500, 'the recorder did write');
  for (const [where, text] of Object.entries({ upload: JSON.stringify(uploads), events: JSON.stringify(emitted), state: JSON.stringify([service.recentEvents, service.state.sections(), service.lastSharedSnapshot, service.retainedFeedEvents]), log: logs.join('\n'), recording: written })) {
    assert.ok(!text.includes(MARK), `${where} holds none of the new text`);
    assert.ok(!NUMBERS.test(text), `${where} holds none of the new numbers: ${text.match(NUMBERS)?.[0]}`);
    assert.ok(!/"(quantum|whereabouts|operator|crime|contract|game|local)"\s*:/.test(text), `${where} has none of the new keys`);
    assert.ok(!/local_/.test(text), `${where} has no event made from them`);
  }
  for (const u of uploads) if (u.kind === 'snapshot') assert.ok(Object.keys(u.snapshot).every((k) => ['actor', 'vehicle', 'weapons', 'turret'].includes(k)), Object.keys(u.snapshot).join());
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SHARED: with orgs or a party chosen, only the place and the quantum trip go up, four a second in a jump; nothing else does', async () => {
  const server = new grpc.Server();
  const req = loadTelemetryRoot().lookupType(`${TELEMETRY_PACKAGE}.TelemetryStreamRequest`);
  const base = frames.find((f) => f.frame.vehicle?.state?.flight?.instruments?.speed > 100)!.frame;
  // Always mid-jump (phase 4 = travelling), the distance shrinking: one state, so only the pacing decides.
  const jumping = (n: number) => { const m = marked(n); m.vehicle.state.quantum.phase = 4; m.vehicle.state.quantum.distance = 76543217654 - n * 1000; return m; };
  server.addService(
    { TelemetryStream: { path: `/${TELEMETRY_SERVICE}/TelemetryStream`, requestStream: false, responseStream: true, requestSerialize: (o: any) => Buffer.from(req.encode(o).finish()), requestDeserialize: (b: Buffer) => req.decode(b), responseSerialize: (b: any) => Buffer.from(b), responseDeserialize: (b: Buffer) => b } } as any,
    { TelemetryStream: (call: any) => { let n = 0; const t = setInterval(() => { n++; call.write(encodeFull({ ...base, vehicle: { state: { ...base.vehicle.state, master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } } } }, jumping(n))); }, 10); call.on('cancelled', () => clearInterval(t)); } },
  );
  const port = await new Promise<number>((r) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (_e, p) => r(p)));
  const uploads: TelemetryUploadPayload[] = [];
  let shared = true;
  const service = new TelemetryService({ address: `127.0.0.1:${port}`, clientId: () => 'c1', isSharingEnabled: () => true, shareMap: () => shared, upload: (p) => (uploads.push(structuredClone(p)), true), snapshotIntervalMs: 50, eventFlushMs: 50 });
  service.start();
  try {
  for (let i = 0; i < 100 && !uploads.some((u) => u.kind === 'map'); i++) await sleep(30);
  assert.ok(uploads.some((u) => u.kind === 'map'), `a map frame went up (${uploads.map((u) => u.kind).join()})`);
  const first = uploads.length;
  await sleep(1000);
  const maps = uploads.slice(first).filter((u) => u.kind === 'map');
  assert.ok(maps.length >= 3 && maps.length <= 6, `${maps.length} map frames in a second of jump`);
  for (const u of maps) {
    assert.deepEqual(Object.keys(u).sort(), ['kind', 'place', 'quantum']);
    const text = JSON.stringify(u);
    assert.ok(text.includes(`${MARK}_path`) && text.includes(`${MARK}_target`), 'place and destination are there');
    for (const part of ['_title', '_from', '_step', '_law', '_mode']) assert.ok(!text.includes(MARK + part), `no ${part}`);
    assert.ok(!/crime|operator|contract|spool|calibration/.test(text), text);
  }
  // Everything else still has none of it.
  for (const u of uploads.filter((x) => x.kind !== 'map')) assert.ok(!JSON.stringify(u).includes(MARK), u.kind);

  shared = false;
  await sleep(100);
  const stop = uploads.length;
  await sleep(500);
  assert.equal(uploads.slice(stop).filter((u) => u.kind === 'map').length, 0, 'not shared: nothing');
  shared = true;
  service.pauseMap(60_000);
  const paused = uploads.length;
  await sleep(500);
  assert.equal(uploads.slice(paused).filter((u) => u.kind === 'map').length, 0, 'refused by the server: paused');
  } finally {
    service.stop();
    server.forceShutdown();
  }
});

test('contract: a lost connection, the main menu or a new session forgets it until the game sends it again', () => {
  const l = new LocalTelemetry();
  const c = (contract: any, at: number) => l.apply({ actor: { state: { contract } } }, T0 + at);
  const details = { title: 'Haul', from: 'Someone', step: { text: 'Go' }, total: 3 };
  c({ revision: 1, details }, 0);
  l.dropContract();
  assert.equal(l.snapshot(T0).contract, null);
  c({ revision: 1 }, 100); // a quick restart starts its revisions over: not the old contract
  assert.equal(l.snapshot(T0 + 100).contract?.title, '');
  c({ revision: 1, details }, 200);
  assert.equal(l.snapshot(T0 + 200).contract?.title, 'Haul');
  l.apply({ game: { stage: 1, menu: true } }, T0 + 300);
  c({ revision: 1 }, 400);
  assert.equal(l.snapshot(T0 + 400).contract?.title, '');
});
