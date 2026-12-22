/** Ship services (repair, refuel, restock) from telemetry: money taken AND something of the same ship went up. All values are made up. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ShipServiceDetector, type ServiceReading, type ShipService } from '../../electron/modules/telemetry/ship-service';
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { TelemetryService, type TelemetryUploadPayload } from '../../electron/modules/telemetry/telemetry-service';
import { WalletHistory } from '../../electron/modules/wallet-history';
import { ledgerCsv, summarizeSpending } from '../../shared/spending';
import { serviceChanges, serviceTitle } from '../../shared/ship-service-text';

const T0 = Date.parse('2026-12-01T12:00:00.000Z');
const SEAT = 'TEST_Ship_Seat_Pilot_111';
const FULL = { hydrogen: 1, quantum: 1, hull: 1, decoy: 48, noise: 5 };
const USED = { hydrogen: 0.34, quantum: 0.6, hull: 0.72, decoy: 36, noise: 5 };

/** Plays readings twice a second; `steps` change what is read or pay at a given second. */
function play(steps: Array<[sec: number, change: Partial<ServiceReading> & { pay?: number }]>, until: number, first: Partial<ServiceReading> = {}): ShipService[] {
  const d = new ShipServiceDetector();
  let r: ServiceReading = { seat: SEAT, ship: { name: 'Test Ship', className: 'TEST_Ship' }, landed: true, values: USED, ...first };
  const out: ShipService[] = [];
  const todo = [...steps];
  for (let t = 0; t <= until; t += 0.5) {
    let pay = 0;
    while (todo.length && todo[0][0] <= t) {
      const { pay: p, ...change } = todo.shift()![1];
      r = { ...r, ...change };
      pay += p ?? 0;
    }
    const done = d.read(r, T0 + t * 1000);
    if (done) out.push(done);
    if (pay) d.paid(pay, T0 + t * 1000);
  }
  return out;
}

test('ship service: money taken and fuel went up on a landed ship = refuel with the exact amount', () => {
  const [s, ...more] = play([[20, { pay: 1200 }], [21, { values: { ...USED, hydrogen: 1, quantum: 1 } }]], 260);
  assert.equal(more.length, 0);
  assert.deepEqual(s.rose, { hydrogen: { from: 0.34, to: 1 }, quantum: { from: 0.6, to: 1 } });
  assert.deepEqual(s.payments, [{ at: new Date(T0 + 20_000).toISOString(), amount: 1200 }]);
  assert.equal(serviceTitle(s.rose), 'Refuel');
});

test('ship service: the shape of a real refuel: two payments 4 s apart, each fuel jumps seconds after its own', () => {
  const out = play([
    [9.5, { pay: 900 }], [13.5, { values: { ...USED, hydrogen: 0.96, quantum: 1 } }], [13.5, { pay: 100 }], [14.5, { values: { ...USED, quantum: 1, hydrogen: 1 } }], [60, { landed: false }],
  ], 90, { values: { ...USED, hydrogen: 0.96 } });
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].rose, out[0].payments.map((p) => p.amount)], [{ quantum: { from: 0.6, to: 1 }, hydrogen: { from: 0.96, to: 1 } }, [900, 100]]);
});

test('ship service: a value the game was sending all along and that rises a minute after the payment is something else', () => {
  assert.deepEqual(play([[20, { pay: 700 }], [80, { values: FULL }]], 400).map((s) => s.rose), [{}]);
});

test('ship service: repair, refuel and restock a minute apart are one visit; a fourth much later is another', () => {
  const v = { ...USED };
  const out = play([
    [20, { pay: 500 }], [22, { values: { ...v, hull: 1 } }],
    [80, { pay: 300 }], [82, { values: { ...v, hull: 1, hydrogen: 1, quantum: 1 } }],
    [140, { pay: 200 }], [142, { values: FULL }],
    [600, { pay: 50 }],
  ], 900);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].payments.map((p) => p.amount), [500, 300, 200]);
  assert.equal(serviceTitle(out[0].rose), 'Repair, refuel and restock');
  assert.equal(serviceChanges(out[0].rose), 'Hull 72% to 100%, fuel 34% to 100%, quantum fuel 60% to 100%, 12 decoys');
  assert.deepEqual(out[1].rose, {});
});

test('ship service: a tank that fills slowly is one rise from the first value to the last', () => {
  const steps = Array.from({ length: 33 }, (_, i): [number, any] => [21 + i, { values: { ...USED, hydrogen: 0.35 + i * 0.02 } }]);
  const [s] = play([[20, { pay: 900 }], ...steps], 300);
  assert.equal(s.rose.hydrogen!.from, 0.34);
  assert.ok(Math.abs(s.rose.hydrogen!.to - 0.99) < 1e-9);
});

