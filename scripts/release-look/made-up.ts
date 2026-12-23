/** Made-up data for release-look.mjs: the VOIDLOG server (port 5324) and a game that streams telemetry. No real names. */
import * as grpc from '@grpc/grpc-js';
import { FakeVoidlogServer, makeToken } from '../../test/telemetry/fake-voidlog-server';
import { encodeFull } from '../../test/telemetry/full-frame';
import { loadTelemetryRoot, TELEMETRY_PACKAGE, TELEMETRY_SERVICE } from '../../electron/modules/telemetry/telemetry-client';

export { makeToken };
const G = 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_';
const ORGS = [{ tag: 'TESTORG', name: 'Test Org' }];
const PEOPLE = ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli', 'Test_Fen', 'Test_Gus', 'Test_Hal_With_A_Very_Long_Name'];
const GEAR = { slots: { helmet: 'cds_combat_medium_helmet_01_02_01', core: 'cds_combat_medium_core_01_02_01', legs: 'ccc_medium_armor_legs_01_01_shrike', primary1: 'behr_rifle_ballistic_01', sidearm: 'klwe_pistol_energy_01' } };

/** Test_Ava flies an Origin M60, Test_Bo and Test_Cy share a ship, the others are on foot. */
const shipOf = (i: number) => (i === 0 ? 'ORIG_M60' : i < 3 ? 'RSI_Constellation_Andromeda' : null);
const vitals = { health: { current: 88, max: 100 }, oxygen: { current: 90, max: 100 }, heart_rate: 72, hunger: { current: 70, max: 100 }, thirst: { current: 64, max: 100 } };
function board() {
  const now = new Date().toISOString();
  return {
    generatedAt: now,
    players: PEOPLE.map((name, i) => ({
      userId: name, username: name, clientId: '', gear: GEAR, capturedAt: now, receivedAt: now, ...(shipOf(i) ? { shipKey: i ? 'b' : 'a' } : {}),
      snapshot: { actor: { vitals, state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } }, ...(shipOf(i) ? { vehicle: { state: { class_name: shipOf(i), name: shipOf(i), health: 0.8, shields: { level: 0.7, faces: [1, 0.7, 0.2, 0.5] }, flight: { state: {}, instruments: { speed: 214, heading: 72 } } } } } : {}) },
    })),
    timeline: [],
  };
}
const party = () => ({
  selfId: 'me', party: { id: 'p', name: 'Test party', source: 'game' },
  roster: { members: PEOPLE.map((name, i) => ({ userId: name, name, status: shipOf(i) ? 'ship' : 'foot', health: 88, o2: 90, shipKey: null })), ships: [] },
});

export async function server() {
  const s = new FakeVoidlogServer();
  /** The body cam of Test_Dee: while `cam.on` it gives a picture, afterwards nothing answers for it. */
  const cam = { on: true, jpeg: Buffer.alloc(0), asked: [] as string[] };
  s.onHttp = (req, res) => {
    const p = new URL(req.url!, 'http://x').pathname;
    cam.asked.push(p);
    const say = (body: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (p === '/api/overlay/my-orgs') return say({ orgs: ORGS });
    if (p.startsWith('/api/telemetry/board/org/')) return say(board());
    if (p === '/api/overlay/party/me') return say(party());
    if (p.startsWith('/api/telemetry/bodycam/') && p.endsWith('/frame')) return cam.on ? res.writeHead(200, { 'content-type': 'image/jpeg' }).end(cam.jpeg) : say({}, 404);
    if (p.startsWith('/api/telemetry/bodycam/')) return cam.on ? say({ frames: [{ userId: 'Test_Dee', username: 'Test_Dee', ageMs: 1000, live: false }] }) : say({}, 503);
    say({}, 404);
  };
  s.handlers.set('overlay_orgs', () => ({ ok: true, orgs: ORGS }));
  s.handlers.set('subscribe_telemetry_board', (d) => (setTimeout(() => s.emitAll('telemetryBoard', { ok: true, scope: 'org', tag: d?.tag, board: board() }), 50), { ok: true }));
  s.handlers.set('subscribe_party_board', () => ({ ok: true, selfId: 'me', roster: party().roster }));
  s.frontend = true;
  await s.start(5324);
  return { s, cam };
}

/** The game: seated in a ship with the gear down ('ship'), or on foot ('foot'), inside an armistice zone or not. */
export function game(address: string) {
  const root = loadTelemetryRoot();
  const req = root.lookupType(`${TELEMETRY_PACKAGE}.TelemetryStreamRequest`);
  const res = root.lookupType(`${TELEMETRY_PACKAGE}.TelemetryStreamResponse`);
  const state = { at: 'ship' as 'ship' | 'foot', armistice: false, warning: false };
  const frame = () => {
    const foot = state.at === 'foot';
    const f: any = { actor: { vitals, state: foot ? { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } : { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', crew_role: 'ACTOR_CREW_ROLE_PILOT', seat_name: 'Seat_Pilot' } } };
    if (!foot) f.vehicle = { state: { name: 'ORIG_M60_123456789012', class_name: 'ORIG_M60', manufacturer: 'Origin Jumpworks', type: 'VEHICLE_TYPE_SPACESHIP', health: 0.9, shields: { level: 0.8, faces: [0.8, 0.8, 0.8, 0.8] }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, ...(state.warning ? { annunciators: { wpn: 'ANNUNCIATOR_STATE_MAJOR_ON' } } : {}), flight: { state: { is_landed: true, gear: `${G}DEPLOYED` }, instruments: { speed: 0, heading: 197, hydrogen_fuel: 0.6, quantum_fuel: 0.74 } } } };
    return Buffer.from(encodeFull(f, { actor: { state: { whereabouts: { path: [{ label: 'Stanton System' }], armistice: state.armistice } } } } as any));
  };
  const srv = new grpc.Server();
  srv.addService(
    { TelemetryStream: { path: `/${TELEMETRY_SERVICE}/TelemetryStream`, requestStream: false, responseStream: true, requestSerialize: (o: any) => Buffer.from(req.encode(req.fromObject(o)).finish()), requestDeserialize: (b: Buffer) => req.toObject(req.decode(b)), responseSerialize: (o: any) => o, responseDeserialize: (b: Buffer) => res.toObject(res.decode(b)) } } as any,
    { TelemetryStream: (call: any) => { const t = setInterval(() => call.write(frame()), 200); call.on('cancelled', () => clearInterval(t)); } } as any,
  );
  srv.bindAsync(address, grpc.ServerCredentials.createInsecure(), () => {});
  return { state, stop: () => srv.forceShutdown() };
}
