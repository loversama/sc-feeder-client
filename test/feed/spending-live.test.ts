/** The open Spending page follows every change by itself. Made-up values only. */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getEventStore } from '../../electron/modules/event-store';
import { getSpending } from '../../electron/modules/spending';
import { initWalletHistory } from '../../electron/modules/wallet-history';
import { noteSpendingLoad, SPENDING_GAP_MS, SPENDING_SLOW_GAP_MS, watchSpending } from '../../electron/modules/spending-live';
import { followSpending, freshRows, msToMidnight, SLOW_POLL_MS } from '../../shared/spending-live';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const row = (id: string, eventType: string, eventData: Record<string, unknown> = {}, at = Date.now()) =>
  ({ id, timestamp: new Date(at).toISOString(), killers: [], victims: [], deathType: 'Unknown', eventDescription: `Made up ${id}`, isPlayerInvolved: true, eventType, eventData }) as any;

/** A page as the app has it: shown or hidden, and what it last loaded. */
function page(load: () => Promise<unknown>) {
  let changed = () => {};
  let seen = () => {};
  const watched: boolean[] = [];
  const doc = { hidden: false, addEventListener: (_t: string, cb: () => void) => void (seen = cb), removeEventListener: () => {} };
  const stop = followSpending({ load, watch: (on) => watched.push(on), onChanged: (cb) => ((changed = cb), () => {}), doc });
  return { doc, watched, stop, change: () => changed(), see: () => seen() };
}

async function until(ok: () => boolean) {
  const end = Date.now() + 1000;
  while (!ok()) {
    assert.ok(Date.now() < end, 'not shown within 1 s');
    await sleep(10);
  }
}

test('a purchase, a sale, a contract payment and a wallet change each show within 1 s with the page open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-live-'));
  process.env.FEED_TEST_DIR = dir;
  const store = getEventStore();
  await store.initialize();
  const wallet = initWalletHistory(dir);
  let shown = getSpending().summary;
  const open = page(async () => void (shown = getSpending().summary));
  let told = 0;
  // Messages between the processes arrive a moment later, never inside the write.
  watchSpending({ id: 1, isDestroyed: () => false, send: () => { told++; setImmediate(open.change); } }, true);
  const line = (label: RegExp, estimate = false) => shown.ledger.some((e) => label.test(e.label) && !!e.estimate === estimate);

  await store.addEvent(row('buy_1', 'shop_transaction', { action: 'buy', price: 1200, itemName: 'Test Helmet', shopName: 'Test Shop' }), 'local');
  await until(() => line(/Test Helmet/));

  await store.addEvent(row('sell_1', 'shop_transaction', { action: 'sell', commodity: true, price: 5000, shopName: 'Test Kiosk' }), 'local');
  await until(() => line(/Sold cargo/, true));
  wallet.add(5000);
  await until(() => line(/Sold cargo/));

  await store.addEvent(row('done_1', 'mission_complete'), 'local');
  await sleep(SPENDING_GAP_MS);
  wallet.add(7500);
  await until(() => line(/Contract reward/));

  wallet.add(-300);
  await until(() => line(/Other money out/));

  await store.addEvent(row('sent_1', 'funds_transfer', { amount: 250 }), 'local');
  await until(() => line(/Sent to a player/));

  // A burst is told at most twice a second.
  await sleep(SPENDING_GAP_MS);
  told = 0;
  for (let i = 0; i < 40; i++) wallet.add(1);
  await sleep(SPENDING_GAP_MS + 100);
  assert.equal(told, 2);

  // After a slow load: at most once in 2 s.
  noteSpendingLoad(120);
  await sleep(SPENDING_SLOW_GAP_MS);
  told = 0;
  wallet.add(1);
  await sleep(20);
  wallet.add(1);
  await sleep(SPENDING_GAP_MS * 2);
  assert.equal(told, 1);
  await sleep(SPENDING_SLOW_GAP_MS);
  assert.equal(told, 2);
  noteSpendingLoad(10);

  // Other rows say nothing, and nobody is told once the page is gone.
  told = 0;
  await store.addEvent(row('obj_1', 'mission_objective'), 'local');
  await sleep(SPENDING_GAP_MS + 100);
  assert.equal(told, 0);
  watchSpending({ id: 1, isDestroyed: () => false, send: () => {} }, false);
  wallet.add(2);
  await sleep(SPENDING_GAP_MS + 100);
  assert.equal(told, 0);
  open.stop();
  store.close();
});

test('the lists kept in memory stay equal to what the database holds', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-kept-'));
  process.env.FEED_TEST_DIR = dir;
  const { EventDatabase } = await import('../../electron/modules/event-database');
  const db = new EventDatabase();
  await db.initialize();
  const at = Date.parse('2026-12-01T12:00:00Z');
  const ids = () => db.getEventsOfType('shop_transaction').map((e) => `${e.id}:${(e.eventData as any).price}`);
  db.insertEvent(row('a', 'shop_transaction', { price: 1 }, at));
  assert.deepEqual(ids(), ['a:1']);
  db.insertEvent(row('c', 'shop_transaction', { price: 3 }, at + 2000));
  db.insertEvent(row('b', 'shop_transaction', { price: 2 }, at + 1000)); // late, goes between
  assert.deepEqual(ids(), ['c:3', 'b:2', 'a:1']);
  db.insertEvent(row('b', 'shop_transaction', { price: 20 }, at + 1000)); // saved again
  assert.deepEqual(ids(), ['c:3', 'b:20', 'a:1']);
  db.hideEvent('c');
  db.deleteEvent('a');
  assert.deepEqual(ids(), ['b:20']);
  db.insertEvent(row('c', 'shop_transaction', { price: 3 }, at + 2000)); // a hidden row stays out
  assert.deepEqual(ids(), ['b:20']);
  db.clearAllEvents();
  assert.deepEqual(ids(), []);
  db.close();
});

test('the page also loads when seen again, at midnight and on a slow poll, one load at a time', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: new Date(2026, 11, 1, 23, 59, 30).getTime() });
  let loads = 0;
  let release = () => {};
  const open = page(() => new Promise<void>((r) => { loads++; release = r; }));
  const next = async () => { release(); await new Promise((r) => setImmediate(r)); };
  assert.equal(loads, 1);
  open.change();
  open.change();
  assert.equal(loads, 1); // still loading
  await next();
  assert.equal(loads, 2); // once more for both changes
  await next();
  mock.timers.tick(msToMidnight(new Date()));
  assert.equal(loads, 3);
  await next();
  mock.timers.tick(SLOW_POLL_MS);
  assert.equal(loads, 4);
  await next();
  open.doc.hidden = true;
  open.see();
  mock.timers.tick(SLOW_POLL_MS * 3);
  assert.equal(loads, 4);
  open.doc.hidden = false;
  open.see();
  assert.equal(loads, 5);
  assert.deepEqual(open.watched, [true, false, true]);
  open.stop();
  mock.timers.reset();
});

test('new lines and grown per-day lines light up', () => {
  const e = (id: string, amount: number) => ({ id, amount, timestamp: '', label: '' });
  assert.deepEqual([...freshRows([e('a', 1), e('day', 5)], [e('b', 2), e('a', 1), e('day', 9)])], ['b', 'day']);
});
