<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { formatMoney } from '../../shared/feed-view';
import WeightTag from '../components/WeightTag.vue';
import { periodView, PERIOD_LABEL, type MoneyEntry, type Period, type SpendingSummary } from '../../shared/spending';
import { followSpending, freshRows } from '../../shared/spending-live';

const PAGE = 25;
const summary = ref<SpendingSummary | null>(null);
const shown = ref(PAGE);
const failed = ref(false);
const hovered = ref<number | null>(null);
/** The lists and the ledger below the tiles show this period (the tiles always show all four). */
const period = ref<Period>('all');
const dir = ref<'all' | 'in' | 'out'>('all');
const saving = ref(false);
const saved = ref<string | null>(null);

/** Lines that just came in light up briefly. */
const fresh = ref(new Set<string>());
let dim: ReturnType<typeof setTimeout> | undefined;

/** Quiet: the period, filter, scroll position, "Show more" and an open hover stay as they are. */
async function load() {
  try {
    const data = await window.logMonitorApi.getSpending();
    const before = summary.value?.ledger;
    summary.value = data.summary;
    failed.value = false;
    const added = before ? freshRows(before, data.summary.ledger) : new Set<string>();
    if (!added.size) return;
    // Rows already opened with "Show more" are not pushed off the end by new ones.
    if (shown.value > PAGE) shown.value += added.size;
    fresh.value = added;
    clearTimeout(dim);
    dim = setTimeout(() => (fresh.value = new Set()), 2500);
  } catch (e) {
    console.error('[Spending] Could not load money in and out:', e);
    failed.value = !summary.value; // keep what is shown
  }
}

let stop: (() => void) | undefined;
onMounted(() => {
  stop = followSpending({
    load,
    watch: (on) => window.logMonitorApi.watchSpending(on),
    onChanged: (cb) => window.logMonitorApi.onSpendingChanged(cb),
    doc: document,
  });
});
onUnmounted(() => {
  stop?.();
  clearTimeout(dim);
});

const uec = (n: number) => formatMoney(Math.abs(n), '').trim();
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${uec(n)}`;
const DAY = 86_400_000;
const PERIODS = [
  { key: 'today', label: 'Today', start: () => new Date(new Date().toDateString()).getTime() },
  { key: 'week', label: 'Last 7 days', start: () => Date.now() - 7 * DAY },
  { key: 'month', label: 'Last 30 days', start: () => Date.now() - 30 * DAY },
  { key: 'all', label: 'All time', start: () => -Infinity },
] as const;
const tiles = computed(() => {
  const s = summary.value;
  if (!s) return [];
  const since = s.incomeSince ? Date.parse(s.incomeSince) : null;
  return PERIODS.map(({ key, label, start }) => ({
    label,
    /** Income was not known for the whole period: net covers only the part since then. */
    partial: since !== null && since > start(),
    income: s.income[key],
    spend: s[key],
    net: s.net ? s.net[key] : null,
    estIn: s.incomeEstimate[key],
    estOut: s.spendEstimate[key],
  }));
});
const tracking = computed(() => !!summary.value?.incomeSince);
const sinceText = computed(() => (summary.value?.incomeSince ? new Date(summary.value.incomeSince).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''));
const sinceShort = computed(() => (summary.value?.incomeSince ? new Date(summary.value.incomeSince).toLocaleDateString([], { day: 'numeric', month: 'short' }) : ''));
const hasEstimates = computed(() => !!summary.value && (summary.value.incomeEstimate.count > 0 || summary.value.spendEstimate.count > 0));
const max = computed(() => Math.max(1, ...(summary.value?.days.flatMap((d) => [d.total, d.income]) ?? [])));
const activeLately = computed(() => !!summary.value?.days.some((d) => d.total > 0 || d.income > 0));
const nothing = computed(() => !!summary.value && !summary.value.ledger.length);
const view = computed(() => (summary.value ? periodView(summary.value.ledger, period.value) : null));
const lines = computed(() => (view.value?.entries ?? []).filter((e) => dir.value === 'all' || e.dir === dir.value));
const periods = Object.entries(PERIOD_LABEL) as Array<[Period, string]>;
function pick(p: Period) {
  period.value = p;
  shown.value = PAGE;
}
function pickDir(d: 'all' | 'in' | 'out') {
  dir.value = d;
  shown.value = PAGE;
}
const tagOf = (e: MoneyEntry) => (e.estimate ? 'not confirmed' : e.likely ? 'from balance' : '');
const tagTitle = (e: MoneyEntry) =>
  e.estimate ? 'A cargo trade the game did not confirm: not in the totals'
    : e.likely ? 'Exact amount from your wallet, matched to what happened around it (contract, claim or ship services)'
      : e.changes ? 'Wallet changes the game data does not explain, added up for the day' : '';
/** His word on a ship service, with one Undo for the last answer. */
const undo = ref<{ id: string; text: string } | null>(null);
async function answer(e: MoneyEntry, a: 'yes' | 'no') {
  if (!e.serviceId) return;
  await window.logMonitorApi.answerShipService(e.serviceId, a);
  undo.value = { id: e.serviceId, text: a === 'yes' ? 'Counted as ship services.' : 'Moved to other money out.' };
  await load();
}
async function undoAnswer() {
  const u = undo.value;
  if (!u) return;
  undo.value = null;
  await window.logMonitorApi.answerShipService(u.id, null);
  await load();
}
async function saveCsv() {
  saving.value = true;
  saved.value = null;
  try {
    const r = await window.logMonitorApi.exportSpendingCsv(period.value);
    saved.value = r.error ? `Could not save: ${r.error}` : r.path ? `Saved to ${r.path}` : null;
  } catch (e) {
    saved.value = 'Could not save the file.';
    console.error('[Spending] CSV export failed:', e);
  } finally {
    saving.value = false;
  }
}
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const when = (iso: string) => {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${t}`;
};
</script>

