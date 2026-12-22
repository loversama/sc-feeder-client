<script setup lang="ts">
/**
 * Hydrogen, quantum fuel and boost: icon, bar and value. A tank the game does not report reads "—", never 0%.
 * Readable from 160 x 100; with names from 240 px wide.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import { tankRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const tanks = computed(() => tankRows(ship.value));
</script>

<template>
  <TlPanel title="Fuel &amp; boost" :tag="ship?.boosting ? 'Boosting' : ''">
    <ul class="rows">
      <li v-for="t in tanks" :key="t.key" :class="[t.level, { unknown: t.pct === null }]" :data-tank="t.key" :title="t.name">
        <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="t.icon" /></svg>
        <span class="name">{{ t.name }}</span>
        <TlBar v-if="t.pct !== null" :pct="t.pct" :tone="t.level" />
        <i v-else class="nobar" aria-hidden="true" />
        <b class="tl-v" :class="t.level">{{ t.pct === null ? '—' : `${t.pct}%` }}</b>
      </li>
    </ul>
  </TlPanel>
</template>

<style scoped>
.rows { height: 100%; margin: 0; padding: 0; list-style: none; display: grid; align-content: space-evenly; gap: 4px; }
/* the value's column follows the value's own size, so "100%" never reaches the edge */
li { --v: clamp(13px, 14cqh, 22px); display: grid; grid-template-columns: 16px 66px minmax(0, 1fr) calc(var(--v) * 3); align-items: center; gap: 8px; min-width: 0; font-size: 12px; }
li .tl-ic { width: 15px; height: 15px; color: var(--tl-faint); }
li.warn .tl-ic { color: var(--tl-warn); }
li.bad .tl-ic { color: var(--tl-bad); }
.name { color: var(--tl-dim); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-v { text-align: right; font-size: var(--v); line-height: 1.15; }
li :deep(.tl-bar) { height: clamp(6px, 10cqh, 16px); }
/* not reported: a dashed line, not an empty bar */
.nobar { border-top: 1px dashed var(--tl-line); }
.unknown .tl-v { color: var(--tl-faint); }

@container w (max-width: 239px) {
  li { grid-template-columns: 16px minmax(0, 1fr) calc(var(--v) * 3); gap: 6px; }
  .name { display: none; }
}
/* too low for three rows: three columns */
@container w (max-height: 66px) and (min-width: 300px) {
  .rows { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
  li { grid-template-columns: 16px minmax(0, 1fr); gap: 2px 6px; }
  .name { display: none; }
  .tl-v { font-size: clamp(14px, 36cqh, 22px); }
  li :deep(.tl-bar), .nobar { grid-column: 1 / -1; grid-row: 2; height: 7px; }
}
</style>