test('ship service: fuel is not sent while systems are off; it counts when it shows up after the payment', () => {
  const off = { hull: 1, decoy: 48, noise: 5 };
  const out = play([
    [10, { seat: '', values: {} }], // got up with 34% known for this seat
    [60, { seat: SEAT, values: off }], [100, { pay: 800 }], [135, { values: { ...off, hydrogen: 1, quantum: 1 } }], [168, { landed: false }],
  ], 200, { values: { ...off, hydrogen: 0.34, quantum: 0.6 } });
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].rose.hydrogen, { from: 0.34, to: 1 });
});

test('ship service: money but nothing visible rose = only possible (missiles and ammo are not sent)', () => {
  const [s] = play([[20, { pay: 1000 }]], 260, { values: FULL });
  assert.deepEqual(s.rose, {});
  assert.equal(s.payments.length, 1);
});

test('ship service: no event without money, in the air, on foot, for another ship, or while counts settle', () => {
  assert.deepEqual(play([[20, { values: FULL }]], 400), [], 'values rose, nothing paid');
  assert.deepEqual(play([[20, { values: FULL, pay: 700 }]], 400, { landed: false }), [], 'paid and refuelled in flight');
  assert.deepEqual(play([[20, { seat: '', values: {}, pay: 700 }]], 400), [], 'paid on foot');
  // A new copy of the ship (claimed) or another one: full tanks under another seat id are no refuel.
  const claimed = play([[10, { seat: '', values: {} }], [30, { seat: 'TEST_Ship_Seat_Pilot_222', values: FULL }], [60, { pay: 700 }]], 400);
  assert.deepEqual(claimed.map((s) => s.rose), [{}]);
  // Sitting down: nothing, then a partial count, then the real one within a second.
  const settle = play([[10, { seat: '', values: {} }], [30, { seat: SEAT, values: { ...FULL, decoy: 0 } }], [30.5, { values: { ...FULL, decoy: 12 } }], [31, { values: FULL }], [31.5, { pay: 700 }]], 400, { values: FULL });
  assert.deepEqual(settle.map((s) => s.rose), [{}]);
});

test('ship service: slow recovery below the step, and a rise long before the payment, are not services', () => {
  assert.deepEqual(play([[20, { values: { ...USED, hydrogen: 0.345 } }], [22, { pay: 100 }]], 400).map((s) => s.rose), [{}]);
  assert.deepEqual(play([[20, { values: FULL }], [200, { pay: 100 }]], 600).map((s) => s.rose), [{}]);
});

