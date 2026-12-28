/**
 * Wallet changes read from the game's own telemetry (the aUEC balance in the actor section), kept on this
 * PC only: `<userData>/wallet-history.json`. Never uploaded, never logged with amounts. The Spending tab uses
 * the increases as income (exact amounts) and the changes to confirm commodity trades.
 *
 * `since` is when the game's telemetry first streamed here: before it, income is unknown (not zero).
 * Electron-free (path and clock injected) so it is unit-tested in test/feed.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ServiceAnswer, WalletChange, WalletService } from '../../shared/spending';
import { spendingChanged } from './spending-live';

/** `since`: when the game's telemetry first streamed to this app (null: never, so income is unknown). */
export type WalletHistoryData = { since: string | null; changes: WalletChange[] };

const MAX_CHANGES = 5000;

export class WalletHistory {
  #data: WalletHistoryData | null = null;
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date(), private readonly max = MAX_CHANGES) {}

  /** The history (empty, not started, when there is no readable file yet). */
  get(): WalletHistoryData {
    if (this.#data) return this.#data;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if ((typeof raw?.since === 'string' || raw?.since === null) && Array.isArray(raw.changes)) {
        const changes = raw.changes.filter((c: any) => typeof c?.t === 'string' && Number.isFinite(c?.delta) && c.delta !== 0);
        return (this.#data = { since: raw.since, changes });
      }
    } catch {
      /* none yet, or unreadable: start a new one */
    }
    return (this.#data = { since: null, changes: [] });
  }

  /** Telemetry is streaming: the wallet is being read from now on (only the first call counts). */
  markReading(at: string = this.now().toISOString()): void {
    const d = this.get();
    if (d.since) return;
    d.since = at;
    this.#save();
  }

  /** One balance change (aUEC, + = money in) at `at` (ISO). */
  add(delta: number, at: string = this.now().toISOString()): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    const d = this.get();
    d.since ??= at;
    d.changes.push({ t: at, delta });
    if (d.changes.length > this.max) d.changes.splice(0, d.changes.length - this.max);
    this.#save();
  }

  /** Note on changes already kept that they paid for a ship service (amounts and times are not touched). */
  markService(times: string[], service: WalletService): void {
    const at = new Set(times);
    let hit = false;
    for (const c of this.get().changes) {
      if (c.delta >= 0 || !at.has(c.t)) continue;
      c.service = service;
      hit = true;
    }
    if (hit) this.#save();
  }

  /** The player's answer for one visit (null: no answer). Returns false when there is no such visit. */
  answerService(id: string, answer: ServiceAnswer | null): boolean {
    let hit = false;
    for (const c of this.get().changes) {
      if (c.service?.id !== id) continue;
      if (answer) c.service.answer = answer;
      else delete c.service.answer;
      hit = true;
    }
    if (hit) this.#save();
    return hit;
  }

  #save(): void {
    if (!this.#data) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.#data));
      fs.renameSync(tmp, this.file);
    } catch {
      /* best effort: the next change tries again */
    }
    spendingChanged(); // the change is in memory, which is what the page reads
  }
}

let shared: WalletHistory | null = null;

/** The app's wallet history (set up by the telemetry manager). Null in tests and before start-up. */
export function getWalletHistory(): WalletHistory | null {
  return shared;
}

export function initWalletHistory(userDataDir: string): WalletHistory {
  if (!shared) shared = new WalletHistory(path.join(userDataDir, 'wallet-history.json'));
  return shared;
}
