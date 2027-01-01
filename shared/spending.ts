/**
 * Money in and out, from this PC's own history. Pure; the client feeds it its local data.
 *
 * What is known, and how:
 * - Purchases and rentals at shops: the game confirms them (RmShopFlowResponse Success) and logs the price.
 * - aUEC sent to other players: the game's "You sent <player>: <n> aUEC" notification.
 * - Money in, and money out the log does not explain: the wallet balance in the game's telemetry. Every increase is exact; WHY it went up is not in
 *   the data, so the reason is a guess (a sale or a contract finished just before) and labelled as one.
 *   Before `wallet.since` (or with telemetry off) income is unknown, so there is no net for that time.
 * - Cargo (commodity) trades: the game logs the request, and only failures. A trade is counted once the
 *   wallet confirms the same amount; otherwise it is an estimate, shown apart and never in the totals.
 */
import { shopLabel } from './place-label';
import { armourWeight } from './telemetry/armour-weight';
import { serviceChanges, serviceTitle, type ServiceRose } from './ship-service-text';

export type Purchase = {
  id: string;
  timestamp: string;
  item: string;
  itemName: string;
  quantity: number;
  price: number;
  currency: string;
  action: 'buy' | 'rent';
  shopName?: string;
  /** A cargo (commodity) purchase: the game logs no success line, see `confirmed`. */
  commodity?: boolean;
};
/** Cargo sold at a commodity kiosk (request logged, no error came back). `amount` is the request's total. */
export type Sale = { id: string; timestamp: string; amount: number; quantity?: number; shopName?: string };
/** aUEC sent to another player. */
export type Transfer = { id: string; timestamp: string; amount: number };
/** One wallet balance change from the game's telemetry (+ = money in). */
export type WalletChange = { t: string; delta: number; service?: WalletService };
/** A visit to ship services this change paid for (`id` joins its payments). `rose` empty: only possible. */
export type WalletService = { id: string; ship: string; rose: ServiceRose; answer?: ServiceAnswer };
/** The player's own word on it: 'yes' counts a possible one as ship services, 'no' takes a payment out of them. */
export type ServiceAnswer = 'yes' | 'no';
export type ContractDone = { timestamp: string; name?: string };
export type ClaimFiled = { timestamp: string };

/** Only armour pieces carry their class along. */
const armourCls = (p: Purchase): { cls?: string } => (armourWeight(p.item) ? { cls: p.item } : {});
export type SpendGroup = { name: string; total: number; count: number; /** a bought armour piece: for its weight tag */ cls?: string };
export type PeriodTotals = { today: number; week: number; month: number; all: number; count: number };
/** Where a ledger line comes from: what the "Where it came from" / "Where it went" panels group by. */
export type MoneyKind = 'shop' | 'cargo-buy' | 'transfer' | 'claim' | 'service' | 'other-out' | 'contract' | 'cargo-sale' | 'other-in';
export const KIND_LABEL: Record<MoneyKind, string> = {
  shop: 'Shops',
  'cargo-buy': 'Cargo bought',
  transfer: 'Sent to players',
  claim: 'Insurance claims',
  service: 'Ship services',
  'other-out': 'Not in the game data',
  contract: 'Contract rewards',
  'cargo-sale': 'Cargo sold',
  'other-in': 'Not in the game data',
};
export type MoneyEntry = {
  id: string;
  timestamp: string;
  label: string;
  /** Always positive; `dir` says which way. */
  amount: number;
  dir?: 'in' | 'out';
  kind?: MoneyKind;
  /** Shop purchases: for "Where it went" / "What cost the most" in a period. */
  shop?: string;
  item?: string;
  /** The class of a bought armour piece: for its weight tag. */
  cls?: string;
  /** Ship services: the visit (to answer for it) and how it was decided. */
  serviceId?: string;
  service?: 'detected' | 'possible' | 'confirmed';
  /** A second line: what changed at ship services. */
  detail?: string;
  /** Unexplained wallet changes grouped per day: how many changes this line stands for. */
  changes?: number;
  /** Exact amount from the wallet; the reason matched from a log row a few seconds before ("matched from balance"). */
  likely?: boolean;
  /** Not confirmed by the wallet: an estimate, never in the totals. */
  estimate?: boolean;
};

