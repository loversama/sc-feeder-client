import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractPay, type PayContract, type PayFacts } from '../../shared/contract-pay';

// Made-up contract and amounts.
const END = Date.parse('2026-01-02T12:00:00.000Z');
const at = (s: number) => new Date(END + s * 1000).toISOString();
const done: PayContract = { id: 'm1', endedAt: at(0), complete: true, live: true, channel: 'LIVE', gameMode: 'PU', contractId: 'def-1', contractName: 'Sample_Sweep', shared: false, party: 'alone' };
const paid = (s: number, delta = 62_000, gap = 1) => ({ at: at(s), delta, previousReadingAt: at(s - gap) });
const facts = (over: Partial<PayFacts> = {}): PayFacts => ({ changes: [paid(1.5)], ends: [{ id: 'm1', at: at(0) }], spent: [], cargoSales: [], ...over });
const pay = (c: Partial<PayContract> = {}, f: Partial<PayFacts> = {}, now = END + 60_000) => contractPay({ ...done, ...c }, facts(f), now);

test('a contract done alone with one increase right after it: that is its pay', () => {
  assert.deepEqual(pay(), { amount: 62_000 });
  assert.deepEqual(pay({ contractId: undefined }), { amount: 62_000 }, 'known by its internal name');
  assert.deepEqual(pay({ contractName: undefined }), { amount: 62_000 }, 'known by its id');
});

test('rule 1: only Complete, live, on the LIVE servers, not Arena Commander', () => {
  assert.deepEqual(pay({ complete: false }), { no: 'not-complete' });
  assert.deepEqual(pay({ live: false }), { no: 'not-live' }, 'read from an old log');
  for (const channel of ['PTU', 'EPTU', 'HOTFIX', '']) assert.deepEqual(pay({ channel }), { no: 'not-the-live-game' }, `test server ${channel}`);
  for (const gameMode of ['AC', 'Unknown']) assert.deepEqual(pay({ gameMode }), { no: 'not-the-live-game' });
});

test('rule 2: no other contract ended within 15 seconds, before or after', () => {
  for (const s of [-15, -1, 0, 1, 15]) assert.deepEqual(pay({}, { ends: [{ id: 'm1', at: at(0) }, { id: 'm2', at: at(s) }] }), { no: 'other-contract' }, `${s} s`);
  assert.deepEqual(pay({}, { ends: [{ id: 'm2', at: at(-16) }, { id: 'm3', at: at(16) }] }), { amount: 62_000 });
  assert.deepEqual(pay({}, {}, END + 14_000), { no: 'too-early' }, 'another one could still end');
});

test('rule 3: exactly one change around the end, an increase, between 1 s before and 4 s after', () => {
  assert.deepEqual(pay({}, { changes: [] }), { no: 'no-change' });
  for (const s of [-3, 10]) assert.deepEqual(pay({}, { changes: [paid(1.5), paid(s, -500)] }), { no: 'several-changes' }, `second change at ${s} s`);
  assert.deepEqual(pay({}, { changes: [paid(-4), paid(1.5), paid(11)] }), { amount: 62_000 }, 'further off does not matter');
  assert.deepEqual(pay({}, { changes: [paid(1.5, -62_000)] }), { no: 'not-an-increase' });
  for (const s of [-1, 4]) assert.deepEqual(pay({}, { changes: [paid(s)] }), { amount: 62_000 });
  for (const s of [-2, 5, 9]) assert.deepEqual(pay({}, { changes: [paid(s)] }), { no: 'timing' }, `${s} s`);
});

test('rule 4: no gap in the telemetry before the change', () => {
  assert.deepEqual(pay({}, { changes: [paid(1.5, 62_000, 2)] }), { amount: 62_000 });
  assert.deepEqual(pay({}, { changes: [paid(1.5, 62_000, 2.5)] }), { no: 'gap' });
  assert.deepEqual(pay({}, { changes: [{ at: at(1.5), delta: 62_000 }] }), { no: 'gap' }, 'no previous reading known');
});

test('rule 5: nothing bought, refuelled, serviced, claimed or sent then; no cargo sale in the 3 minutes before', () => {
  for (const s of [-3, 0, 1.5, 10]) assert.deepEqual(pay({}, { spent: [at(s)] }), { no: 'spending' }, `purchase at ${s} s`);
  assert.deepEqual(pay({}, { spent: [at(-4), at(11)] }), { amount: 62_000 });
  assert.deepEqual(pay({}, { spent: ['?'] }), { no: 'spending' }, 'a time that cannot be read');
  for (const s of [-180, -60, 5]) assert.deepEqual(pay({}, { cargoSales: [at(s)] }), { no: 'cargo-sale' }, `sale at ${s} s`);
  assert.deepEqual(pay({}, { cargoSales: [at(-181)] }), { amount: 62_000 });
});

test('rule 6: alone for the whole contract, and it was not shared', () => {
  assert.deepEqual(pay({ party: 'party' }), { no: 'party' });
  assert.deepEqual(pay({ party: 'unknown' }), { no: 'party' }, 'party unknown counts as party');
  assert.deepEqual(pay({ shared: true }), { no: 'shared' });
});

test('rule 7: a contract known by its title only never counts', () => {
  assert.deepEqual(pay({ contractId: undefined, contractName: undefined }), { no: 'unknown-contract' });
});
