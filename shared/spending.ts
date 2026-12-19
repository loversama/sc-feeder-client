/** Totals over purchases. Pure; the client feeds it its local history. */
import { shopLabel } from './place-label';

export type Purchase = { id: string; timestamp: string; item: string; itemName: string; quantity: number; price: number; currency: string; action: 'buy' | 'rent'; shopName?: string };
export type SpendGroup = { name: string; total: number; count: number };
export type SpendingSummary = {
  currency: string;
  today: number;
  week: number;
  month: number;
  all: number;
  count: number;
  /** The last 14 days, oldest first, with days without purchases. `date` is local YYYY-MM-DD. */
  days: Array<{ date: string; total: number; count: number }>;
  shops: SpendGroup[];
  items: SpendGroup[];
  /** Amounts in other currencies, never added to the totals above. */
  other: Array<{ currency: string; total: number }>;
  since?: string;
};

const DAY = 86_400_000;
export const CHART_DAYS = 14;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function summarizeSpending(purchases: Purchase[], now = new Date()): SpendingSummary {
  const currency = 'UEC';
  const isUec = (p: Purchase) => /^a?uec$/i.test(p.currency);
  const mine = purchases.filter(isUec);
  const t = now.getTime();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sum = (list: Purchase[]) => list.reduce((n, p) => n + p.price, 0);
  const since = (ms: number) => sum(mine.filter((p) => Date.parse(p.timestamp) >= ms));
  const groupBy = (key: (p: Purchase) => string): SpendGroup[] => {
    const m = new Map<string, SpendGroup>();
    for (const p of mine) {
      const g = m.get(key(p)) ?? { name: key(p), total: 0, count: 0 };
      g.total += p.price;
      g.count += 1;
      m.set(g.name, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const days = Array.from({ length: CHART_DAYS }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (CHART_DAYS - 1 - i));
    return { date: localDay(d), total: 0, count: 0 };
  });
  const byDay = new Map(days.map((d) => [d.date, d]));
  for (const p of mine) {
    const d = byDay.get(localDay(new Date(p.timestamp)));
    if (d) { d.total += p.price; d.count += 1; }
  }
  const others = new Map<string, number>();
  for (const p of purchases) if (!isUec(p)) others.set(p.currency, (others.get(p.currency) ?? 0) + p.price);
  return {
    currency, today: since(midnight), week: since(t - 7 * DAY), month: since(t - 30 * DAY), all: sum(mine), count: mine.length, days,
    shops: groupBy((p) => shopLabel(p.shopName).text).slice(0, 5), items: groupBy((p) => p.itemName).slice(0, 5),
    other: [...others].map(([c, total]) => ({ currency: c, total })),
    since: purchases.length ? purchases.reduce((a, p) => (p.timestamp < a ? p.timestamp : a), purchases[0].timestamp) : undefined,
  };
}