export type SpendingSummary = {
  currency: string;
  /** Known spending (shop purchases, confirmed cargo buys, aUEC sent), per period. */
  today: number;
  week: number;
  month: number;
  all: number;
  count: number;
  /** The last 14 days, oldest first, with days without any. `date` is local YYYY-MM-DD. */
  days: Array<{ date: string; total: number; count: number; income: number; incomeCount: number }>;
  shops: SpendGroup[];
  items: SpendGroup[];
  /** Amounts in other currencies, never added to the totals above. */
  other: Array<{ currency: string; total: number }>;
  since?: string;
  /** Known income (wallet increases) per period. */
  income: PeriodTotals;
  /** Income minus spending per period, counted from `incomeSince` only. Null: no income data at all. */
  net: Omit<PeriodTotals, 'count'> | null;
  /** When this PC started reading the wallet (null: never). Income before it is unknown. */
  incomeSince: string | null;
  /** Cargo sales / buys the wallet did not confirm (telemetry off, or no matching change): estimates. */
  incomeEstimate: PeriodTotals;
  spendEstimate: PeriodTotals;
  topEarnings: MoneyEntry[];
  topPurchases: MoneyEntry[];
  /** Ids of cargo trades the wallet confirmed (the feed row can drop its "not confirmed"). */
  confirmedIds: string[];
  /** Every line in and out (estimates included, flagged), newest first: what the totals are made of. */
  ledger: MoneyEntry[];
};

export type MoneyData = {
  sales?: Sale[];
  transfers?: Transfer[];
  wallet?: { since: string | null; changes: WalletChange[] } | null;
  contracts?: ContractDone[];
  claims?: ClaimFiled[];
};

const DAY = 86_400_000;
export const CHART_DAYS = 14;
/** A wallet change confirms a trade made at most this long before it (kiosk round trip). */
export const TRADE_MATCH_MS = 3 * 60_000;
/**
 * A wallet change this soon after a contract completion (mission_complete) or an insurance claim (hangar,
 * action insurance_claim) is matched to it. On 5.0.205 the reward lands about 1.5 s after <EndMission>.
 * A claim without a change next to it moved no money (most claims cost nothing) and is not counted.
 */
export const REWARD_MATCH_MS = 10_000;
const TOP = 5;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Date.parse, kept: the same stamps are compared and summed over and over (long histories). */
const parsed = new Map<string, number>();
const ms = (iso: string) => {
  let t = parsed.get(iso);
  if (t === undefined) {
    if (parsed.size >= 100_000) parsed.clear();
    parsed.set(iso, (t = Date.parse(iso)));
  }
  return t;
};
/** A payment this close to a logged purchase or transfer of the same amount is that one. */
export const PAYMENT_MATCH_MS = 15_000;
const sameAmount = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);

type Dated = { timestamp: string; amount: number };

/** Does a line in Game.log explain this payment (same amount next to it, or a claim seconds before)? */
export function paymentInLog(amount: number, at: string, log: { purchases: Purchase[]; transfers?: Transfer[]; claims?: ClaimFiled[] }): boolean {
  const t = ms(at);
  const near = (iso: string, before: number, after: number) => t >= ms(iso) - before && t <= ms(iso) + after;
  return (
    log.purchases.some((p) => /^a?uec$/i.test(p.currency) && sameAmount(p.price, amount) && near(p.timestamp, PAYMENT_MATCH_MS, p.commodity ? TRADE_MATCH_MS : PAYMENT_MATCH_MS)) ||
    !!log.transfers?.some((x) => sameAmount(x.amount, amount) && near(x.timestamp, PAYMENT_MATCH_MS, PAYMENT_MATCH_MS)) ||
    !!log.claims?.some((c) => near(c.timestamp, 2000, REWARD_MATCH_MS))
  );
}

/**
 * Pair log trades with wallet changes of the same size made within TRADE_MATCH_MS after them (each change
 * used once). Returns the indexes of the trades confirmed and the wallet changes used.
 */
