import { getEventDatabase } from './event-database';
import { nameOfItem } from './item-names';
import * as fs from 'fs';
import { dialog, type BrowserWindow } from 'electron';
import { ledgerCsv, paymentInLog, periodStart, PERIOD_LABEL, summarizeSpending, type ContractDone, type Period, type Purchase, type Sale, type SpendingSummary, type Transfer } from '../../shared/spending';
import { getCurrentUsername } from './log-parser';
import { getWalletHistory } from './wallet-history';
import type { KillEvent } from '../../shared/types';

const RECENT = 200;

/** Is this payment already a purchase, transfer, claim or trade in the local history? (telemetry asks before calling it a ship service) */
export function isPaymentInLog(amount: number, at: string): boolean {
  const { purchases, transfers, claims } = loggedMoney();
  return paymentInLog(amount, at, { purchases, transfers, claims });
}

/** What Game.log says about the player's money (an event an org mate shared is not theirs). */
function loggedMoney() {
  const me = getCurrentUsername()?.toLowerCase();
  const db = getEventDatabase();
  const mine = (e: KillEvent) => e.metadata?.source?.local !== false || (!!me && e.playerHandle?.toLowerCase() === me);
  const shop = db.getEventsOfType('shop_transaction').filter(mine);
  const purchases: Purchase[] = [];
  const sales: Sale[] = [];
  for (const e of shop) {
    const d = (e.eventData ?? {}) as Record<string, any>;
    const price = Number(d.price) || 0;
    if (d.action === 'sell') {
      if (d.commodity) sales.push({ id: e.id, timestamp: e.timestamp, amount: price, quantity: Number(d.quantity) || undefined, shopName: d.shopName });
      continue;
    }
    purchases.push({
      id: e.id, timestamp: e.timestamp, item: String(d.item ?? ''), itemName: d.commodity ? 'Cargo' : String(d.itemName ?? nameOfItem(d.item)),
      quantity: Number(d.quantity ?? 1) || 1, price, currency: String(d.currency || 'UEC'), action: d.action === 'rent' ? 'rent' : 'buy',
      shopName: d.shopName ?? d.shopDisplayName, ...(d.commodity ? { commodity: true } : {}),
    });
  }
  const transfers: Transfer[] = db.getEventsOfType('funds_transfer').filter(mine)
    .map((e) => ({ id: e.id, timestamp: e.timestamp, amount: Number((e.eventData as any)?.amount) || 0 }));
  const contracts: ContractDone[] = db.getEventsOfType('mission_complete').filter(mine)
    .map((e) => ({ timestamp: e.timestamp, name: e.missionName || undefined }));
  // Insurance claims (vl-tele2's hangar rows): money only when the wallet dropped right after one.
  const claims = db.getEventsOfType('hangar').filter(mine).filter((e) => (e.eventData as any)?.action === 'insurance_claim').map((e) => ({ timestamp: e.timestamp }));
  return { db, mine, shop, purchases, sales, transfers, contracts, claims };
}

/**
 * The player's own money in and out from the local history (an event an org mate shared is not theirs),
 * plus the wallet changes this PC read from the game's telemetry. Everything stays on this PC.
 */
export function getSpending(now = new Date()): { summary: SpendingSummary; recent: KillEvent[] } {
  const { db, mine, shop, purchases, sales, transfers, contracts, claims } = loggedMoney();
  const wallet = getWalletHistory()?.get() ?? null;
  const summary = summarizeSpending(purchases, now, { sales, transfers, contracts, claims, wallet });
  // Cargo trades the wallet confirmed lose their "not confirmed" on the row.
  const ok = new Set(summary.confirmedIds);
  const recent = [...shop, ...db.getEventsOfType('funds_transfer').filter(mine)]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, RECENT)
    .map((e) => (ok.has(e.id) ? { ...e, eventData: { ...e.eventData, confirmed: true } } : e));
  return { summary, recent };
}

/**
 * Save the money ledger of a period as CSV, to a file the player picks (save dialog). Nothing is uploaded.
 * Resolves with the path written, or null when the player cancelled.
 */
export async function exportSpendingCsv(win: BrowserWindow | null, period: Period, now = new Date()): Promise<string | null> {
  const p: Period = (['today', 'week', 'month', 'all'] as const).includes(period) ? period : 'all';
  const from = periodStart(p, now);
  const entries = getSpending(now).summary.ledger.filter((e) => Date.parse(e.timestamp) >= from);
  const day = now.toISOString().slice(0, 10);
  const opts = {
    title: `Save money in and out (${PERIOD_LABEL[p]})`,
    defaultPath: `voidlog-money-${p}-${day}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  };
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (r.canceled || !r.filePath) return null;
  // A BOM so spreadsheet apps read the × and accents right.
  await fs.promises.writeFile(r.filePath, '\uFEFF' + ledgerCsv(entries), 'utf8');
  return r.filePath;
}
