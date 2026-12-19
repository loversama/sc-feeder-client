import { getEventDatabase } from './event-database';
import { nameOfItem } from './item-names';
import { summarizeSpending, type Purchase, type SpendingSummary } from '../../shared/spending';
import { getCurrentUsername } from './log-parser';
import type { KillEvent } from '../../shared/types';

const RECENT = 200;

/** The player's own purchases from the local history (a purchase an org mate shared is not theirs). */
export function getSpending(now = new Date()): { summary: SpendingSummary; recent: KillEvent[] } {
  const me = getCurrentUsername()?.toLowerCase();
  const events = getEventDatabase()
    .getEventsOfType('shop_transaction')
    .filter((e) => e.metadata?.source?.local !== false || (!!me && e.playerHandle?.toLowerCase() === me));
  const purchases = events.map((e): Purchase => {
    const d = (e.eventData ?? {}) as Record<string, any>;
    return {
      id: e.id, timestamp: e.timestamp, item: String(d.item ?? ''), itemName: String(d.itemName ?? nameOfItem(d.item)), quantity: Number(d.quantity ?? 1) || 1,
      price: Number(d.price) || 0, currency: String(d.currency || 'UEC'), action: d.action === 'rent' ? 'rent' : 'buy', shopName: d.shopName ?? d.shopDisplayName,
    };
  });
  return { summary: summarizeSpending(purchases, now), recent: events.slice(0, RECENT) };
}
