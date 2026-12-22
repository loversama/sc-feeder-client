/** The ship's voice channel, from Game.log (ship-channel.ts), and how it reaches the snapshot upload. Made-up names. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShipChannel, shipChannel } from '../../electron/modules/telemetry/ship-channel';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';

const at = '<2026-12-01T12:00:00.000Z>';
const joined = (c: string) => `${at} [Notice] <SHUDEvent_OnNotification> Added notification "You have joined channel '${c}'.\n${at}    "You have joined channel '${c}'.\n: " [12]\n`;
const left = (c: string) => `${at} [Notice] <SHUDEvent_OnNotification> Added notification "You have left the channel '${c}'.\n: " [13] to queue.\n`;
const joinPU = `${at} [Notice] <Join PU> address[0.0.0.0] port[1] shard[pub_test_1] locationId[-1] [Team_GameServices]\n`;
const SHIP = 'Origin 600i';
const FRIENDS = `${SHIP} : Other-Owner`;
const MINE = `${SHIP} : Test-Pilot`;
const SEAT = 'ORIG_600i_Seat_Bridge_Right_9000000000409';
const reading = (...log: string[]) => {
  const c = new ShipChannel();
  c.begin();
  for (const l of log) c.noteChunk(l);
  return c;
};

test('the channel of the ship you sit in, whatever else you have joined; not a ship you only walked through', () => {
  const c = reading(joined('Anvil Liberator : Other-Owner'), joined(FRIENDS), joined('RSI Ursa : Other-Owner'));
  assert.equal(c.channel(SHIP, SEAT), FRIENDS);
  assert.equal(c.channel('Origin 600i Touring', SEAT), '');
  assert.equal(c.channel(SHIP, ''), undefined, 'standing');
  assert.equal(c.channel(undefined, SEAT), undefined, 'no ship');
});

test('your own ship and a friend\'s of the same model, both still joined: neither is sent', () => {
  const c = reading(joined(MINE), joined(FRIENDS));
  assert.equal(c.channel(SHIP, SEAT), '');
  c.noteChunk(left(MINE));
  assert.equal(c.channel(SHIP, SEAT), FRIENDS);
});

test('left ends it; another player\'s join or leave does not count', () => {
  const c = reading(joined(FRIENDS), `${at} Other-Owner has left the channel '${FRIENDS}'.: " [112] to queue.\n`);
  assert.equal(c.channel(SHIP, SEAT), FRIENDS);
  c.noteChunk(left(FRIENDS));
  assert.equal(c.channel(SHIP, SEAT), '');
  c.noteChunk(`${at} Other-Owner has joined the channel '${FRIENDS}'.: " [113] to queue.\n`);
  assert.equal(c.channel(SHIP, SEAT), '');
});

test('app restarted mid-game: the log read from its start gives the channel back; before that it says nothing', () => {
  const log = joinPU + joined(MINE) + left(MINE) + joined(FRIENDS);
  const c = new ShipChannel();
  assert.equal(c.channel(SHIP, SEAT), undefined);
  c.begin();
  c.noteChunk(log);
  assert.equal(c.channel(SHIP, SEAT), FRIENDS);
  // in pieces cut anywhere, also with Windows line ends
  for (const text of [log, log.replace(/\n/g, '\r\n')])
    for (const n of [1, 7, 64]) assert.equal(reading(...(text.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g')) ?? [])).channel(SHIP, SEAT), FRIENDS);
});

test('another server shard, the menu or a new log: the channels of before are gone', () => {
  assert.equal(reading(joined(FRIENDS), joinPU).channel(SHIP, SEAT), '');
  assert.equal(reading(joined(FRIENDS), `${at} Requesting game mode Frontend_Main/SC_Frontend\n`).channel(SHIP, SEAT), '');
  const c = reading(joined(FRIENDS));
  c.begin();
  assert.equal(c.channel(SHIP, SEAT), '');
});

test('the snapshot upload carries it beside the snapshot, also when it goes away, and never in a log line', async () => {
  shipChannel.reset();
  let onFrame!: (f: any, bytes: number) => void;
  let now = Date.parse('2026-12-01T12:00:00.000Z');
  const sent: TelemetryUploadPayload[] = [];
  const logged: string[] = [];
  const svc = new TelemetryService({ now: () => now, log: (_l: string, m: string) => logged.push(m), isSharingEnabled: () => true, includeBalance: () => false, upload: (p) => (sent.push(p), true), snapshotIntervalMs: 5, eventFlushMs: 5, heartbeatMs: 60_000, clientFactory: () => ({ openStream: (f: any) => ((onFrame = f), { cancel() {} }), close() {} }) } as any);
  svc.start();
  const frame = (seat: string) => ({ actor: { vitals: { health: { current: 100, max: 100 } }, state: seat ? { seat_name: seat } : {} }, vehicle: { state: { name: SHIP, class_name: 'ORIG_600i', health: 1 } } });
  const step = async () => { now += 1000; onFrame(frame(SEAT), 10); await new Promise((r) => setTimeout(r, 30)); };
  const last = () => sent.filter((p): p is Extract<TelemetryUploadPayload, { kind: 'snapshot' }> => p.kind === 'snapshot').at(-1)!;
  await step();
  assert.ok(!('vehicleChannel' in last()), 'no log read yet');
  shipChannel.begin();
  shipChannel.noteChunk(joined(FRIENDS));
  await step();
  assert.equal(last().vehicleChannel, FRIENDS);
  assert.ok(!JSON.stringify(last().snapshot).includes('Other-Owner'));
  shipChannel.noteChunk(left(FRIENDS));
  await step();
  assert.equal(last().vehicleChannel, '');
  assert.ok(!JSON.stringify([logged, svc.lastSharedSnapshot]).includes('Other-Owner'));
  svc.stop();
  shipChannel.reset();
});