const frame = (o: { balance: number; fuel?: number; decoys?: number; landed?: boolean }) => ({
  actor: { vitals: { health: { current: 100, max: 100 } }, state: { seat_name: SEAT, uec_balance: String(o.balance) } },
  vehicle: { state: { name: 'Test Ship', class_name: 'TEST_Ship', health: 1, flight: { state: { is_landed: o.landed ?? true }, ...(o.fuel === undefined ? {} : { instruments: { hydrogen_fuel: o.fuel } }) } } },
  weapons: { countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', ...(o.decoys === 0 ? {} : { amount: o.decoys ?? 48 }) }] },
});

test('telemetry reading: a missing fuel value is unknown, an empty decoy launcher is 0', () => {
  const s = new TelemetryState({ clientId: () => 'c1' });
  s.applyFrame(frame({ balance: 1000, decoys: 0 }), T0);
  assert.deepEqual(s.serviceReading(T0), { seat: SEAT, ship: { name: 'Test Ship', className: 'TEST_Ship' }, landed: true, values: { hull: 1, decoy: 0 } });
  assert.equal(s.serviceReading(T0 + 60_000).seat, '', 'stale: not in a ship any more');
});

/** The service with a hand-fed stream: what it records, uploads and hands to the wallet. */
async function serviceRun(frames: Array<[sec: number, any]>, explained = false) {
  let now = T0;
  let onFrame!: (f: any, bytes: number) => void;
  const sent: TelemetryUploadPayload[] = [];
  const service = new TelemetryService({
    now: () => now, isSharingEnabled: () => true, includeBalance: () => false, upload: (p) => (sent.push(p), true), paymentExplained: () => explained,
    eventFlushMs: 5, snapshotIntervalMs: 5,
    clientFactory: () => ({ openStream: (f: any) => ((onFrame = f), { cancel() {} }), close() {} }),
  });
  const done: ShipService[] = [];
  service.on('ship-service', (s: ShipService) => done.push(s));
  service.start();
  for (let i = 0; i < frames.length; i++) {
    const until = frames[i + 1]?.[0] ?? frames[i][0] + 0.5;
    for (let t = frames[i][0]; t < until; t += 0.5) {
      now = T0 + t * 1000;
      onFrame(frames[i][1], 100);
    }
  }
  await new Promise((r) => setTimeout(r, 40)); // the upload timers
  const events = service.recentEvents.filter((e) => e.type.startsWith('ship_service'));
  service.stop();
  return { sent, done, events };
}

test('privacy: the shared event says what rose and never an amount; the amount only goes to the wallet history', async () => {
  const { sent, done, events } = await serviceRun([
    [0, frame({ balance: 987654, fuel: 0.34 })], [20, frame({ balance: 987654 - 4321, fuel: 0.34 })], [21, frame({ balance: 987654 - 4321, fuel: 1 })], [60, frame({ balance: 987654 - 4321, fuel: 1, landed: false })], [70, frame({ balance: 987654 - 4321, fuel: 1, landed: false })],
  ]);
  assert.deepEqual(done.map((s) => s.payments.map((p) => p.amount)), [[4321]]);
  assert.deepEqual(events.map((e) => [e.type, e.summary]), [['ship_serviced', 'Refuel: Fuel 34% to 100%']]);
  const up = JSON.stringify(sent);
  assert.ok(up.includes('"ship_serviced"'));
  for (const secret of ['4321', '4,321', '987654', '983333', 'balance_changed']) assert.ok(!up.includes(secret), `${secret} left this PC`);
});

test('privacy: a possible ship service is not shared at all; a payment Game.log explains is no service', async () => {
  const paid: Array<[number, any]> = [[0, frame({ balance: 50000, fuel: 1 })], [20, frame({ balance: 49000, fuel: 1 })], [60, frame({ balance: 49000, fuel: 1, landed: false })], [70, frame({ balance: 49000, fuel: 1, landed: false })]];
  const possible = await serviceRun(paid);
  assert.deepEqual(possible.events.map((e) => e.summary), ['Possible ship service: TEST Ship']);
  assert.ok(!JSON.stringify(possible.sent).includes('ship_service'));
  const known = await serviceRun(paid, true);
  assert.deepEqual([known.events.length, known.done.length], [0, 0]);
});

test('wallet history keeps what a payment was for; amounts and times stay as they were', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'svc-')), 'wallet-history.json');
  const w = new WalletHistory(file);
  w.add(-1200, '2026-12-01T12:00:20.000Z');
  w.add(500, '2026-12-01T12:00:21.000Z');
  w.markService(['2026-12-01T12:00:20.000Z', '2026-12-01T12:00:21.000Z'], { id: 'v1', ship: 'TEST Ship', rose: { hydrogen: { from: 0.34, to: 1 } } });
  const c = new WalletHistory(file).get().changes;
  assert.deepEqual(c.map((x) => [x.t, x.delta, !!x.service]), [['2026-12-01T12:00:20.000Z', -1200, true], ['2026-12-01T12:00:21.000Z', 500, false]]);
});

test('spending: ship services are one line with the total, counted once; possible ones stay unexplained', () => {
  const now = new Date(2026, 11, 1, 18);
  const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const sure = { id: 'v1', ship: 'TEST Ship', rose: { hull: { from: 0.72, to: 1 }, hydrogen: { from: 0.34, to: 1 } } };
  const s = summarizeSpending([], now, {
    wallet: { since: at(600), changes: [
      { t: at(60), delta: -500, service: sure }, { t: at(59), delta: -300, service: sure },
      { t: at(30), delta: -1000, service: { id: 'v2', ship: 'TEST Ship', rose: {} } },
      { t: at(10), delta: -40 },
    ] },
  });
  assert.equal(s.all, 1840, 'nothing twice');
  assert.deepEqual(s.ledger.map((e) => [e.kind, e.amount, e.label]).sort(), [
    ['other-out', 1000, 'Possible ship service, TEST Ship'],
    ['other-out', 40, 'Other money out, reason not in the game data'],
    ['service', 800, 'Repair and refuel, TEST Ship'],
  ].sort());
  assert.equal(s.ledger.find((e) => e.kind === 'service')!.detail, 'Hull 72% to 100%, fuel 34% to 100%');
  assert.ok(ledgerCsv(s.ledger).includes('"Repair and refuel, TEST Ship: Hull 72% to 100%, fuel 34% to 100%",,800,wallet'));
});

