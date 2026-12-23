/**
 * The player's own Game.log moments (contracts, objectives, quantum trips, hangar, rewards, purchases) for the
 * Telemetry page timeline, next to the telemetry events. Also names the cause of a balance change (money that
 * moves a second after a contract ended is that contract's payout).
 *
 * STAYS ON THIS PC: it only feeds the page's own windows (page-feed.ts). Nothing here is uploaded or recorded.
 * Pure (no Electron import): fed with KillEvent rows from the event store, so it is tested with plain Node.
 */
import type { KillEvent } from '../../../shared/types';
import type { PageEvent } from '../../../shared/telemetry/page-types';
import { feedRow, type FeedRow } from '../../../shared/feed-view';
import type { NameRef } from '../../../shared/wiki-names';

/** Kept for the page; older moments drop off (the telemetry side keeps about the same). */
export const LOG_MOMENTS_MAX = 100;
/** A balance change this close after a moment is that moment's money. The game writes both within ~1.5 s. */
export const CAUSE_WINDOW_MS = 4000;

const TAG: Record<string, string> = {
  mission_accepted: 'Contract', mission_complete: 'Contract', mission_failed: 'Contract', mission_shared: 'Contract',
  objective_update: 'Objective', quantum_travel: 'Quantum', hangar: 'Hangar', reward_earned: 'Reward', shop_transaction: 'Shop',
  party_join: 'Party', party_leave: 'Party', party_invite: 'Party', party_disband: 'Party', location_change: 'Place',
  medical: 'Medical', emergency_services: 'Rescue', incapacitated: 'Downed', status_effect: 'Status',
};

/** What a balance change was for. Only moments that move money. */
function moneyCause(e: PageEvent): string | undefined {
  const name = String(e.data?.title ?? '');
  switch (e.type) {
    case 'log_mission_complete': return name ? `contract reward: ${name}` : 'contract reward';
    case 'log_shop_transaction': return name ? `purchase: ${name.replace(/^(Bought|Rented) /, '')}` : 'purchase';
    case 'log_hangar': return e.data?.action === 'insurance_claim' ? 'insurance claim' : e.data?.action === 'refuel_accepted' ? 'refuel' : undefined;
    default: return undefined;
  }
}

function names(row: FeedRow): { names?: NameRef[] } {
  const all: NameRef[] = [...(row.names ?? []), ...(row.places ?? []).map((p) => ({ text: p.text, kind: 'place' as const, id: p.id }))];
  return all.length ? { names: all } : {};
}

/** The page's line for a Game.log row, or null for rows the telemetry already tells better (or that are noise). */
export function logMoment(e: KillEvent): PageEvent | null {
  const type = e.eventType;
  if (!type || !TAG[type]) return null; // deaths, kills, VOIP, loadout: telemetry and the feed have them
  if (!e.metadata?.source?.local) return null; // only what this PC's own Game.log said
  const x = (e.eventData ?? {}) as Record<string, any>;
  if (type === 'location_change' && x.zoneType !== 'inventory_location') return null; // zone flapping is noise here
  if (type === 'objective_update' && x.progress) return null;
  if (type === 'quantum_travel' && !['arrived', 'obstructed', 'calibration', 'cancelled'].includes(x.phase) && !(x.to ?? e.destination)) return null; // an unnamed plan says nothing
  const row = feedRow(e);
  if (!row) return null;
  const summary = [row.title, row.detail].filter(Boolean).join(': ') + (row.amount ? ` (${row.amount})` : '');
  const severity = row.tone === 'bad' ? 'warn' : 'info';
  return {
    id: `log_${e.id}`,
    type: `log_${type}`,
    at: e.timestamp,
    severity,
    summary,
    // what in the line may have a page: its names, and its places (the page's own windows link them)
    data: { tag: TAG[type], title: row.title, ...(x.action ? { action: String(x.action) } : {}), ...names(row) },
    category: 'log',
  };
}

/** Moments older than this belong to another session (a backup scan or a restart re-reads old logs). */
export const LOG_MAX_AGE_MS = 6 * 60 * 60_000;

export class LogMoments {
  #now: () => number;
  constructor(o: { now?: () => number } = {}) {
    this.#now = o.now ?? Date.now;
  }
  #byId = new Map<string, PageEvent>();
  #list: PageEvent[] = [];
  /** Bumps on every change, so the page feed re-sends events only then. */
  eventsRev = 0;

  /** Newest first. */
  get events(): PageEvent[] {
    return this.#list;
  }

  /** A row was added or updated in the event store. Returns true when the page needs to hear about it. */
  add(e: KillEvent): boolean {
    const m = logMoment(e);
    if (!m) return false;
    if (!(this.#now() - Date.parse(m.at) < LOG_MAX_AGE_MS)) return false;
    const prev = this.#byId.get(m.id);
    if (prev && prev.summary === m.summary && prev.at === m.at) return false;
    this.#byId.set(m.id, m);
    this.#list = [...this.#byId.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, LOG_MOMENTS_MAX);
    if (this.#byId.size > LOG_MOMENTS_MAX) this.#byId = new Map(this.#list.map((v) => [v.id, v]));
    this.eventsRev++;
    return true;
  }

  clear(): void {
    this.#byId.clear();
    this.#list = [];
    this.eventsRev++;
  }
}

/**
 * Copies of the balance changes with their cause in the line ("aUEC +1,000 · contract reward: <title>"). The originals are not touched (they are the telemetry service's own records).
 */
export function withBalanceCauses(events: PageEvent[], moments: PageEvent[]): PageEvent[] {
  if (!moments.length) return events;
  const money = moments.map((m) => ({ ms: Date.parse(m.at), cause: moneyCause(m) })).filter((m) => m.cause);
  if (!money.length) return events;
  return events.map((e) => {
    if (e.type !== 'balance_changed') return e;
    const at = Date.parse(e.at);
    let best: { d: number; cause: string } | null = null;
    for (const m of money) {
      const d = at - m.ms; // the balance moves after the log line, never long before it
      if (d < -1000 || d > CAUSE_WINDOW_MS) continue;
      if (!best || Math.abs(d) < best.d) best = { d: Math.abs(d), cause: m.cause! };
    }
    return best ? { ...e, summary: `${e.summary} · ${best.cause}`, context: { ...(e.context ?? {}), cause: best.cause } } : e;
  });
}
