<script setup lang="ts">
/** Hydrogen, quantum fuel and boost. A tank the game does not report says so; it never reads 0%. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import { lvlTank } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const tanks = computed(() => {
  const s = ship.value;
  return [
    { k: 'Hydrogen', p: s?.h2 ?? null },
    { k: 'Quantum', p: s?.qt ?? null },
    { k: 'Boost', p: s?.boost ?? null },
  ].map((t) => ({ ...t, lvl: t.k === 'Boost' ? (t.p !== null && t.p < 10 ? 'warn' : '') : lvlTank(t.p) })); // boost refills by itself
});
</script>

<template>
  <TlPanel title="Fuel &amp; boost" :tag="ship?.boosting ? 'Boosting' : ''">
    <div class="rows">
      <div v-for="t in tanks" :key="t.k" class="r">
        <span class="tl-k">{{ t.k }}</span>
        <TlBar :pct="t.p" :tone="t.lvl" />
        <b class="tl-v" :class="t.lvl">{{ t.p === null ? '—' : `${t.p}%` }}</b>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.rows { height: 100%; display: grid; align-content: space-evenly; gap: 4px; }
.r { display: grid; grid-template-columns: 78px minmax(0, 1fr) auto; align-items: center; gap: 10px; }
.r .tl-v { text-align: right; min-width: 4.1ch; font-size: clamp(13px, 14cqh, 22px); line-height: 1.15; }
.r :deep(.tl-bar) { height: clamp(6px, 10cqh, 16px); }
/* too low for three rows: three columns */
@container w (max-height: 66px) and (min-width: 300px) {
  .rows { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
  .r { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; }
  .r :deep(.tl-bar) { grid-column: 1 / -1; grid-row: 2; height: 7px; }
  .r .tl-v { font-size: clamp(14px, 36cqh, 22px); }
}
@container w (max-width: 210px) {
  .r { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; }
  .r :deep(.tl-bar) { grid-column: 1 / -1; grid-row: 2; }
}
</style>
