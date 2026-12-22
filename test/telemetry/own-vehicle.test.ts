/** The vehicle the player is in, from Game.log (own-vehicle.ts) and how it reaches the snapshot upload. Made-up ids. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OwnVehicle, ownVehicle, seatIdOf, vehicleFromLogLine, SEAT_GAP_MAX } from '../../electron/modules/telemetry/own-vehicle';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';

const T0 = Date.parse('2026-12-01T12:00:00.000Z');
const ts = (s: number) => new Date(T0 + s * 1000).toISOString();
const SHIP = 'ORIG_600i_9000000000100';
const nav = (s: number, kind: string, v = SHIP) => `<${ts(s)}> [Notice] <${kind}> [ItemNavigation][CL][12345] | NOT AUTH | ${v}[${v.split('_').at(-1)}]|CSCItemNavigation::Something|text [Team_CGP4][QuantumTravel]`;
const driver = (s: number, v = SHIP) => `<${ts(s)}> [Notice] <Vehicle Control Flow> CVehicleMovementBase::ClearDriver: Local client node [9000000000001] releasing control token for '${v}' [${v.split('_').at(-1)}] [Team_CGP4][Vehicle]`;
const SEAT = 'ORIG_600i_SCItem_Seat_Pilot_9000000000156';

test('only lines that name the player\'s own vehicle count; "Server Rerouted" names ships nearby and never does', () => {
  for (const k of ['Failed to get starmap route data!', 'Player Requested Fuel to Quantum Target - Server Routing', 'Player Selected Quantum Target - Local', 'Calculate Route', 'Local Route Guard - Server Reset Blocked', 'Quantum Drive Arrived - Arrived at Final Destination'])
    assert.deepEqual(vehicleFromLogLine(nav(0, k)), { id: '9000000000100', cls: 'ORIG_600i', at: T0 }, k);
  assert.deepEqual(vehicleFromLogLine(driver(5)), { id: '9000000000100', cls: 'ORIG_600i', at: T0 + 5000 });
  assert.equal(vehicleFromLogLine(nav(0, 'Local Route Guard - Server Rerouted')), null);
  assert.equal(vehicleFromLogLine(`<${ts(0)}> [Notice] <Vehicle Destroyed> Vehicle '${SHIP}' [9000000000100] class 'ORIG_600i' destroyed`), null);
  assert.equal(vehicleFromLogLine(`<${ts(0)}> [Notice] <Local Route Guard - Server Rerouted> [CL][12345] | NULL ENTITY|x`), null);
  assert.deepEqual(vehicleFromLogLine(nav(0, 'Calculate Route', 'ANVL_Lightning_F8C_9000000000200'))?.cls, 'ANVL_Lightning_F8C');
  assert.equal(seatIdOf(SEAT), 9000000000156n);
  assert.equal(seatIdOf('Seat_Pilot'), null);
});

test('sent only in that vehicle: same class, line after boarding, seat just above the vehicle; anything else clears it', () => {
  const o = new OwnVehicle();
  o.observe(T0 + 10_000, 'ORIG_600i'); // boarded at +10 s
  o.noteLine(nav(2, 'Failed to get starmap route data!')); // before boarding (and the 5 s slack): not this visit
  assert.equal(o.id('ORIG_600i', SEAT), null);
  o.noteLine(nav(20, 'Quantum Drive Arrived - Arrived at Final Destination'));
  assert.equal(o.id('ORIG_600i', SEAT), '9000000000100');
  assert.equal(o.id('ORIG_600i', 'ORIG_600i_SCItem_Seat_Pilot_9000000000050'), null, 'seat below the vehicle');
  assert.equal(o.id('ORIG_600i', `ORIG_600i_SCItem_Seat_Pilot_${9000000000100n + BigInt(SEAT_GAP_MAX) + 1n}`), null, 'seat too far above');
  assert.equal(o.id('ORIG_600i', ''), null, 'no seat');
  assert.equal(o.id('ANVL_Lightning_F8C', SEAT), null, 'another class');
  o.observe(T0 + 30_000, ''); // left the vehicle
  assert.equal(o.id('ORIG_600i', SEAT), null);
  o.observe(T0 + 40_000, 'ORIG_600i'); // a 600i again: the old line does not carry over
  assert.equal(o.id('ORIG_600i', SEAT), null);
  o.noteLine(nav(41, 'Failed to get starmap route data!', 'ORIG_600i_9000000000900'));
  assert.equal(o.id('ORIG_600i', SEAT), null, 'the seat does not belong to that 600i');
  assert.equal(o.id('ORIG_600i', 'ORIG_600i_SCItem_Seat_Pilot_9000000000931'), '9000000000900');
  o.noteLine(nav(42, 'Failed to get starmap route data!', 'ANVL_Lightning_F8C_9000000000200'));
  assert.equal(o.id('ORIG_600i', 'ORIG_600i_SCItem_Seat_Pilot_9000000000931'), null, 'a line about another class replaces it');
});

test('the snapshot upload carries vehicleEntityId only while proven, beside the snapshot (never inside it)', async () => {
  ownVehicle.reset();
  let onFrame!: (f: any, bytes: number) => void;
  let now = T0;
  const sent: TelemetryUploadPayload[] = [];
  const svc = new TelemetryService({ now: () => now, isSharingEnabled: () => true, includeBalance: () => false, upload: (p) => (sent.push(p), true), snapshotIntervalMs: 5, eventFlushMs: 5, heartbeatMs: 1, clientFactory: () => ({ openStream: (f: any) => ((onFrame = f), { cancel() {} }), close() {} }) } as any);
  svc.start();
  const frame = (inShip: boolean) => ({ actor: { vitals: { health: { current: 100, max: 100 } }, state: inShip ? { seat_name: SEAT } : {} }, ...(inShip ? { vehicle: { state: { name: 'Origin 600i', class_name: 'ORIG_600i', health: 1 } } } : {}) });
  const wait = () => new Promise((r) => setTimeout(r, 30));
  const snaps = () => sent.filter((p): p is Extract<TelemetryUploadPayload, { kind: 'snapshot' }> => p.kind === 'snapshot');
  onFrame(frame(true), 10); // boards at T0
  await wait();
  assert.ok(snaps().length && snaps().every((s) => s.vehicleEntityId === undefined), 'not proven yet');
  ownVehicle.noteLine(nav(5, 'Failed to get starmap route data!'));
  now = T0 + 6000;
  onFrame(frame(true), 10);
  await wait();
  const last = snaps().at(-1)!;
  assert.equal(last.vehicleEntityId, '9000000000100');
  assert.ok(!JSON.stringify(last.snapshot).includes('9000000000100'), 'not inside the snapshot');
  now = T0 + 20_000;
  onFrame(frame(false), 10); // left the ship
  now = T0 + 30_000;
  onFrame(frame(false), 10);
  await wait();
  assert.equal(snaps().at(-1)!.vehicleEntityId, undefined);
  svc.stop();
  ownVehicle.reset();
});
