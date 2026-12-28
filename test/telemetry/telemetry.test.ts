/**
 * Telemetry + Game.log diff tests. Run with:  npm run test:telemetry
 * (bundled with esbuild, run with node's built-in test runner; no Electron needed)
 *
 * Starts a fake Star Citizen telemetry gRPC server built from the same embedded schema and
 * checks that TelemetryService connects, merges partial frames, derives events and uploads.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMissingModuleError, preloadBundleProblems } from '../../electron/startup-guard.ts';
import * as grpc from '@grpc/grpc-js';
import { loadTelemetryRoot, TELEMETRY_PACKAGE, TELEMETRY_SERVICE } from '../../electron/modules/telemetry/telemetry-client';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';
import { quietSeconds } from '../../shared/overlay/overlay-own';
import { TelemetryState, flatten } from '../../electron/modules/telemetry/telemetry-state';
import { buildSignatureSet, diffSignatureSets, lineSignature, extractBuildInfo } from '../../electron/modules/log-diff/log-signature';
// Connection reliability + contextual feed events (same runner, one esbuild bundle)
import './server-link.test';
import './telemetry-events.test';
import './game-control.test';
import './passphrase.test';
import './own-vehicle.test';
import './ship-channel.test';
import './ship-service.test';

const root = loadTelemetryRoot();
const T = (n: string) => root.lookupType(`${TELEMETRY_PACKAGE}.${n}`);

const actorFrame = (o2 = 100, extra: any = {}) => ({
  actor: {
    vitals: { health: { current: 100, max: 100 }, oxygen: { current: o2, max: 100 }, heart_rate: 72 },
    state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', uec_balance: 125000, ...extra },
    environment: { breathable_atmosphere: true, external_temperature: 21 },
  },
});
const vehicleFrame = (gear = 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED', shields = 1) => ({
  vehicle: {
    state: {
      name: 'Gladius',
      class_name: 'AEGS_Gladius',
      manufacturer: 'Aegis',
      type: 'VEHICLE_TYPE_SPACESHIP',
      health: 1,
      flight: { state: { is_landed: true, gear } },
      shields: { level: shields },
      master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' },
    },
  },
});

function startFakeGame(frames: any[], intervalMs = 20): Promise<{ port: number; server: grpc.Server }> {
  const req = T('TelemetryStreamRequest');
  const res = T('TelemetryStreamResponse');
  const server = new grpc.Server();
  server.addService(
    {
      TelemetryStream: {
        path: `/${TELEMETRY_SERVICE}/TelemetryStream`,
        requestStream: false,
        responseStream: true,
        requestSerialize: (o: any) => Buffer.from(req.encode(req.fromObject(o)).finish()),
        requestDeserialize: (b: Buffer) => req.toObject(req.decode(b)),
        responseSerialize: (o: any) => Buffer.from(res.encode(res.fromObject(o)).finish()),
        responseDeserialize: (b: Buffer) => res.toObject(res.decode(b)),
      },
    } as any,
    {
      TelemetryStream: (call: grpc.ServerWritableStream<any, any>) => {
        let i = 0;
        const t = setInterval(() => {
          if (i >= frames.length) {
            clearInterval(t);
            return; // keep the stream open, like the game does
          }
          call.write(frames[i++]);
        }, intervalMs);
        call.on('cancelled', () => clearInterval(t));
      },
    },
  );
  return new Promise((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, port) => (err ? reject(err) : resolve({ port, server }))),
  );
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('TelemetryState: partial frames keep other sections; absent fields are defaults', () => {
  const s = new TelemetryState({ staleMs: 3000 });
  s.applyFrame(actorFrame(), 1000);
  s.applyFrame(vehicleFrame(), 1050); // no actor in this frame
  assert.ok(s.section('actor', 1100), 'actor kept from previous frame');
  assert.ok(s.section('vehicle', 1100));
  assert.ok(s.section('actor', 4500), 'kept while the game says nothing');
  for (let t = 1500; t <= 4500; t += 500) s.applyFrame(vehicleFrame(), t);
  assert.equal(s.section('actor', 4500), undefined, 'stale after 3 s of reports without it');
});

test('TelemetryState: a dropout of under 2 s beyond stale writes nothing', () => {
  const s = new TelemetryState();
  const both = { ...actorFrame(), ...vehicleFrame() };
  s.applyFrame(both, 0);
  s.applyFrame(both, 100);
  assert.deepEqual(s.tick(3600), [], 'stale, but not gone yet');
  assert.ok(s.section('vehicle', 3600), 'the last state stays');
  assert.deepEqual(s.applyFrame(both, 4400), []);
  assert.deepEqual(s.tick(9500), [], 'silence alone is never getting out');
  assert.deepEqual(s.end(9600).map((e) => e.type).sort(), ['actor_telemetry_lost', 'vehicle_exited']);
});

test('TelemetryState: a long silence is not leaving; the person reported without the ship is', () => {
  const s = new TelemetryState();
  const both = { ...actorFrame(), ...vehicleFrame() };
  for (let t = 0; t <= 1000; t += 100) s.applyFrame(both, t);
  const seen: string[] = [];
  const hear = (frame: any, at: number) => seen.push(...s.applyFrame(frame, at).map((e) => e.type));
  seen.push(...s.tick(12_000).map((e) => e.type));
  assert.ok(s.self(12_000).ship, 'the last state stays through the silence');
  assert.deepEqual(s.buildSharedSnapshot({}, 12_000), {}, 'nothing is sent: what others have ages by itself');
  // the person first and the ship a moment later
  hear(actorFrame(), 15_000);
  assert.ok(s.buildSharedSnapshot({}, 15_000).vehicle, 'others are not told "on foot" for that moment');
  assert.ok(s.self(15_000).ship);
  hear(both, 15_100);
  assert.deepEqual(seen, [], 'back in the same ship: no line at all');
  // now really out: the person keeps coming, the ship does not
  for (let t = 15_200; t <= 19_000; t += 200) hear(actorFrame(), t);
  assert.equal(s.buildSharedSnapshot({}, 19_000).vehicle, undefined, 'not shared once it has been missed for 3 s');
  assert.ok(!seen.includes('vehicle_exited'));
  for (let t = 19_200; t <= 21_000; t += 200) hear(actorFrame(), t);
  assert.equal(seen.filter((e) => e === 'vehicle_exited').length, 1);
});

test('TelemetryState: what changed during a silence is dated at the last report before it', () => {
  const s = new TelemetryState();
  for (let t = 0; t <= 1000; t += 100) s.applyFrame({ ...actorFrame(), ...vehicleFrame() }, t);
  const out = [];
  for (let t = 20_000; t <= 26_000; t += 200) out.push(...s.applyFrame(actorFrame(), t));
  assert.deepEqual(out.filter((e) => e.type === 'vehicle_exited').map((e) => Date.parse(e.at)), [1000]);

  const other = new TelemetryState();
  for (let t = 0; t <= 1000; t += 100) other.applyFrame({ ...actorFrame(), ...vehicleFrame() }, t);
  const second = { vehicle: { state: { ...vehicleFrame().vehicle.state, name: 'Cutlass', class_name: 'DRAK_Cutlass_Black' } } };
  const entered = other.applyFrame({ ...actorFrame(), ...second }, 20_000).filter((e) => e.type === 'vehicle_entered');
  assert.deepEqual(entered.map((e) => Date.parse(e.at)), [1000]);
});

test('TelemetryState: a game that reports slowly still shows an exit', () => {
  const s = new TelemetryState();
  for (let t = 0; t <= 1000; t += 100) s.applyFrame({ ...actorFrame(), ...vehicleFrame() }, t);
  const out: string[] = [];
  for (let t = 3000; t <= 21_000; t += 2000) out.push(...s.applyFrame(actorFrame(), t).map((e) => e.type));
  assert.equal(out.filter((e) => e === 'vehicle_exited').length, 1);
});

test('TelemetryState: after a minute of silence overlays and map drop the state, still without an exit', () => {
  const s = new TelemetryState();
  for (let t = 0; t <= 1000; t += 100) s.applyFrame({ ...actorFrame(), ...vehicleFrame() }, t);
  assert.ok(s.section('vehicle', 60_000));
  assert.equal(s.section('vehicle', 61_000), undefined);
  assert.ok(s.section('vehicle', 90_000, Infinity), 'the page keeps it and says how old it is');
  assert.deepEqual([quietSeconds(30_999, 1000), quietSeconds(31_000, 1000)], [undefined, 30], 'the overlay card says so from 30 s');
  assert.deepEqual(s.tick(90_000), []);
});

test('TelemetryState: a crew role change says it plainly, not as game constants', () => {
  const s = new TelemetryState();
  s.applyFrame({ actor: { state: { crew_role: 'ACTOR_CREW_ROLE_UNSPECIFIED' } } }, 100);
  const ev = s.applyFrame({ actor: { state: { crew_role: 'ACTOR_CREW_ROLE_PILOT' } } }, 200).find((e) => e.type === 'crew_role_changed');
  assert.ok(ev);
  assert.equal(ev!.summary, 'Now the pilot');
  assert.deepEqual([ev!.data?.from, ev!.data?.to], ['UNSPECIFIED', 'PILOT']);
});

test('TelemetryState: derives vehicle, gear, oxygen, shield, balance events', () => {
  const s = new TelemetryState();
  s.applyFrame(actorFrame(), 0);
  const e1 = s.applyFrame({ ...actorFrame(), ...vehicleFrame() }, 100);
  assert.deepEqual(e1.map((e) => e.type), ['vehicle_entered']);
  const e2 = s.applyFrame({ ...actorFrame(20, { uec_balance: 126000 }), ...vehicleFrame('VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED', 0) }, 200);
  const types = e2.map((e) => e.type).sort();
  assert.deepEqual(types, ['balance_changed', 'landing_gear', 'low_oxygen', 'shields_down']);
  assert.equal(e2.find((e) => e.type === 'balance_changed')!.data!.localOnly, true);
  // native game events
  const e3 = s.applyFrame({ events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_ENTER_SEAT' }] } }, 300);
  assert.ok(e3.some((e) => e.type === 'game_actor_enter_seat'));
  // vehicle section quiet for longer than a dropout → exited
  const e4: Array<{ type: string }> = [];
  for (let t = 400; t <= 5600; t += 400) e4.push(...s.applyFrame(actorFrame(), t));
  assert.ok(e4.some((e) => e.type === 'vehicle_exited'));
});

test('TelemetryState: a frame without the wallet balance is not an empty wallet (no fake income)', () => {
  const s = new TelemetryState();
  const deltas = (evs: Array<{ type: string; data?: any }>) => evs.filter((e) => e.type === 'balance_changed').map((e) => e.data.delta);
  s.applyFrame(actorFrame(100, { uec_balance: 5000 }), 0);
  assert.deepEqual(deltas(s.applyFrame(actorFrame(100, { uec_balance: undefined }), 100)), [], 'balance missing: no -5000');
  assert.deepEqual(deltas(s.applyFrame(actorFrame(100, { uec_balance: undefined }), 200)), []);
  // back with a reward paid during the gap: counted once, against the last real reading
  assert.deepEqual(deltas(s.applyFrame(actorFrame(100, { uec_balance: 7500 }), 300)), [2500]);
  assert.deepEqual(deltas(s.applyFrame(actorFrame(100, { uec_balance: 7000 }), 400)), [-500]);
  // a new character session (actor gone) starts over: the first reading is not a change
  for (let t = 900; t <= 8000; t += 500) s.applyFrame(vehicleFrame(), t);
  assert.deepEqual(deltas(s.applyFrame(actorFrame(100, { uec_balance: 9000 }), 8100)), []);
});

test('TelemetryState: shared snapshot drops force feedback and balance', () => {
  const s = new TelemetryState();
  s.applyFrame({ ...actorFrame(), force_feedback: { gunfire: 1 } }, 0);
  const snap = s.buildSharedSnapshot({}, 10);
  assert.equal(snap.force_feedback, undefined);
  assert.equal(snap.actor.state.uec_balance, undefined);
  assert.equal(s.buildSharedSnapshot({ includeBalance: true }, 10).actor.state.uec_balance, 125000);
  assert.ok(flatten(snap).some(([k]) => k === 'actor.vitals.heart_rate'));
});

test('TelemetryService against a fake game gRPC server', async () => {
  const frames = [
    actorFrame(),
    { ...actorFrame(), ...vehicleFrame() },
    { weapons: { preset_name: 'All', countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 10 }] } },
    { weapons: { preset_name: 'All', countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 8 }] } },
    { events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_SPAWN' }] } },
  ];
  const { port, server } = await startFakeGame(frames);
  const uploads: TelemetryUploadPayload[] = [];
  const svc = new TelemetryService({
    address: `127.0.0.1:${port}`,
    isSharingEnabled: () => true,
    upload: (p) => (uploads.push(p), true),
    gear: () => ({ slots: { core: 'test_core' } }),
    snapshotIntervalMs: 50,
    eventFlushMs: 20,
  });
  svc.start();
  await wait(600);
  assert.equal(svc.status, 'streaming');
  assert.equal(svc.state.frames, frames.length);
  const types = svc.recentEvents.map((e) => e.type);
  for (const t of ['vehicle_entered', 'countermeasure_used', 'game_actor_spawn']) assert.ok(types.includes(t), `missing ${t} in ${types}`);
  const snaps = uploads.filter((u) => u.kind === 'snapshot');
  assert.ok(snaps.length >= 1, 'snapshot uploaded');
  assert.ok(snaps.every((u) => u.kind === 'snapshot' && u.gear?.slots.core === 'test_core'), 'every snapshot carries the gear');
  assert.ok(uploads.some((u) => u.kind === 'events' && u.events.some((e) => e.type === 'vehicle_entered')));
  assert.ok(svc.recentEvents.every((e) => e.shared === true));
  // game closes → back to waiting, with a telemetry-lost event
  server.forceShutdown();
  await wait(300);
  assert.equal(svc.status, 'waiting_for_game');
  assert.ok(svc.recentEvents.some((e) => e.type === 'actor_telemetry_lost'));
  svc.stop();
});

test('TelemetryService: a change of the missile lamp is shared at once, not at the next turn', async () => {
  const frame = (misl: string) => ({ ...actorFrame(), vehicle: { state: { ...vehicleFrame().vehicle.state, annunciators: { misl: `ANNUNCIATOR_STATE_${misl}` } } } });
  const calm = Array.from({ length: 5 }, () => frame('NOMINAL'));
  const { port, server } = await startFakeGame([...calm, frame('MAJOR_FLASHING'), frame('MAJOR_FLASHING'), ...calm]);
  const uploads: TelemetryUploadPayload[] = [];
  // the regular turn never comes in this test
  const svc = new TelemetryService({ address: `127.0.0.1:${port}`, isSharingEnabled: () => true, upload: (p) => (uploads.push(structuredClone(p)), true), snapshotIntervalMs: 600_000, eventFlushMs: 600_000 });
  svc.start();
  await wait(700);
  svc.stop();
  server.forceShutdown();
  const lamps = uploads.flatMap((u) => (u.kind === 'snapshot' ? [(u.snapshot as any).vehicle.state.annunciators.misl] : []));
  assert.deepEqual(lamps, ['ANNUNCIATOR_STATE_MAJOR_FLASHING', 'ANNUNCIATOR_STATE_NOMINAL']);
});

test('TelemetryService: game not running stays quiet and keeps retrying', async () => {
  const logs: string[] = [];
  const svc = new TelemetryService({ address: '127.0.0.1:1', retryMs: [50], log: (lvl, m) => lvl !== 'debug' && logs.push(m) });
  svc.start();
  await wait(300);
  assert.equal(svc.status, 'waiting_for_game');
  assert.ok(svc.connectAttempts >= 2);
  assert.deepEqual(logs, []);
  svc.noteLogChunk('<2026-11-20T10:00:00.000Z> [Notice] <GameTelemetry> Local services server is running on 127.0.0.1:2943\n');
  assert.equal(svc.address, '127.0.0.1:2943');
  assert.equal(svc.logHints.serverAddress, '127.0.0.1:2943');
  svc.stop();
});

test('log signatures: variable parts are normalised and names redacted', () => {
  const a = lineSignature("<2025-06-29T11:42:46.937Z> [Notice] <Actor Death> CActor::Kill: 'Bob_123' [2001] in zone 'X' killed by 'Player_One' [99] using 'GATS_S3' [Class X] [Team_ActorTech][Actor]", { redact: ['Player_One'] })!;
  const b = lineSignature("<2025-07-01T01:00:00.000Z> [Notice] <Actor Death> CActor::Kill: 'Alice' [7] in zone 'Y' killed by 'Someone' [12] using 'Other' [Class Z] [Team_Renamed][Actor]")!;
  assert.equal(a.signature, b.signature);
  assert.equal(a.tag, 'Actor Death');
  const set1 = buildSignatureSet('<2025-01-01T00:00:00.000Z> [Notice] <A> one 1\n<2025-01-01T00:00:00.000Z> [Notice] <B> two\n');
  const set2 = buildSignatureSet('<2025-01-01T00:00:00.000Z> [Notice] <A> one 2\n<2025-01-01T00:00:00.000Z> [Notice] <C> three\n');
  const d = diffSignatureSets(set1, set2);
  assert.deepEqual(d.added.map((x) => x.tag), ['C']);
  assert.deepEqual(d.notSeen.map((x) => x.tag), ['B']);
  assert.equal(d.common, 1);
  assert.deepEqual(extractBuildInfo('<t> FileVersion: 5.0.202.205\n<t> BackupNameAttachment=" Build(13238477) x"\n'), { fileVersion: '5.0.202.205', build: '13238477', branch: undefined });
});

test('LogDiffTracker: baseline rotation and never comparing a log with itself', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { LogDiffTracker } = await import('../../electron/modules/log-diff/log-diff-tracker');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logdiff-test-'));
  const ts = '<2026-11-20T10:00:00.000Z>';
  const logA = `${ts} BackupNameAttachment=" Build(100) x"\n${ts} Log started on Sun Nov 20 10:00:01 2026\n${ts} [Notice] <Actor Death> CActor::Kill: 'x' [1]\n${ts} [Notice] <Old Thing> gone soon\n`;
  const logB = `${ts} BackupNameAttachment=" Build(200) x"\n${ts} Log started on Sun Nov 21 11:00:01 2026\n${ts} [Notice] <Actor Death> CActor::Kill: 'y' [2]\n${ts} [Notice] <New Thing> hello\n`;
  const patterns = { kill: /CActor::Kill/, old: /<Old Thing>/ };
  const t1 = new LogDiffTracker({ storeDir: dir, patterns, minLinesToSave: 1 });
  await t1.beginLog('/x/Game.log');
  t1.addChunk(logA);
  await t1.beginLog('/x/Game.log'); // game restarted → A saved as baseline
  t1.addChunk(logB);
  await t1.idle();
  let r = t1.report();
  assert.equal(r.baseline?.build.build, '100');
  assert.deepEqual(r.added.map((e) => e.tag).sort(), ['New Thing']);
  assert.ok(r.notSeen.some((e) => e.tag === 'Old Thing'));
  assert.deepEqual(r.patterns.find((p) => p.name === 'old'), { name: 'old', current: 0, baseline: 1, status: 'lost' });
  await t1.finalize(); // app quit mid-session: B saved, A becomes previous
  // app restarts and re-reads the same Game.log (B): must compare with A, not B
  const t2 = new LogDiffTracker({ storeDir: dir, patterns, minLinesToSave: 1 });
  await t2.beginLog('/x/Game.log');
  t2.addChunk(logB);
  await t2.idle();
  r = t2.report();
  assert.equal(r.current.build.build, '200');
  assert.equal(r.baseline?.build.build, '100');
});

test('LogDiffTracker: chunks fed right after an un-awaited beginLog belong to the new log', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { LogDiffTracker } = await import('../../electron/modules/log-diff/log-diff-tracker');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logdiff-race-'));
  const ts = '<2026-11-20T10:00:00.000Z>';
  const logA = `${ts} BackupNameAttachment=" Build(100) x"\n${ts} Log started on Sun Nov 20 10:00:01 2026\n${ts} [Notice] <Old Thing> a\n`;
  const logB = `${ts} BackupNameAttachment=" Build(200) x"\n${ts} Log started on Sun Nov 21 11:00:01 2026\n${ts} [Notice] <New Thing> b\n`;
  const t = new LogDiffTracker({ storeDir: dir, patterns: {}, minLinesToSave: 1 });
  void t.beginLog('/x/Game.log'); // exactly how log-watcher calls it
  t.addChunk(logA);
  void t.beginLog('/x/Game.log');
  t.addChunk(logB);
  await t.finalize();
  const r = t.report();
  assert.equal(r.current.build.build, '200');
  assert.equal(r.baseline?.build.build, '100', 'A is the baseline, B is never compared with itself');
  assert.deepEqual(r.added.map((e) => e.tag), ['New Thing']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'baseline.json'), 'utf8'));
  assert.equal(saved.build.build, '200');
});

// ---------------------------------------------------------------------------------------------
// Star Citizen channels
// ---------------------------------------------------------------------------------------------

async function mkRoot(layout: Record<string, string[]>, rootName = 'StarCitizen') {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-chan-'));
  const root = path.join(base, rootName);
  for (const [ch, files] of Object.entries(layout)) {
    fs.mkdirSync(path.join(root, ch), { recursive: true });
    for (const f of files) {
      const p = path.join(root, ch, f);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, f.endsWith('.log') ? 'x\n' : '');
    }
  }
  return { root, fs, path };
}

test('channels: discovery finds folders with Game.log / Bin64 / StarCitizen_Launcher, LIVE first', async () => {
  const { discoverChannels } = await import('../../electron/modules/game-channels');
  const { root } = await mkRoot({ PTU: ['Game.log'], LIVE: ['Game.log', 'user.cfg'], 'TECH-PREVIEW': ['Bin64/x.exe'], EPTU: ['StarCitizen_Launcher/a'], Junk: ['readme.txt'] });
  const list = await discoverChannels(root);
  assert.deepEqual(list.map((c) => c.name), ['LIVE', 'EPTU', 'PTU', 'TECH-PREVIEW']);
  assert.equal(list[0].hasLog, true);
  assert.equal(list[1].hasLog, false);
  assert.ok(list[0].userCfgPath.endsWith('user.cfg'));
  assert.deepEqual(await discoverChannels('/nonexistent/xyz'), []);
});

test('channels: migration derives the root from the old logFilePath (windows + posix), else single-file mode', async () => {
  const { migrateGameRoot, pathFor } = await import('../../electron/modules/game-channels');
  const { root, path } = await mkRoot({ LIVE: ['Game.log'], PTU: ['Game.log'] });
  assert.equal(await migrateGameRoot(path.join(root, 'LIVE', 'Game.log')), root);
  // non-standard layout: parent is not named like Star Citizen and the folder has no Bin64
  const odd = await mkRoot({ MyLogs: ['Game.log'] }, 'Games');
  assert.equal(await migrateGameRoot(odd.path.join(odd.root, 'MyLogs', 'Game.log')), null);
  // not a Game.log at all
  assert.equal(await migrateGameRoot(path.join(root, 'LIVE', 'other.txt')), null);
  // a Windows path is split on backslashes even on Linux
  const w = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log';
  assert.equal(pathFor(w).dirname(pathFor(w).dirname(w)), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen');
  assert.equal(await migrateGameRoot(w), 'C:\\Program Files\\Roberts Space Industries\\StarCitizen'); // root name matches even though it does not exist here
});

test('channels: picking a channel folder in the UI selects its parent as the root', async () => {
  const { normalizeRootSelection } = await import('../../electron/modules/game-channels');
  const { root, path } = await mkRoot({ LIVE: ['Game.log'], PTU: ['Game.log'] });
  const a = await normalizeRootSelection(path.join(root, 'PTU'));
  assert.equal(a.root, root);
  assert.equal(a.channels.length, 2);
  const b = await normalizeRootSelection(root);
  assert.equal(b.root, root);
  const odd = await mkRoot({ MyLogs: ['Game.log'] }, 'Games');
  const c = await normalizeRootSelection(odd.path.join(odd.root, 'MyLogs'));
  assert.equal(c.root, '');
  assert.ok(c.singleFile?.endsWith('Game.log'));
});

test('channels: a picked folder above the game folder (prefix, drive_c, Program Files, RSI) leads to it', async () => {
  const { normalizeRootSelection } = await import('../../electron/modules/game-channels');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const os = await import('node:os');
  const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-prefix-'));
  const above = ['drive_c', 'Program Files', 'Roberts Space Industries'];
  const root = path.join(prefix, ...above, 'StarCitizen');
  for (const ch of ['LIVE', 'PTU']) {
    fs.mkdirSync(path.join(root, ch), { recursive: true });
    fs.writeFileSync(path.join(root, ch, 'Game.log'), '');
  }
  // another program beside it that would pass for a channel
  fs.mkdirSync(path.join(prefix, 'drive_c', 'Program Files', 'Other Game', 'Bin64'), { recursive: true });
  for (let depth = 0; depth <= above.length; depth++) {
    const picked = path.join(prefix, ...above.slice(0, depth));
    const got = await normalizeRootSelection(picked);
    assert.equal(got.root, root, picked);
    assert.deepEqual(got.channels.map((c) => c.name), ['LIVE', 'PTU'], picked);
  }
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-empty-'));
  assert.deepEqual(await normalizeRootSelection(empty), { root: empty, channels: [] });
  fs.rmSync(prefix, { recursive: true, force: true });
  fs.rmSync(empty, { recursive: true, force: true });
});

test('channels: ChannelTracker picks the newest log, switches only on a clearly newer write, respects the dwell time', async () => {
  const { ChannelTracker, discoverChannels } = await import('../../electron/modules/game-channels');
  const { root, fs, path } = await mkRoot({ LIVE: ['Game.log'], PTU: ['Game.log'] });
  const touch = (ch: string, ms: number) => fs.utimesSync(path.join(root, ch, 'Game.log'), ms / 1000, ms / 1000);
  let clock = 1_000_000_000_000;
  touch('LIVE', clock - 100_000);
  touch('PTU', clock - 500_000);
  const switches: string[] = [];
  const t = new ChannelTracker({ discover: () => discoverChannels(root), now: () => clock, dwellMs: 30_000, marginMs: 1000 });
  t.onActive((c, prev) => switches.push(`${prev}>${c.name}`));
  assert.equal((await t.poll({ force: true, emit: false }))?.name, 'LIVE'); // initial pick: silent
  assert.deepEqual(switches, []);
  // PTU written clearly later, but inside the dwell window after start: no switch... (initial pick does not start a dwell)
  clock += 5_000;
  touch('PTU', clock);
  await t.poll();
  assert.deepEqual(switches, ['LIVE>PTU']);
  assert.equal(t.active, 'PTU');
  // LIVE written again right away: dwell blocks flapping
  clock += 5_000;
  touch('LIVE', clock);
  await t.poll();
  assert.equal(t.active, 'PTU');
  // after the dwell time it may switch back
  clock += 60_000;
  touch('LIVE', clock);
  await t.poll();
  assert.deepEqual(switches, ['LIVE>PTU', 'PTU>LIVE']);
  // a write inside the margin is not a switch
  clock += 60_000;
  touch('LIVE', clock);
  touch('PTU', clock + 500);
  await t.poll();
  assert.equal(t.active, 'LIVE');
});

test('channels: a freshly installed channel shows up on the next scan; the active one is kept', async () => {
  const { ChannelTracker, discoverChannels } = await import('../../electron/modules/game-channels');
  const { root, fs, path } = await mkRoot({ LIVE: ['Game.log'] });
  const t = new ChannelTracker({ discover: () => discoverChannels(root) });
  const seen: string[][] = [];
  t.onChannels((c) => seen.push(c.map((x) => x.name)));
  await t.poll({ force: true });
  fs.mkdirSync(path.join(root, 'PTU', 'Bin64'), { recursive: true });
  await t.poll({ force: true });
  assert.deepEqual(t.channels.map((c) => c.name), ['LIVE', 'PTU']);
  assert.equal(t.active, 'LIVE'); // PTU has no Game.log yet
  assert.deepEqual(seen.at(-1), ['LIVE', 'PTU']);
});

// ---------------------------------------------------------------------------------------------
// Telemetry recorder
// ---------------------------------------------------------------------------------------------

async function recorderRig(opts: Record<string, any> = {}) {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { EventEmitter } = await import('node:events');
  const { TelemetryRecorder } = await import('../../electron/modules/telemetry/telemetry-recorder');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-rec-'));
  let clock = Date.parse('2026-11-21T19:05:02.000Z');
  const state = new TelemetryState();
  const src: any = new EventEmitter();
  src.state = state;
  const ctx = { channel: 'LIVE', gameVersion: '4.10.200', gameBuild: '123' };
  const rec = new TelemetryRecorder({ dir, now: () => clock, getContext: () => ({ ...ctx }), schemaBuild: 'S1', clientVersion: 'C1', changeMs: 5, flushMs: 5, universe: ['actor.vitals.health.current', 'actor.vitals.heart_rate', 'vehicle.state.name'], ...opts });
  rec.attach(src);
  const frame = (f: any) => {
    const events = state.applyFrame(f, clock);
    for (const e of events) src.emit('event', e);
    src.emit('frame', f);
  };
  const status = (s: string) => {
    const prev = src.status ?? 'disabled';
    src.status = s;
    src.emit('status', s, prev);
  };
  const lines = async () => {
    await rec.flush();
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort();
    return files.map((f) => ({ f, rows: fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) }));
  };
  return { rec, src, state, dir, fs, path, ctx, frame, status, lines, tick: (ms: number) => (clock += ms), setClock: (v: number) => (clock = v) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('recorder: one file per session named <time>_<channel>_<version>.log, session_start .. session_end', async () => {
  const r = await recorderRig();
  r.status('streaming');
  r.frame({ actor: { vitals: { health: { current: 90, max: 100 }, heart_rate: 70 } } });
  r.status('waiting_for_game');
  const files = await r.lines();
  assert.equal(files.length, 1);
  assert.equal(files[0].f, '2026-11-21T19-05-02_LIVE_4.10.200.log');
  const kinds = files[0].rows.map((x: any) => x.kind);
  assert.equal(kinds[0], 'session_start');
  assert.equal(kinds.at(-1), 'session_end');
  assert.deepEqual(files[0].rows[0], { t: '2026-11-21T19:05:02.000Z', kind: 'session_start', channel: 'LIVE', gameVersion: '4.10.200', gameBuild: '123', schemaBuild: 'S1', clientVersion: 'C1' });
  const end = files[0].rows.at(-1);
  assert.equal(end.frames, 1);
  assert.equal(end.reason, 'status:waiting_for_game');
  // universe has 3 fields, health.current + heart_rate seen non-default, vehicle.state.name never
  assert.deepEqual(end.neverNonDefault, ['vehicle.state.name']);
  assert.equal(end.fieldsKnown, 3);
});

test('recorder: changes are field-level diffs, coalesced (many frames inside one tick = one line), removals recorded, force_feedback never', async () => {
  const r = await recorderRig({ changeMs: 20 });
  r.status('streaming');
  for (let hr = 70; hr < 80; hr++) r.frame({ actor: { vitals: { heart_rate: hr } }, force_feedback: { x: hr } });
  await sleep(60);
  r.frame({ actor: { vitals: { heart_rate: 80, health: { current: 50, max: 100 } } } });
  await sleep(60);
  const f = (await r.lines())[0].rows;
  const changes = f.filter((x: any) => x.kind === 'changes');
  assert.equal(changes.length, 2, 'ten frames collapsed into one line, then one more');
  assert.equal(changes[0].full, true);
  assert.deepEqual(changes[0].changes, { 'actor.vitals.heart_rate': [null, '79'] });
  assert.deepEqual(changes[1].changes, { 'actor.vitals.heart_rate': ['79', '80'], 'actor.vitals.health.current': [null, '50'], 'actor.vitals.health.max': [null, '100'] });
  assert.ok(!JSON.stringify(f).includes('force_feedback'));
  // section goes stale: its paths are recorded as removed
  r.tick(10_000);
  r.state.tick(Date.now() + 10_000);
  r.src.emit('frame', undefined);
  r.rec.sample();
  const rows = (await r.lines())[0].rows.filter((x: any) => x.kind === 'changes');
  assert.deepEqual(rows.at(-1).changes['actor.vitals.heart_rate'], ['80', null]);
  await r.rec.close();
});

test('recorder: changes are throttled to at most ~4 writes/s by default', async () => {
  const r = await recorderRig({ changeMs: 250 });
  r.status('streaming');
  const t0 = Date.now();
  let n = 0;
  while (Date.now() - t0 < 700) {
    r.frame({ actor: { vitals: { heart_rate: ++n } } });
    await sleep(10);
  }
  await sleep(300);
  const changes = (await r.lines())[0].rows.filter((x: any) => x.kind === 'changes');
  assert.ok(n > 40);
  assert.ok(changes.length >= 2 && changes.length <= 4, `got ${changes.length} change lines for ${n} frames`);
  await r.rec.close();
});

test('recorder: derived events and the game\'s own events are recorded', async () => {
  const r = await recorderRig();
  r.status('streaming');
  r.frame({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } }, events: { events: [{ type: 'GAME_EVENT_TYPE_SPAWN' }] } });
  r.frame(vehicleFrame());
  const rows = (await r.lines())[0].rows;
  assert.ok(rows.some((x: any) => x.kind === 'game_event' && x.event.type === 'GAME_EVENT_TYPE_SPAWN'));
  assert.ok(rows.some((x: any) => x.kind === 'event' && x.type === 'vehicle_entered'));
  assert.ok(rows.some((x: any) => x.kind === 'status' && x.status === 'streaming'));
  await r.rec.close();
});

test('recorder: file is capped, then session_end still gets written; only the newest N files are kept', async () => {
  const r = await recorderRig({ maxFileBytes: 2000, keepFiles: 3, changeMs: 1 });
  r.status('streaming');
  for (let i = 0; i < 100; i++) {
    r.frame({ actor: { vitals: { heart_rate: i + 1 }, state: { uec_balance: String(i * 1000 + 1) } } });
    await sleep(2);
  }
  r.status('waiting_for_game');
  const rows = (await r.lines())[0].rows;
  const size = r.fs.statSync(r.path.join(r.dir, (await r.lines())[0].f)).size;
  assert.ok(size < 2000 + 1500, `file is bounded (${size} B)`);
  assert.ok(rows.some((x: any) => x.kind === 'truncated'));
  const end = rows.at(-1);
  assert.equal(end.kind, 'session_end');
  assert.equal(end.truncated, true);
  assert.ok(end.droppedLines > 0);
  // rotation: 5 sessions with keepFiles=3
  for (let i = 1; i <= 5; i++) {
    r.tick(60_000);
    r.status('streaming');
    r.frame({ actor: { vitals: { heart_rate: 70 + i } } });
    r.status('waiting_for_game');
    await r.rec.flush();
    await sleep(20);
  }
  const files = r.fs.readdirSync(r.dir).filter((f) => f.endsWith('.log')).sort();
  assert.equal(files.length, 3);
  assert.ok(files.at(-1)!.startsWith('2026-11-21T19-10-02'), files.join(','));
  await r.rec.flush();
});

test('recorder: a channel switch ends the session and the next one is named after the new channel; toggling off stops recording', async () => {
  let enabled = true;
  const r = await recorderRig({ isEnabled: () => enabled });
  r.status('streaming');
  r.frame({ actor: { vitals: { heart_rate: 70 } } });
  r.rec.endSession('channel_change'); // what noteLogBegin does when another Game.log starts
  r.ctx.channel = 'PTU';
  r.ctx.gameVersion = '5.0.1';
  r.tick(1000);
  r.frame({ actor: { vitals: { heart_rate: 71 } } }); // stream still running: a new file starts lazily
  r.tick(1000);
  enabled = false;
  r.frame({ actor: { vitals: { heart_rate: 72 } } });
  r.frame({ actor: { vitals: { heart_rate: 73 } } });
  const files = await r.lines();
  assert.deepEqual(files.map((f) => f.f), ['2026-11-21T19-05-02_LIVE_4.10.200.log', '2026-11-21T19-05-03_PTU_5.0.1.log']);
  assert.equal(files[0].rows.at(-1).reason, 'channel_change');
  assert.equal(files[1].rows.at(-1).reason, 'recording_off');
  assert.equal(r.rec.active, false);
});

test('recorder: field universe comes from the embedded schema (no force_feedback/events, repeated messages as [])', async () => {
  const { computeFieldUniverse } = await import('../../electron/modules/telemetry/telemetry-recorder');
  const u = computeFieldUniverse(root);
  assert.ok(u.length > 100, `${u.length} fields`);
  assert.ok(u.includes('actor.vitals.heart_rate'));
  assert.ok(u.every((p) => !p.startsWith('force_feedback') && !p.startsWith('events')));
  assert.ok(u.some((p) => p.includes('[]')));
});

test('recorder: raw game events with enum names, gameEventCounts incl. zeros, log_marker lines', async () => {
  const { computeGameEventTypes } = await import('../../electron/modules/telemetry/telemetry-recorder');
  const types = computeGameEventTypes(root);
  assert.ok(types.includes('GAME_EVENT_TYPE_ACTOR_DOWNED'));
  const r = await recorderRig({ gameEventTypes: types });
  r.rec.noteLogMarker('actor_dead', 'ignored: no session');
  r.status('streaming');
  r.frame({ events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DOWNED' }, { type: 'GAME_EVENT_TYPE_ACTOR_DOWNED' }] } });
  r.rec.noteLogMarker('actor_dead', '<2026> <[ActorState] Dead> ' + 'x'.repeat(300) + '\r\n');
  r.status('waiting_for_game');
  const rows = (await r.lines())[0].rows;
  const ge = rows.filter((x: any) => x.kind === 'game_event');
  assert.equal(ge.length, 2);
  assert.equal(ge[0].type, 'GAME_EVENT_TYPE_ACTOR_DOWNED');
  const m = rows.filter((x: any) => x.kind === 'log_marker');
  assert.equal(m.length, 1);
  assert.equal(m[0].line.length, 200);
  const end = rows.at(-1);
  assert.equal(end.gameEventCounts.GAME_EVENT_TYPE_ACTOR_DOWNED, 2);
  assert.equal(end.gameEventCounts.GAME_EVENT_TYPE_ACTOR_DEAD, 0);
  assert.equal(Object.keys(end.gameEventCounts).length, types.length);
});

test('recorder: a log line from before the recording (the app restarted and re-read the log) is no marker', async () => {
  const r = await recorderRig();
  r.status('streaming');
  r.rec.noteLogMarker('vehicle_destroyed', '<2026-11-21T16:37:09.414Z> [Notice] <Vehicle Destroyed> old line read again');
  r.rec.noteLogMarker('vehicle_destroyed', '<2026-11-21T19:04:30.000Z> [Notice] <Vehicle Destroyed> just before the stream started');
  r.rec.noteLogMarker('actor_dead', '<2026-11-21T19:05:10.000Z> [Notice] <[ActorState] Dead> now');
  r.status('waiting_for_game');
  const m = (await r.lines())[0].rows.filter((x: any) => x.kind === 'log_marker');
  assert.deepEqual(m.map((x: any) => x.marker), ['vehicle_destroyed', 'actor_dead']);
  assert.match(m[0].line, /just before/);
});

test('recorder: version learned after the session started -> one file named with it; same-channel new log does not rotate an unnamed session', async () => {
  const r = await recorderRig({ flushMs: 5 });
  r.ctx.gameVersion = undefined as any;
  r.ctx.gameBuild = undefined as any;
  r.status('streaming');
  r.frame({ actor: { vitals: { heart_rate: 70 } } });
  await sleep(30);
  assert.equal(r.fs.readdirSync(r.dir).filter((f) => f.endsWith('.log')).length, 0, 'nothing written while the version is unknown');
  r.rec.onNewLog('LIVE'); // app start: the Game.log of the running game is read now
  assert.equal(r.rec.active, true);
  r.ctx.gameVersion = '4.10.200.58746';
  r.tick(1000);
  r.frame({ actor: { vitals: { heart_rate: 71 } } });
  await sleep(30);
  r.status('waiting_for_game');
  const files = await r.lines();
  assert.deepEqual(files.map((f) => f.f), ['2026-11-21T19-05-02_LIVE_4.10.200.58746.log']);
  assert.equal(files[0].rows[0].gameVersion, '4.10.200.58746');
  assert.equal(files[0].rows.filter((x: any) => x.kind === 'session_start').length, 1);
  assert.equal(files[0].rows.at(-1).frames, 2);
});

test('recorder: unknown version is only waited for ~10 s, then the file is named unknown', async () => {
  const r = await recorderRig({ flushMs: 5 });
  r.ctx.gameVersion = undefined as any;
  r.ctx.gameBuild = undefined as any;
  r.status('streaming');
  r.frame({ actor: { vitals: { heart_rate: 70 } } });
  r.tick(11_000);
  r.frame({ actor: { vitals: { heart_rate: 71 } } });
  // the writing takes as long as the machine needs: wait for the file, not for a time
  const logs = () => r.fs.readdirSync(r.dir).filter((f) => f.endsWith('.log'));
  for (let i = 0; !logs().length && i < 1000; i++) await sleep(10);
  assert.deepEqual(logs(), ['2026-11-21T19-05-02_LIVE_unknown.log']);
  await r.rec.close();
});

test('TelemetryService: a silent stream is reopened on a fresh connection (old gRPC channel closed)', async () => {
  let opened = 0;
  let closed = 0;
  let cancelled = 0;
  const svc = new TelemetryService({
    address: 'fake',
    silenceMs: 150,
    retryMs: [20],
    log: () => {},
    clientFactory: () => ({
      openStream: () => {
        opened++;
        return { cancel: () => { cancelled++; } };
      },
      close: () => { closed++; },
    }),
  });
  svc.start();
  await new Promise((r) => setTimeout(r, 1300));
  await svc.stop();
  assert.ok(opened >= 2, `expected reopen, opened=${opened}`);
  // every silent reopen must close the previous channel, so the game never sees piled-up clients
  assert.ok(closed >= opened - 1, `opened=${opened} closed=${closed} cancelled=${cancelled}`);
});

test('startup guard: missing-module errors (mid-update launch) are recognised, other errors are not', () => {
  const real = Object.assign(new Error("Cannot find package 'undici' imported from C:\\x\\resources\\app\\dist-electron\\main.js"), { code: 'ERR_MODULE_NOT_FOUND' });
  assert.equal(isMissingModuleError(real), true);
  assert.equal(isMissingModuleError(Object.assign(new Error("Cannot find module 'bindings'"), { code: 'MODULE_NOT_FOUND' })), true);
  assert.equal(isMissingModuleError(new Error("Cannot find module './app-main-abc.js'")), true);
  assert.equal(isMissingModuleError(new TypeError('x is not a function')), false);
  assert.equal(isMissingModuleError(null), false);
});

test('startup guard: sandboxed preloads must be self-contained', () => {
  assert.deepEqual(preloadBundleProblems('"use strict";const n=require("electron");n.contextBridge.exposeInMainWorld("x",{});'), []);
  // the 0.3.3 preload: dynamic import of a shared chunk
  assert.deepEqual(preloadBundleProblems('const n=require("electron");const t=await R(()=>import("./index.mjs"),[]);'), ["import('./index.mjs')"]);
  assert.deepEqual(preloadBundleProblems('const a=require("./chunk.mjs");'), ["require('./chunk.mjs')"]);
});

test('TelemetryService: another body goes out with the next snapshot, the gear unchanged', async () => {
  const { port, server } = await startFakeGame([{ ...actorFrame() }]);
  const uploads: TelemetryUploadPayload[] = [];
  let body: 'm' | 'f' = 'm';
  const svc = new TelemetryService({
    address: `127.0.0.1:${port}`,
    isSharingEnabled: () => true,
    upload: (p) => (uploads.push(p), true),
    gear: () => ({ slots: { core: 'test_core' }, body }),
    snapshotIntervalMs: 50,
    heartbeatMs: 60_000,
  });
  svc.start();
  await wait(500);
  const bodies = () => uploads.flatMap((u) => (u.kind === 'snapshot' ? [u.gear?.body] : []));
  const before = bodies().length;
  assert.equal(bodies().at(-1), 'm');
  body = 'f';
  await wait(300);
  assert.deepEqual(bodies().slice(before), ['f']);
  svc.stop();
  server.forceShutdown();
});

test('recorder: a released version writes no position line, whatever is read', async () => {
  const { isTestBuild } = await import('../../electron/modules/telemetry/telemetry-recorder');
  const fs = await import('node:fs');
  // every name a released or development package goes by
  const own = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  for (const name of [own.name, own.productName, 'VOIDLOG.GG', 'VOIDLOG.GG Client', 'Electron']) assert.equal(isTestBuild(name), false, name);
  assert.equal(isTestBuild('VOIDLOG.GG Test 050'), true);
  for (const opts of [{}, { positions: isTestBuild(own.productName) }]) {
    const r = await recorderRig(opts);
    r.status('streaming');
    r.frame({ actor: { vitals: { heart_rate: 70 } } });
    r.rec.notePosition({ x: 1, y: 2, z: 3, at: 0, system: 'stanton', body: null });
    r.status('waiting_for_game');
    assert.equal((await r.lines())[0].rows.filter((x: any) => x.kind === 'position').length, 0);
  }
});

test('recorder: in a test build a /showlocation reading is written beside the telemetry, only while a session is open', async () => {
  const r = await recorderRig({ positions: true });
  const fix = { x: 1, y: 2, z: 3, at: Date.parse('2026-11-21T19:05:01.000Z'), system: 'stanton', body: null };
  r.rec.notePosition(fix); // nothing is open yet
  r.status('streaming');
  r.frame({ actor: { vitals: { heart_rate: 70 } } });
  r.rec.notePosition(fix);
  r.status('waiting_for_game');
  const rows = (await r.lines())[0].rows.filter((x: any) => x.kind === 'position');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].x, rows[0].y, rows[0].z, rows[0].readAt, rows[0].system], [1, 2, 3, '2026-11-21T19:05:01.000Z', 'stanton']);
  assert.equal(rows[0].frameAt, '2026-11-21T19:05:02.000Z', 'when the last frame arrived');
  assert.deepEqual(rows[0].gaps, { frames: 0, over200: 0, over1000: 0, longest: 0 });
});

test('recorder: a position line says how the frames had been arriving', async () => {
  const r = await recorderRig({ positions: true });
  r.status('streaming');
  for (const gap of [0, 50, 50, 400, 1500, 50]) {
    r.tick(gap);
    r.frame({ actor: { vitals: { heart_rate: 70 } } });
  }
  r.rec.notePosition({ x: 1, y: 2, z: 3, at: 0, system: 'stanton', body: null });
  r.status('waiting_for_game');
  const row = (await r.lines())[0].rows.find((x: any) => x.kind === 'position');
  assert.deepEqual(row.gaps, { frames: 5, over200: 2, over1000: 1, longest: 1500 });
});
