<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import FeedRow from '../components/feed/FeedRow.vue';
import { feedRow, formatMoney } from '../../shared/feed-view';
import type { SpendingSummary } from '../../shared/spending';
import type { KillEvent } from '../../shared/types';

const PAGE = 25;
const summary = ref<SpendingSummary | null>(null);
const recent = ref<KillEvent[]>([]);
const shown = ref(PAGE);
const failed = ref(false);
const hovered = ref<number | null>(null);

async function load() {
  try {
    const data = await window.logMonitorApi.getSpending();
    summary.value = data.summary;
    recent.value = data.recent;
    failed.value = false;
  } catch (e) {
    console.error('[Spending] Could not load purchases:', e);
    failed.value = true;
  }
}

let off: (() => void) | undefined;
onMounted(() => {
  load();
  off = window.logMonitorApi.onKillFeedEvent((_e, d) => {
    if (d === null || d.event?.eventType === 'shop_transaction') load();
  });
});
onUnmounted(() => off?.());

const uec = (n: number) => formatMoney(n, '').trim();
const tiles = computed(() => summary.value ? [
  { label: 'Today', value: summary.value.today },
  { label: 'Last 7 days', value: summary.value.week },
  { label: 'Last 30 days', value: summary.value.month },
  { label: 'All time', value: summary.value.all },
] : []);
const max = computed(() => Math.max(1, ...(summary.value?.days.map((d) => d.total) ?? [])));
const spentLately = computed(() => !!summary.value?.days.some((d) => d.total > 0));
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const when = (iso: string) => {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${t}`;
};
</script>

<template>
  <div class="spending">
    <p v-if="failed" class="empty">Your purchases could not be loaded. <button class="link" @click="load">Try again</button></p>
    <p v-else-if="summary && !summary.count && !recent.length" class="empty">No purchases yet. What you buy or rent in game shows up here.</p>
    <template v-else-if="summary">
      <div class="tiles">
        <div v-for="t in tiles" :key="t.label" class="tile">
          <span class="label">{{ t.label }}</span>
          <span class="value">{{ uec(t.value) }}</span>
          <span class="unit">UEC</span>
        </div>
      </div>

      <section v-if="spentLately" class="panel">
        <h3>Per day, last 14 days</h3>
        <div class="chart" role="img" :aria-label="`Spending per day. Highest day: ${uec(max)} UEC.`" @mouseleave="hovered = null">
          <div v-for="(d, i) in summary.days" :key="d.date" class="day" @mouseenter="hovered = i">
            <span v-if="hovered === i" class="tip" :class="{ left: i < 3, right: i > 10 }">
              <b>{{ uec(d.total) }} UEC</b>{{ dayName(d.date) }} · {{ d.count }} {{ d.count === 1 ? 'purchase' : 'purchases' }}
            </span>
            <span class="bar" :class="{ on: hovered === i }" :style="{ height: d.total ? `max(3px, ${(d.total / max) * 100}%)` : '0' }" />
          </div>
        </div>
        <div class="axis"><span>{{ dayName(summary.days[0].date) }}</span><span>Today</span></div>
      </section>

      <div class="lists">
        <section v-for="g in [{ title: 'Where it went', rows: summary.shops }, { title: 'What cost the most', rows: summary.items }]" :key="g.title" class="panel">
          <h3>{{ g.title }}</h3>
          <div v-for="r in g.rows" :key="r.name" class="line">
            <span class="name" :title="r.name">{{ r.name }}</span><span class="num">{{ uec(r.total) }}</span>
          </div>
        </section>
      </div>
      <p v-if="summary.other.length" class="note">Not included: {{ summary.other.map((o) => formatMoney(o.total, o.currency)).join(', ') }}</p>

      <section class="recent">
        <h3>Recent purchases</h3>
        <FeedRow v-for="e in recent.slice(0, shown)" :key="e.id" v-bind="feedRow(e)!" :time="when(e.timestamp)" />
        <button v-if="recent.length > shown" class="link more" @click="shown += PAGE">Show more</button>
      </section>
      <p class="note">Counted on this PC from your Game.log. Only you can see it, unless you share spending in Settings.</p>
    </template>
  </div>
</template>

<style scoped>
.spending { height: 100%; overflow-y: auto; padding: 14px 12px 40px; display: flex; flex-direction: column; gap: 12px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.tile, .panel { background: #222; border-radius: 4px; padding: 10px 12px; min-width: 0; }
.tile { display: flex; flex-direction: column; line-height: 1.3; }
.label, h3 { color: #9aa0a8; font-size: 11.5px; font-weight: 500; margin: 0; }
.value { color: #fff; font-size: 19px; font-weight: 600; margin-top: 2px; overflow-wrap: anywhere; }
.unit { color: #858b93; font-size: 11px; }
.chart { display: flex; align-items: stretch; height: 92px; margin-top: 12px; border-bottom: 1px solid #3a3a3a; }
.day { flex: 1; position: relative; display: flex; align-items: flex-end; justify-content: center; }
.bar { width: min(22px, calc(100% - 4px)); border-radius: 4px 4px 0 0; background: #b98d1f; }
.bar.on { background: #f0c75e; }
.tip { position: absolute; bottom: calc(100% - 6px); z-index: 2; white-space: nowrap; background: #111; border: 1px solid #3a3a3a; border-radius: 4px; padding: 5px 8px; font-size: 11px; color: #b8bdc4; pointer-events: none; }
.tip b { display: block; color: #fff; font-weight: 600; }
.tip.left { left: 0; } .tip.right { right: 0; }
.axis { display: flex; justify-content: space-between; color: #858b93; font-size: 11px; margin-top: 4px; }
.lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
.line { display: flex; gap: 12px; justify-content: space-between; font-size: 12.5px; padding-top: 6px; }
.name { color: #e5e7eb; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.num { color: #b8bdc4; font-variant-numeric: tabular-nums; flex: none; }
.recent { display: flex; flex-direction: column; gap: 4px; }
.recent h3 { margin: 4px 0 2px; }
.recent :deep(.row) { background: #222; border-radius: 3px; }
.empty { color: #9aa0a8; text-align: center; margin: 40px 20px; font-size: 13px; }
.note { color: #858b93; font-size: 11.5px; margin: 0; }
.link { background: none; border: 0; color: #a5a5ff; cursor: pointer; font-size: 12.5px; padding: 4px; }
.link:hover { text-decoration: underline; }
</style>