function pairWithWallet(trades: Dated[], changes: Array<WalletChange & { used?: boolean }>, sign: 1 | -1): Set<number> {
  const confirmed = new Set<number>();
  trades.forEach((tr, i) => {
    const t = ms(tr.timestamp);
    const hit = changes.find((c) => !c.used && Math.sign(c.delta) === sign && sameAmount(Math.abs(c.delta), tr.amount) && ms(c.t) >= t - 5000 && ms(c.t) - t <= TRADE_MATCH_MS);
    if (hit) {
      hit.used = true;
      confirmed.add(i);
    }
  });
  return confirmed;
}

export function summarizeSpending(purchases: Purchase[], now = new Date(), money: MoneyData = {}): SpendingSummary {
  // A long history has the same few shops thousands of times.
  const names = new Map<string | undefined, string>();
  const shopName = (raw: string | undefined) => names.get(raw) ?? (names.set(raw, shopLabel(raw).text), names.get(raw)!);
  const currency = 'UEC';
  const isUec = (p: Purchase) => /^a?uec$/i.test(p.currency);
  const t = now.getTime();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const wallet = money.wallet?.since ? money.wallet : null;
  const changes = (wallet?.changes ?? []).filter((c) => Number.isFinite(c.delta) && c.delta !== 0 && Number.isFinite(ms(c.t))).map((c) => ({ ...c })).sort((a, b) => ms(a.t) - ms(b.t));

  // Cargo trades: confirmed by a matching wallet change, else estimates.
  const uec = purchases.filter(isUec);
  const cargoBuys = uec.filter((p) => p.commodity);
  const buyOk = pairWithWallet(cargoBuys.map((p) => ({ timestamp: p.timestamp, amount: p.price })), changes, -1);
  const sales = (money.sales ?? []).filter((s) => s.amount > 0);
  const saleOk = pairWithWallet(sales, changes, 1);

  // Spending that is known.
  const spent: Array<MoneyEntry & { purchase?: Purchase }> = [
    ...uec.filter((p) => !p.commodity || buyOk.has(cargoBuys.indexOf(p))).map((p) => ({
      id: p.id, timestamp: p.timestamp, amount: p.price, purchase: p, kind: (p.commodity ? 'cargo-buy' : 'shop') as MoneyKind,
      shop: shopName(p.shopName), item: p.itemName, ...armourCls(p),
      label: `${p.action === 'rent' ? 'Rented' : 'Bought'} ${p.quantity > 1 && !p.commodity ? `${p.quantity} × ` : ''}${p.itemName}`,
    })),
    ...(money.transfers ?? []).filter((x) => x.amount > 0).map((x) => ({ id: x.id, timestamp: x.timestamp, amount: x.amount, label: 'Sent to a player', kind: 'transfer' as MoneyKind })),
  ];
  const spendEst: MoneyEntry[] = cargoBuys.filter((_, i) => !buyOk.has(i)).map((p) => ({ id: p.id, timestamp: p.timestamp, amount: p.price, label: `Bought ${p.itemName}`, estimate: true, kind: 'cargo-buy' as MoneyKind, ...armourCls(p) }));

  // Income: every wallet increase (exact), with the reason when it can be told.
  const contracts = (money.contracts ?? []).filter((c) => Number.isFinite(ms(c.timestamp))).sort((a, b) => ms(b.timestamp) - ms(a.timestamp));
  const earned: MoneyEntry[] = [];
  const usedContracts = new Set<ContractDone>();
  sales.forEach((s, i) => {
    if (!saleOk.has(i)) return;
    earned.push({ id: s.id, timestamp: s.timestamp, amount: s.amount, label: `Sold cargo${s.shopName ? ` at ${shopName(s.shopName)}` : ''}`, kind: 'cargo-sale' });
  });
  // Confirmed sales replaced their wallet change above; the rest of the increases are income of their own.
  // Increases without a reason are one line per day (like "Other money out"), not a wall of identical rows.
  const otherIn = new Map<string, { amount: number; changes: number; last: string }>();
  for (const c of changes) {
    if (c.delta <= 0 || (c as { used?: boolean }).used) continue;
    const at = ms(c.t);
    const contract = contracts.find((k) => !usedContracts.has(k) && at >= ms(k.timestamp) - 5000 && at - ms(k.timestamp) <= REWARD_MATCH_MS);
    if (contract) {
      usedContracts.add(contract);
      earned.push({ id: `w_${c.t}`, timestamp: c.t, amount: c.delta, label: `Contract reward${contract.name ? `: ${contract.name}` : ''}`, likely: true, kind: 'contract' });
      continue;
    }
    const k = localDay(new Date(c.t));
    const d = otherIn.get(k) ?? { amount: 0, changes: 0, last: c.t };
    d.amount += c.delta;
    d.changes += 1;
    if (c.t > d.last) d.last = c.t;
    otherIn.set(k, d);
  }
  for (const [day, d] of otherIn) {
    earned.push({ id: `win_${day}`, timestamp: d.last, amount: d.amount, changes: d.changes, kind: 'other-in', label: `Other money in${d.changes > 1 ? ` (${d.changes} changes)` : ''}, reason not in the game data` });
  }
  const incomeEst: MoneyEntry[] = sales.filter((_, i) => !saleOk.has(i)).map((s) => ({ id: s.id, timestamp: s.timestamp, amount: s.amount, label: `Sold cargo${s.shopName ? ` at ${shopName(s.shopName)}` : ''}`, estimate: true, kind: 'cargo-sale' as MoneyKind }));

  // Insurance claims: only the ones with a wallet decrease right after them cost money.
  const claims = (money.claims ?? []).filter((c) => Number.isFinite(ms(c.timestamp))).sort((a, b) => ms(a.timestamp) - ms(b.timestamp));
  for (const k of claims) {
    const t0 = ms(k.timestamp);
    const hit = changes.find((c) => !(c as { used?: boolean }).used && c.delta < 0 && ms(c.t) >= t0 - 2000 && ms(c.t) - t0 <= REWARD_MATCH_MS);
    if (!hit) continue;
    (hit as { used?: boolean }).used = true;
    spent.push({ id: `claim_${k.timestamp}`, timestamp: hit.t, amount: -hit.delta, label: 'Insurance claim', likely: true, kind: 'claim' });
  }

  // Ship services: telemetry noted on the wallet change what it paid for. One line per visit (and per day, so the
  // per-day sums below stay right). Only "possible" when nothing visible rose: it keeps the "not in the data" group.
  const visits = new Map<string, MoneyEntry>();
  for (const c of changes) {
    if (!c.service || c.service.answer === 'no' || c.delta >= 0 || (c as { used?: boolean }).used) continue;
    if (paymentInLog(-c.delta, c.t, { purchases, transfers: money.transfers, claims: money.claims })) continue;
    const id = `service_${c.service.id}_${localDay(new Date(c.t))}`;
    const had = visits.get(id);
    if (had) {
      had.amount -= c.delta;
      continue;
    }
    const sure = Object.keys(c.service.rose).length > 0;
    const base = { id, timestamp: c.t, amount: -c.delta, serviceId: c.service.id };
    visits.set(id, sure
      ? { ...base, kind: 'service', service: 'detected', shop: KIND_LABEL.service, likely: true, label: `${serviceTitle(c.service.rose)}, ${c.service.ship}`, detail: serviceChanges(c.service.rose) }
      : c.service.answer === 'yes'
        ? { ...base, kind: 'service', service: 'confirmed', shop: KIND_LABEL.service, label: `Ship services, ${c.service.ship}`, detail: 'You said it was' }
        : { ...base, kind: 'other-out', service: 'possible', label: `Possible ship service, ${c.service.ship}` });
  }
  spent.push(...visits.values());

  // Money that left the wallet without a line in Game.log (repairs, fines, claims, ...): per day, what the
  // wallet lost beyond the spending the log explains. Not paired one by one: two purchases between telemetry
  // frames arrive as one change. Only from `since`, and only days the wallet was read.
  if (wallet) {
    const from = ms(wallet.since!);
    const perDay = new Map<string, { down: number; logged: number; last: string }>();
    for (const c of changes) {
      if (c.delta >= 0 || ms(c.t) < from) continue;
      const k = localDay(new Date(c.t));
      const d = perDay.get(k) ?? { down: 0, logged: 0, last: c.t };
      d.down += -c.delta;
      if (c.t > d.last) d.last = c.t;
      perDay.set(k, d);
    }
    for (const e of spent) {
      const d = ms(e.timestamp) >= from ? perDay.get(localDay(new Date(e.timestamp))) : undefined;
      if (d) d.logged += e.amount;
    }
    for (const [day, d] of perDay) {
      const extra = d.down - d.logged;
      if (extra >= 1) spent.push({ id: `wout_${day}`, timestamp: d.last, amount: extra, label: 'Other money out, reason not in the game data', kind: 'other-out' });
    }
  }

  const totals = (list: Dated[], from = -Infinity): PeriodTotals => {
    const sum = (start: number) => list.filter((e) => ms(e.timestamp) >= Math.max(start, from)).reduce((n, e) => n + e.amount, 0);
    return { today: sum(midnight), week: sum(t - 7 * DAY), month: sum(t - 30 * DAY), all: sum(-Infinity), count: list.filter((e) => ms(e.timestamp) >= from).length };
  };
  const spend = totals(spent);
  const income = totals(earned);
  let net: SpendingSummary['net'] = null;
  if (wallet) {
    const from = ms(wallet.since!);
    const i = totals(earned, from);
    const s = totals(spent, from);
    net = { today: i.today - s.today, week: i.week - s.week, month: i.month - s.month, all: i.all - s.all };
  }

  const groupBy = (key: (p: Purchase) => string): SpendGroup[] => {
    const m = new Map<string, SpendGroup>();
    for (const e of spent) {
      if (!e.purchase) continue;
      const g = m.get(key(e.purchase)) ?? { name: key(e.purchase), total: 0, count: 0 };
      g.total += e.amount;
      g.count += 1;
      m.set(g.name, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const days = Array.from({ length: CHART_DAYS }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (CHART_DAYS - 1 - i));
    return { date: localDay(d), total: 0, count: 0, income: 0, incomeCount: 0 };
  });
  const byDay = new Map(days.map((d) => [d.date, d]));
  const chartFrom = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (CHART_DAYS - 1)).getTime();
  for (const e of spent) {
    if (ms(e.timestamp) < chartFrom) continue;
    const d = byDay.get(localDay(new Date(ms(e.timestamp))));
    if (d) { d.total += e.amount; d.count += 1; }
  }
  for (const e of earned) {
    if (ms(e.timestamp) < chartFrom) continue;
    const d = byDay.get(localDay(new Date(ms(e.timestamp))));
    if (d) { d.income += e.amount; d.incomeCount += 1; }
  }
  const others = new Map<string, number>();
  for (const p of purchases) if (!isUec(p)) others.set(p.currency, (others.get(p.currency) ?? 0) + p.price);
  const top = (list: MoneyEntry[]) => [...list].sort((a, b) => b.amount - a.amount).slice(0, TOP).map(({ id, timestamp, label, amount, likely, estimate }) => ({ id, timestamp, label, amount, ...(likely ? { likely } : {}), ...(estimate ? { estimate } : {}) }));
  const line = (e: MoneyEntry & { purchase?: Purchase }, dir: 'in' | 'out'): MoneyEntry => {
    const { purchase: _p, ...rest } = e;
    return { ...rest, dir };
  };
  const ledger = [
    ...earned.map((e) => line(e, 'in')), ...incomeEst.map((e) => line(e, 'in')),
    ...spent.map((e) => line(e, 'out')), ...spendEst.map((e) => line(e, 'out')),
  ].sort((a, b) => ms(b.timestamp) - ms(a.timestamp) || a.id.localeCompare(b.id));
  return {
    currency, today: spend.today, week: spend.week, month: spend.month, all: spend.all, count: spend.count, days,
    shops: groupBy((p) => shopName(p.shopName)).slice(0, 5), items: groupBy((p) => p.itemName).slice(0, 5),
    other: [...others].map(([c, total]) => ({ currency: c, total })),
    since: purchases.length ? purchases.reduce((a, p) => (p.timestamp < a ? p.timestamp : a), purchases[0].timestamp) : undefined,
    income, net, incomeSince: wallet?.since ?? null,
    incomeEstimate: totals(incomeEst), spendEstimate: totals(spendEst),
    topEarnings: top(earned), topPurchases: top(spent),
    confirmedIds: [...cargoBuys.filter((_, i) => buyOk.has(i)).map((p) => p.id), ...sales.filter((_, i) => saleOk.has(i)).map((x) => x.id)],
    ledger,
  };
}