test('spending: his answer: Yes counts a possible one as ship services, No takes any out of them, none undoes it', () => {
  const now = new Date(2026, 11, 1, 18);
  const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'svc-')), 'wallet-history.json');
  const w = new WalletHistory(file);
  w.add(-1000, at(30));
  w.add(-800, at(60));
  w.markService([at(30)], { id: 'v2', ship: 'TEST Ship', rose: {} });
  w.markService([at(60)], { id: 'v1', ship: 'TEST Ship', rose: { hull: { from: 0.5, to: 1 } } });
  const view = () => {
    const d = new WalletHistory(file).get();
    return summarizeSpending([], now, { wallet: { since: at(600), changes: d.changes } }).ledger.map((e) => [e.service ?? '', e.kind, e.amount]).sort();
  };
  assert.deepEqual(view(), [['detected', 'service', 800], ['possible', 'other-out', 1000]]);
  assert.equal(new WalletHistory(file).answerService('v2', 'yes'), true);
  assert.deepEqual(view(), [['confirmed', 'service', 1000], ['detected', 'service', 800]]);
  new WalletHistory(file).answerService('v1', 'no');
  assert.deepEqual(view(), [['', 'other-out', 800], ['confirmed', 'service', 1000]]);
  new WalletHistory(file).answerService('v1', null);
  assert.deepEqual(view(), [['confirmed', 'service', 1000], ['detected', 'service', 800]]);
  assert.equal(new WalletHistory(file).answerService('nope', 'yes'), false);
  assert.deepEqual(new WalletHistory(file).get().changes.map((c) => c.delta), [-1000, -800], 'amounts untouched');
});

test('spending: a purchase Game.log knows is that purchase, also when telemetry thought of services', () => {
  const now = new Date(2026, 11, 1, 18);
  const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  const s = summarizeSpending([{ id: 'p', timestamp: at(60), item: 'a', itemName: 'Test Item', quantity: 1, price: 700, currency: 'UEC', action: 'buy' }], now, {
    wallet: { since: at(600), changes: [{ t: at(60), delta: -700, service: { id: 'v', ship: 'TEST Ship', rose: {} } }] },
  });
  assert.equal(s.all, 700);
  assert.deepEqual(s.ledger.map((e) => e.kind), ['shop']);
});

test('timeline: a possible ship service can be answered, the answer shows and survives rebuilding the view; never folded away', async () => {
  const { eventView, foldEvents } = await import('../../shared/telemetry/live-model');
  const ev = (id: string, answer?: string) => ({ id: `tm_${id}`, type: 'ship_service_possible', at: '2026-12-01T12:00:00.000Z', summary: 'Possible ship service: TEST Ship', userId: 'me', data: { localOnly: true, serviceId: id, ...(answer ? { answer } : {}) } });
  assert.deepEqual(eventView(ev('v1') as any).service, { id: 'v1' });
  assert.deepEqual(eventView(ev('v1', 'yes') as any).service, { id: 'v1', answer: 'yes' });
  assert.equal(eventView({ ...ev('v1'), type: 'ship_serviced' } as any).service, undefined, 'only the possible ones ask');
  assert.equal(foldEvents([ev('v1'), ev('v2')].map((e) => eventView(e as any))).length, 2);
  // the service notes the answer on its own record, which the page sends again
  const s = new TelemetryService({});
  s.recentEvents.push(ev('v1') as any, ev('v2') as any);
  let told = 0;
  s.on('service-answered', () => told++);
  s.answerService('v1', 'no');
  assert.deepEqual(s.recentEvents.map((e) => e.data?.answer), ['no', undefined]);
  s.answerService('v1', null);
  assert.deepEqual([s.recentEvents[0].data?.answer, told], [undefined, 2]);
});

test('medical bed: the service records the player\'s own health from each frame (a gauge with only a max reads 0)', async () => {
  const { ownHealth } = await import('../../electron/modules/medical-bed');
  ownHealth.clear();
  let onFrame!: (f: any, bytes: number) => void;
  let now = T0;
  const service = new TelemetryService({ now: () => now, clientFactory: () => ({ openStream: (f: any) => ((onFrame = f), { cancel() {} }), close() {} }) } as any);
  service.start();
  onFrame({ actor: { vitals: { health: { current: 40, max: 100 } } } }, 10);
  now += 3000;
  onFrame({ actor: { vitals: { health: { max: 100 } } } }, 10);
  now += 3000;
  onFrame({ vehicle: { state: {} } }, 10); // no actor in this frame: nothing recorded
  service.stop();
  assert.deepEqual(ownHealth.samples().map((s) => [s.at - T0, s.health]), [[0, 40], [3000, 0]]);
  ownHealth.clear();
});