<template>
  <div class="spending">
    <p v-if="failed" class="empty">Your money in and out could not be loaded. <button class="link" @click="load">Try again</button></p>
    <p v-else-if="nothing" class="empty">Nothing yet. What you buy, rent, sell or earn in game shows up here.</p>
    <template v-else-if="summary">
      <p v-if="!tracking" class="note banner" data-test="no-income">
        Income is read from your wallet in the game's telemetry, which this PC has not received yet. Until then only spending is shown.
        Switch on "Read game telemetry" in Settings, Telemetry &amp; Overlay.
      </p>
      <p class="note scope">Totals on this PC: what this app read from your Game.log and wallet here. They can differ from the spending shown on voidlog.gg or shared with your org, which counts shop purchases only.</p>
      <div class="tiles">
        <div v-for="t in tiles" :key="t.label" class="tile" data-test="tile">
          <span class="label">{{ t.label }}</span>
          <span class="value" :class="{ good: (t.net ?? 0) > 0, bad: (t.net ?? 0) < 0 }">{{ t.net === null ? '—' : signed(t.net) }}</span>
          <span class="unit">{{ t.net === null ? 'net unknown' : t.partial ? `UEC net since ${sinceShort}` : 'UEC net' }}</span>
          <div class="io">
            <span class="in">In {{ tracking ? uec(t.income) : '—' }}</span>
            <span class="out">Out {{ uec(t.spend) }}</span>
          </div>
          <span v-if="t.estIn || t.estOut" class="est" title="Cargo trades the game did not confirm: not in the totals">
            <template v-if="t.estIn">≈ +{{ uec(t.estIn) }}</template><template v-if="t.estIn && t.estOut"> / </template><template v-if="t.estOut">≈ −{{ uec(t.estOut) }}</template> not confirmed
          </span>
        </div>
      </div>
      <p v-if="tracking" class="note">Income is known from {{ sinceText }}, when this PC first read your wallet, and only while the game's telemetry was on; net counts from then. In and Out cover the whole period.</p>

      <section v-if="activeLately" class="panel">
        <div class="chart-head">
          <h3>Per day, last 14 days (this PC)</h3>
          <span class="legend"><i class="sw in" /> In <i class="sw out" /> Out</span>
        </div>
        <div class="chart" role="img" :aria-label="`Money in and out per day. Highest: ${uec(max)} UEC.`" @mouseleave="hovered = null">
          <div v-for="(d, i) in summary.days" :key="d.date" class="day" @mouseenter="hovered = i">
            <span v-if="hovered === i" class="tip" :class="{ left: i < 3, right: i > 10 }">
              <b>{{ dayName(d.date) }}</b>
              In {{ tracking ? `${uec(d.income)} UEC` : 'unknown' }} · Out {{ uec(d.total) }} UEC<br />
              {{ d.count }} {{ d.count === 1 ? 'payment' : 'payments' }}<template v-if="d.incomeCount">, {{ d.incomeCount }} in</template>
            </span>
            <span class="bar in" :class="{ on: hovered === i }" :style="{ height: d.income ? `max(3px, ${(d.income / max) * 100}%)` : '0' }" />
            <span class="bar out" :class="{ on: hovered === i }" :style="{ height: d.total ? `max(3px, ${(d.total / max) * 100}%)` : '0' }" />
          </div>
        </div>
        <div class="axis"><span>{{ dayName(summary.days[0].date) }}</span><span>Today</span></div>
      </section>

      <div class="chips" role="tablist" aria-label="Period for the lists below">
        <button v-for="[k, label] in periods" :key="k" class="chip" :class="{ on: period === k }" role="tab" :aria-selected="period === k" @click="pick(k)">{{ label }}</button>
      </div>
      <template v-if="view">
        <div class="lists">
          <section class="panel" data-test="top-earnings">
            <h3>Biggest earnings</h3>
            <div v-for="r in view.topEarnings" :key="r.id" class="line">
              <span class="named"><span class="name" :title="tagOf(r) ? `${r.label} (${tagOf(r)})` : r.label">{{ r.label }}</span><WeightTag :cls="'cls' in r ? r.cls : undefined" /></span><span class="num good">+{{ uec(r.amount) }}</span>
            </div>
            <p v-if="!view.topEarnings.length" class="none">{{ tracking ? 'No income in this period.' : 'Unknown until telemetry is on.' }}</p>
          </section>
          <section class="panel" data-test="sources">
            <h3>Where it came from</h3>
            <div v-for="g in view.sources" :key="g.name" class="line">
              <span class="name" :title="g.name">{{ g.name }}</span><span class="num good">+{{ uec(g.total) }}</span>
            </div>
            <p v-if="!view.sources.length" class="none">{{ tracking ? 'No income in this period.' : 'Unknown until telemetry is on.' }}</p>
          </section>
        </div>
        <div class="lists">
          <section class="panel" data-test="top-purchases">
            <h3>Biggest purchases</h3>
            <div v-for="r in view.topPurchases" :key="r.id" class="line">
              <span class="named"><span class="name" :title="tagOf(r) ? `${r.label} (${tagOf(r)})` : r.label">{{ r.label }}</span><WeightTag :cls="'cls' in r ? r.cls : undefined" /></span><span class="num">−{{ uec(r.amount) }}</span>
            </div>
            <p v-if="!view.topPurchases.length" class="none">No purchases in this period.</p>
          </section>
          <section v-for="g in [{ title: 'Where it went', rows: view.shops }, { title: 'What cost the most', rows: view.items }]" :key="g.title" class="panel">
            <h3>{{ g.title }}</h3>
            <div v-for="r in g.rows" :key="r.name" class="line">
              <span class="named"><span class="name" :title="r.name">{{ r.name }}</span><WeightTag :cls="r.cls" /></span><span class="num">{{ uec(r.total) }}</span>
            </div>
            <p v-if="!g.rows.length" class="none">No shop purchases in this period.</p>
          </section>
        </div>
      </template>
      <p v-if="summary.other.length" class="note">Not included: {{ summary.other.map((o) => formatMoney(o.total, o.currency)).join(', ') }}</p>

      <section class="ledger" data-test="ledger">
        <div class="ledger-head">
          <h3>Money in and out, {{ PERIOD_LABEL[period].toLowerCase() }}</h3>
          <div class="chips small">
            <button v-for="d in (['all', 'in', 'out'] as const)" :key="d" class="chip" :class="{ on: dir === d }" @click="pickDir(d)">{{ d === 'all' ? 'All' : d === 'in' ? 'In' : 'Out' }}</button>
          </div>
          <button class="link save" :disabled="saving || !view?.entries.length" title="Save this period as a CSV file on this PC" @click="saveCsv">{{ saving ? 'Saving…' : 'Save as CSV' }}</button>
        </div>
        <p v-if="saved" class="note">{{ saved }}</p>
        <p v-if="undo" class="note">{{ undo.text }} <button class="link" @click="undoAnswer">Undo</button></p>
        <div v-for="e in lines.slice(0, shown)" :key="e.id" class="row" :class="{ estimate: e.estimate, fresh: fresh.has(e.id) }">
          <span class="when">{{ when(e.timestamp) }}</span>
          <span class="what"><span class="named"><span class="label-text" :title="e.label">{{ e.label }}</span><WeightTag :cls="e.cls" /></span><span v-if="e.service === 'possible'" class="sub ask" title="The game does not say what this was for (missiles and ammo are never in its data)">Ship services? <button class="link" @click="answer(e, 'yes')">Yes, it was</button><button class="link" @click="answer(e, 'no')">No</button></span><span v-else-if="e.detail || (e.shop && e.kind === 'shop')" class="sub" :title="e.detail">{{ e.detail || e.shop }}</span></span>
          <em v-if="tagOf(e)" class="tag" :title="tagTitle(e)">{{ tagOf(e) }}</em>
          <button v-if="e.service && e.service !== 'possible'" class="link not" title="Take this payment out of ship services" @click="answer(e, 'no')">Not this</button>
          <span class="num" :class="{ good: e.dir === 'in' && !e.estimate }">{{ e.dir === 'in' ? '+' : '−' }}{{ uec(e.amount) }}</span>
        </div>
        <p v-if="!lines.length" class="none">Nothing in this period.</p>
        <button v-if="lines.length > shown" class="link more" @click="shown += PAGE">Show more</button>
      </section>
      <p class="note">
        Spending is counted from your Game.log, income from the wallet balance in the game's telemetry. Amounts marked "from balance" are exact wallet changes matched to the contract, claim or ship services around them; wallet changes the game data does not explain are added up per day. The CSV is saved on this PC only.
        <template v-if="hasEstimates">Cargo trades the game did not confirm are estimates and are not counted.</template>
        Income stays on this PC and is never uploaded. Only you can see your spending, unless you share it in Settings; what is shared is shop purchases only.
      </p>
    </template>
  </div>