export type Period = 'today' | 'week' | 'month' | 'all';
export const PERIOD_LABEL: Record<Period, string> = { today: 'Today', week: 'Last 7 days', month: 'Last 30 days', all: 'All time' };
/** Start of a period in ms (same rule as the tiles: today from local midnight, then 7 / 30 days back). */
export function periodStart(period: Period, now = new Date()): number {
  if (period === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'week') return now.getTime() - 7 * DAY;
  if (period === 'month') return now.getTime() - 30 * DAY;
  return -Infinity;
}

export type PeriodView = {
  /** The period's ledger lines, newest first (estimates included, flagged). */
  entries: MoneyEntry[];
  topEarnings: MoneyEntry[];
  topPurchases: MoneyEntry[];
  /** Income by kind (estimates left out): "Where it came from". */
  sources: SpendGroup[];
  /** Shop purchases by shop / by item in the period: "Where it went", "What cost the most". */
  shops: SpendGroup[];
  items: SpendGroup[];
};

/** The lists of the Spending page for one period, from the ledger. Estimates are listed, never counted. */
export function periodView(ledger: MoneyEntry[], period: Period, now = new Date()): PeriodView {
  const from = periodStart(period, now);
  const entries = ledger.filter((e) => ms(e.timestamp) >= from);
  const counted = entries.filter((e) => !e.estimate);
  const group = (list: MoneyEntry[], key: (e: MoneyEntry) => string | undefined): SpendGroup[] => {
    const m = new Map<string, SpendGroup>();
    for (const e of list) {
      const name = key(e);
      if (!name) continue;
      const g = m.get(name) ?? { name, total: 0, count: 0, ...(e.cls && name === e.item ? { cls: e.cls } : {}) };
      g.total += e.amount;
      g.count += e.changes ?? 1;
      m.set(name, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const byAmount = (list: MoneyEntry[]) => [...list].sort((a, b) => b.amount - a.amount).slice(0, TOP);
  const ins = counted.filter((e) => e.dir === 'in');
  const shopBuys = counted.filter((e) => e.dir === 'out' && (e.kind === 'shop' || e.kind === 'cargo-buy' || e.kind === 'service'));
  return {
    entries,
    topEarnings: byAmount(ins),
    topPurchases: byAmount(counted.filter((e) => e.dir === 'out')),
    sources: group(ins, (e) => (e.kind ? KIND_LABEL[e.kind] : undefined)),
    shops: group(shopBuys, (e) => e.shop).slice(0, TOP),
    items: group(shopBuys, (e) => e.item).slice(0, TOP),
  };
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/**
 * The ledger as CSV for the player's own records (saved to a file on this PC, never uploaded).
 * Columns: date (ISO, UTC), what, in, out, source (log / wallet / estimate).
 */
export function ledgerCsv(entries: MoneyEntry[]): string {
  const source = (e: MoneyEntry) => (e.estimate ? 'estimate' : e.kind === 'contract' || e.kind === 'other-in' || e.kind === 'other-out' || e.kind === 'claim' || e.kind === 'service' ? 'wallet' : 'log');
  const rows = [...entries]
    .sort((a, b) => ms(a.timestamp) - ms(b.timestamp))
    .map((e) => [new Date(e.timestamp).toISOString(), e.detail ? `${e.label}: ${e.detail}` : e.label, e.dir === 'in' ? String(Math.round(e.amount)) : '', e.dir === 'out' ? String(Math.round(e.amount)) : '', source(e)].map(csvCell).join(','));
  return ['date,what,in_uec,out_uec,source', ...rows].join('\r\n') + '\r\n';
}
