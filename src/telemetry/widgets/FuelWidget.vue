<script setup lang="ts">
/**
 * Hydrogen and quantum fuel: label, percent, bar. Side by side in a low box, two blocks from 120 px of height.
 * A tank the game does not report reads "—", never 0%. Boost is in the Flight panel.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import ReadingIcon from '../parts/ReadingIcon.vue';
import { tankRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship, local } = useTelemetry();
/** A ship with no quantum drive has no quantum tank; otherwise a missing reading stays as "—". */
const noQuantum = computed(() => !!ship.value && ship.value.qt === null && ship.value.h2 !== null && !local.value?.quantum);
const tanks = computed(() => tankRows(ship.value).filter((t) => t.key !== 'boost' && !(t.key === 'qt' && noQuantum.value)));
</script>

<template>
  <TlPanel title="Fuel">
    <ul class="rows" :class="{ one: tanks.length === 1 }">
      <li v-for="t in tanks" :key="t.key" :class="[t.level, { unknown: t.pct === null }]" :data-tank="t.key">
        <span class="tl-k"><ReadingIcon :kind="t.key" />{{ t.name }}<span class="long"> fuel</span></span>
        <b class="tl-v v-cell" :class="t.level">{{ t.pct === null ? '—' : t.pct }}<small v-if="t.pct !== null">%</small></b>
        <TlBar v-if="t.pct !== null" :pct="t.pct" :tone="t.level" />
        <i v-else class="nobar" aria-hidden="true" />
      </li>
    </ul>
  </TlPanel>
</template>

<style scoped>
.rows { height: 100%; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 0 18px; }
li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; align-content: start; min-width: 0; }
li.warn .tl-k { color: var(--tl-warn); }
li.bad .tl-k { color: var(--tl-bad); }
/* not reported: a dashed line, not an empty bar */
.nobar { height: 7px; border-top: 1px dashed var(--tl-line); }
.unknown .tl-v { color: var(--tl-faint); }
@container w (max-width: 299px) { .long { display: none; } }
.rows.one { grid-template-columns: minmax(0, 1fr); }
/* two blocks */
@container w (min-height: 120px) { .rows { grid-template-columns: minmax(0, 1fr); align-content: space-evenly; gap: var(--tl-block); } }
@container w (max-width: 199px) { .rows { gap: 0 10px; } .rows .tl-k { font-size: 9px; letter-spacing: 0; } .rows .ri { display: none; } }
@container w (max-height: 54px) and (min-width: 260px) { li { grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 4px 6px; } li .tl-bar, .nobar { grid-column: 1 / -1; } .long { display: none; } }
@container w (max-height: 54px) and (max-width: 339px) { .rows .ri { display: none; } .rows .tl-k { letter-spacing: 0.02em; } }
/* wide and low: label, bar and percent on one line, twice */
@container w (min-width: 520px) and (max-height: 119px) {
  .rows { height: 100%; align-content: center; gap: 0 22px; }
  li { grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; }
  li .tl-bar, .nobar { grid-column: 2; grid-row: 1; }
  li .tl-k { grid-column: 1; grid-row: 1; }
  li .long { display: inline; }
  li b { grid-column: 3; grid-row: 1; font-size: 12.5px; }
  li .tl-k { font-size: 12.5px; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--tl-dim); }
}
</style>
