<script setup lang="ts">
/** The last 15 minutes as sparklines, sampled once a second by the client even while this page is closed. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import { duration, fmt } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { trend } = useTelemetry();
const known = (i: number) => trend.value.map((t) => t[i]).filter((v): v is number => v !== null);
const rows = computed(() => {
  const top = (i: number) => (known(i).length ? Math.max(...known(i)) : null);
  const low = (i: number) => (known(i).length ? Math.min(...known(i)) : null);
  const pick = (i: number) => trend.value.map((t) => t[i]);
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`);
  const spd = top(1);
  const all = [
    { k: 'Speed', p: pick(1), v: spd === null ? '—' : spd >= 10_000 ? `${fmt(spd / 1000)} km/s` : `${fmt(spd)} m/s`, n: 'peak', tone: 'acc' as const, max: undefined, min: 0 },
    { k: 'Hull', p: pick(2), v: pct(low(2)), n: 'lowest', tone: (low(2) ?? 100) < 30 ? ('bad' as const) : ('acc' as const), max: 100, min: 0 },
    { k: 'Shields', p: pick(3), v: pct(low(3)), n: 'lowest', tone: 'shield' as const, max: 100, min: 0 },
    { k: 'Health', p: pick(4), v: pct(low(4)), n: 'lowest', tone: (low(4) ?? 100) < 25 ? ('bad' as const) : ('acc' as const), max: 100, min: 0 },
    { k: 'Heart rate', p: pick(5), v: top(5) === null ? '—' : `${fmt(top(5)!)} bpm`, n: 'peak', tone: 'heart' as const, max: 120, min: 40 },
  ];
  // On foot there is no ship to chart: give the room to what there is.
  const some = all.filter((r) => r.p.some((v) => v !== null));
  return some.length ? some : all;
});
const span = computed(() => {
  const t = trend.value;
  return t.length > 1 ? `Last ${duration((t[t.length - 1][0] - t[0][0]) * 1000 + 59_000)}` : '';
});
</script>

<template>
  <TlPanel title="Trends" :tag="span">
    <div class="tr">
      <div v-for="r in rows" :key="r.k" class="t">
        <div class="h"><span class="tl-k">{{ r.k }}</span><b class="tl-v" :class="r.tone">{{ r.v }}</b><em>{{ r.n }}</em></div>
        <TlSpark :points="r.p" :max="r.max" :min="r.min" :tone="r.tone" :keep="r.n === 'lowest' ? 'low' : 'high'" :at="trend[trend.length - 1]?.[0]" />
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.tr { height: 100%; display: grid; grid-auto-rows: minmax(0, 1fr); gap: 10px; }
.t { min-width: 0; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 2px; }
.h { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.h .tl-k { margin-right: auto; }
.h .tl-v { font-size: 14px; }
.h em { font-style: normal; font-size: 11px; color: var(--tl-faint); }
@container w (min-aspect-ratio: 5/2) { .tr { grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 18px; } }
/* five narrow columns: label above its number */
@container w (min-aspect-ratio: 5/2) and (max-width: 1150px) { .h { display: grid; grid-template-columns: auto 1fr; gap: 0 6px; } .h .tl-k { grid-column: 1 / -1; } }
@container w (min-aspect-ratio: 5/2) and (max-width: 560px) { .t:nth-child(n + 4), .h em { display: none; } }
@container w (max-height: 150px) and (max-aspect-ratio: 5/2) { .t:nth-child(n + 4) { display: none; } }
</style>