</template>

<style scoped>
.spending { height: 100%; overflow-y: auto; padding: 14px 12px 40px; display: flex; flex-direction: column; gap: 12px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.tile, .panel { background: var(--th-raise, #222); border-radius: 4px; padding: 10px 12px; min-width: 0; }
.tile { display: flex; flex-direction: column; line-height: 1.3; }
.label, h3 { color: var(--th-dim, #9aa0a8); font-size: 11.5px; font-weight: 500; margin: 0; }
.value { color: var(--th-strong, #fff); font-size: 19px; font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
.unit { color: var(--th-faint, #858b93); font-size: 11px; }
.chart { display: flex; align-items: stretch; height: 92px; margin-top: 12px; border-bottom: 1px solid var(--th-line, #3a3a3a); }
.day { flex: 1; position: relative; display: flex; align-items: flex-end; justify-content: center; }
.day { gap: 2px; }
.bar { width: min(10px, calc(50% - 2px)); border-radius: 3px 3px 0 0; }
.bar.out { background: #b98d1f; }
.bar.out.on { background: #f0c75e; }
.bar.in { background: #3f9e6b; }
.bar.in.on { background: #6fd39a; }
.tip { position: absolute; bottom: calc(100% - 6px); z-index: 2; white-space: nowrap; background: var(--th-panel, #111); border: 1px solid var(--th-line, #3a3a3a); border-radius: 4px; padding: 5px 8px; font-size: 11px; color: var(--th-dim, #b8bdc4); pointer-events: none; }
.tip b { display: block; color: var(--th-strong, #fff); font-weight: 600; }
.tip.left { left: 0; } .tip.right { right: 0; }
.axis { display: flex; justify-content: space-between; color: var(--th-faint, #858b93); font-size: 11px; margin-top: 4px; }
.lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 8px; }
.line { display: flex; gap: 12px; justify-content: space-between; font-size: 12.5px; padding-top: 6px; }
.name { color: var(--th-text, #e5e7eb); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.named { display: flex; align-items: center; gap: 6px; min-width: 0; }
.num { color: var(--th-dim, #b8bdc4); font-variant-numeric: tabular-nums; flex: none; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { background: var(--th-raise, #222); border: 1px solid var(--th-line, #333); color: var(--th-dim, #b8bdc4); border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
.chip:hover { border-color: var(--th-line, #555); color: var(--th-text, #e5e7eb); }
.chip.on { background: #2e2e5a; border-color: var(--th-acc, #6366f1); color: var(--th-strong, #fff); }
.chips.small .chip { padding: 1px 8px; font-size: 11.5px; }
.ledger { display: flex; flex-direction: column; gap: 3px; }
.ledger-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 4px 0 2px; }
.ledger-head .save { margin-left: auto; }
.link:disabled { color: var(--th-faint, #666); cursor: default; text-decoration: none; }
.row { display: flex; align-items: center; gap: 10px; background: var(--th-raise, #222); border-radius: 3px; padding: 6px 10px; font-size: 12.5px; min-width: 0; }
.row.estimate { opacity: 0.7; }
.row.fresh { animation: lit 2.5s ease-out; }
@keyframes lit { from { box-shadow: inset 0 0 0 1px var(--th-acc, #6366f1); background: #2e2e5a; } }
@media (prefers-reduced-motion: reduce) { .row.fresh { animation: none; } }
.row .ask { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.row .ask .link, .row .not { font-size: 11.5px; padding: 2px 4px; }
.row .not { flex: none; color: var(--th-faint, #858b93); }
.row .when { color: var(--th-faint, #858b93); font-size: 11.5px; flex: none; min-width: 72px; font-variant-numeric: tabular-nums; }
.row .what { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.row .label-text { color: var(--th-text, #e5e7eb); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .sub { color: var(--th-faint, #858b93); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .tag { margin-left: 0; }
.empty { color: var(--th-dim, #9aa0a8); text-align: center; margin: 40px 20px; font-size: 13px; }
.note { color: var(--th-faint, #858b93); font-size: 11.5px; margin: 0; }
.link { background: none; border: 0; color: var(--th-acc-hi, #a5a5ff); cursor: pointer; font-size: 12.5px; padding: 4px; }
.link:hover { text-decoration: underline; }
.value.good, .num.good { color: #6fd39a; }
.value.bad { color: #f08a7e; }
.io { display: flex; gap: 10px; font-size: 11.5px; margin-top: 4px; font-variant-numeric: tabular-nums; }
.io .in { color: #6fd39a; } .io .out { color: #d9b04f; }
.est { color: var(--th-faint, #858b93); font-size: 11px; margin-top: 3px; font-style: italic; }
.banner { background: var(--th-raise, #2a2415); border: 1px solid #5a4a20; color: #d8c79a; border-radius: 4px; padding: 8px 10px; }
.chart-head { display: flex; justify-content: space-between; align-items: center; }
.legend { color: var(--th-faint, #858b93); font-size: 11px; display: flex; align-items: center; gap: 4px; }
.sw { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-left: 6px; }
.sw.in { background: #3f9e6b; } .sw.out { background: #b98d1f; }
.tag { font-style: normal; font-size: 10px; color: var(--th-dim, #9aa0a8); border: 1px solid var(--th-line, #444); border-radius: 3px; padding: 0 4px; flex: none; margin-left: -6px; align-self: center; }
.none { color: var(--th-faint, #858b93); font-size: 12px; margin: 6px 0 0; }
</style>
