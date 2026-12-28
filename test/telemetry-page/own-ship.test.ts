/** His own ship and vitals for the app's own Map page: same units as the server's vessel; never in the star map upload. Made-up values. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';

const T0 = 1_800_000_000_000;
const actor = (hp: number | null = 100, heart = 72) => ({ actor: { vitals: { health: hp === null ? { max: 100 } : { current: hp, max: 100 }, heart_rate: heart }, state: {} } });
const vehicle = (shields?: unknown) => ({ vehicle: { state: { name: 'TEST_Ship_123456789', class_name: 'TEST_Ship', health: 0.876, ...(shields === undefined ? {} : { shields }) } } });

test('in a ship: class, name, hull, shields and faces in whole percent like the server; facesKnown says if faces came', () => {
  const s = new TelemetryState();
  s.applyFrame({ ...actor(), ...vehicle({ level: 0.5, faces: [1, 0.25, 0, 0.994] }) }, T0);
  assert.deepEqual(s.self(T0), { ship: { className: 'TEST_Ship', name: 'TEST_Ship_123456789', hull: 88, shields: 50, faces: [100, 25, 0, 99], facesKnown: true } });
  const t = new TelemetryState();
  t.applyFrame({ ...actor(), ...vehicle() }, T0);
  assert.deepEqual(t.self(T0).ship, { className: 'TEST_Ship', name: 'TEST_Ship_123456789', hull: 88, shields: null, faces: [], facesKnown: false });
  const u = new TelemetryState();
  u.applyFrame({ ...actor(), ...vehicle({ level: 1 }) }, T0);
  assert.deepEqual([u.self(T0).ship!.faces, u.self(T0).ship!.facesKnown], [[], false]);
});

test('on foot: health, heart rate, downed and dead; unknown health is null, never 0; nothing when stale', () => {
  const s = new TelemetryState();
  s.applyFrame(actor(64, 88.6), T0);
  assert.deepEqual(s.self(T0), { foot: { health: 64, heartRate: 89, downed: false, dead: false } });
  s.applyFrame({ ...actor(null, 40), events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DOWNED' }] } }, T0 + 1000);
  assert.deepEqual(s.self(T0 + 1000).foot, { health: null, heartRate: 40, downed: true, dead: false });
  s.applyFrame({ ...actor(null, 0), events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DEAD' }] } }, T0 + 5000);
  assert.deepEqual(s.self(T0 + 5000).foot, { health: null, heartRate: null, downed: false, dead: true });
  assert.deepEqual(s.self(T0 + 65_000), {}, 'a minute of silence: nothing');
});

test('privacy: the star map upload carries only place and quantum, even when the frame holds ship and vitals', () => {
  const sent: TelemetryUploadPayload[] = [];
  let onFrame!: (frame: any, bytes: number, raw?: Uint8Array) => void;
  const s = new TelemetryService({
    upload: (p) => (sent.push(p), true), isSharingEnabled: () => true, shareMap: () => true, now: () => T0,
    clientFactory: () => ({ openStream: (f: any) => ((onFrame = f), { cancel() {} }), close() {} }),
  });
  (s.local as any).apply = () => {};
  (s.local as any).mapFrame = () => ({ v: 1, at: T0, place: [{ id: 'A', name: 'A' }], quantum: null, ship: { className: 'TEST_Ship', hull: 88 }, foot: { health: 64 } });
  s.start();
  onFrame({ ...actor(), ...vehicle({ level: 1, faces: [1, 1, 1, 1] }) }, 100, new Uint8Array(0));
  s.stop();
  const maps = sent.filter((p) => p.kind === 'map');
  assert.equal(maps.length, 1);
  assert.deepEqual(Object.keys(maps[0]).sort(), ['kind', 'place', 'quantum']);
});

test('what the ship is doing comes with it, and only what the game reports', () => {
  const s = new TelemetryState();
  const flight = { state: { gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYING', is_landed: 'true' }, instruments: { speed: 12.6, radar_altitude: 3.2, boost: { engaged: true } } };
  s.applyFrame({ ...actor(), vehicle: { state: { class_name: 'TEST_Ship', flight, master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION', spooled: 'true' } } } }, T0);
  const { gear, boost, mode, spooled, landed, speed, agl } = s.self(T0).ship!;
  assert.deepEqual({ gear, boost, mode, spooled, landed, speed, agl }, { gear: 'lowering', boost: true, mode: 'nav', spooled: true, landed: true, speed: 13, agl: 3 });
  const t = new TelemetryState();
  t.applyFrame({ ...actor(), ...vehicle() }, T0);
  for (const k of ['gear', 'boost', 'mode', 'spooled', 'landed', 'speed', 'agl']) assert.ok(!(k in t.self(T0).ship!), k);
});
