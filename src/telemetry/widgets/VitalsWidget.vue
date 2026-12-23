<script setup lang="ts">
/**
 * Your body in a ship (DESIGN-0332 section 4): health, oxygen, water, food, heart rate with its beating heart and
 * history, and body temperature, all six at every size. Four rings over heart and temperature in a tall box; lower,
 * three columns of two (two of three under 400 px wide), and one strip from 1200 px wide.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import VitalMark from '../parts/VitalMark.vue';
import { IC, lvlTemp } from '../../../shared/telemetry/live-model';
import { heartState, vitalList } from '../../../shared/telemetry/vitals';
import { useTelemetry } from '../useTelemetry';

const { row, trend, own } = useTelemetry();
const gauges = computed(() => vitalList(row.value));
const heart = computed(() => heartState(row.value));
const beats = computed(() => trend.value.slice(-180).map((t) => t[5]));
</script>

<template>
  <TlPanel title="Vitals" :tag="own ? '' : row.name" :tone="row.condition !== 'ok' ? 'bad' : 'acc'">
    <div class="vw">
      <div v-for="g in gauges" :key="g.key" class="c" :class="g.key">
        <VitalMark class="line" shape="row" :kind="g.key" :value="g.pct" :level="g.level" />
        <VitalMark class="scope-box" shape="ring" :kind="g.key" :value="g.pct" :level="g.level" />
      </div>
      <div class="c heart">
        <VitalMark class="line" shape="row" kind="heart" :value="heart.bpm" :level="heart.level" />
        <span class="graph"><TlSpark :points="beats" :min="40" :max="120" /></span>
      </div>
      <div class="c temp" title="Body temperature">
        <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.thermo" /></svg>
        <span class="tl-k"><span class="long">Body </span>temp</span>
        <b class="tl-v v-row" :class="lvlTemp(row.bodyTemp)">{{ row.bodyTemp ? row.bodyTemp.toFixed(1) : '—' }}<small v-if="row.bodyTemp">°C</small></b>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
/* three columns of two: health, oxygen, heart / water, food, temperature */
.vw { height: 100%; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 6px 18px; }
.c { display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; gap: 4px; min-width: 0; min-height: 0; }
.c.health { order: 1; } .c.oxygen { order: 2; } .c.heart { order: 3; } .c.water { order: 4; } .c.food { order: 5; } .c.temp { order: 6; }
.line { --vm-size: 13px; --vm-font: 15px; column-gap: 6px; }
.scope-box { display: none; }
.graph { height: clamp(7px, 12cqh, 24px); min-width: 0; }
.c.temp { grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 6px; }
.temp .tl-ic { width: 13px; height: 13px; }
@container w (max-width: 399px) {
  .vw { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(3, minmax(0, 1fr)); gap: 4px 12px; }
  /* two columns: health, oxygen / water, food / heart, temperature */
  .c.water { order: 3; } .c.food { order: 4; } .c.heart { order: 5; }
  .c :deep(.w), .tl-k { letter-spacing: 0.04em; }
}
@container w (max-width: 639px) { .long { display: none; } .c :deep(.w), .tl-k { letter-spacing: 0.08em; } }
@container w (max-width: 419px) { .c :deep(.w), .tl-k { letter-spacing: 0.02em; } .vw { column-gap: 10px; } }
/* no room for the word: the icon alone */
@container w (max-width: 279px) { .line :deep(.w), .temp .tl-k { display: none; } .temp b { grid-column: 3; } }
/* low: tighter lines */
@container w (max-height: 99px) { .vw { row-gap: 2px; } .c { gap: 1px; } .line { row-gap: 1px; --vm-font: 14px; } .graph { height: 5px; } }
/* three rows in a low box: a little thinner, so that they fit */
@container w (max-width: 399px) and (max-height: 99px) { .line :deep(.bar) { height: 5px; } }
/* a tall box: four rings, heart rate with its line and body temperature under them */
@container w (min-height: 145px) {
  .vw { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr) auto; gap: 14px 12px; }
  .c.heart { order: 6; grid-column: 1 / span 3; grid-template-columns: 150px minmax(0, 1fr); align-items: center; column-gap: 12px; }
  .c.temp { order: 7; grid-column: 4; }
  .c.water { order: 3; } .c.food { order: 4; }
  .health .line, .oxygen .line, .water .line, .food .line { display: none; }
  .scope-box { display: flex; justify-self: center; width: 100%; --vm-size: clamp(52px, min(22cqw, calc(100cqh - 68px)), 132px); }
  .c.heart .line { grid-template-columns: auto auto auto; }
  .c.heart .line :deep(.n) { grid-column: 3; }
  .graph { height: 28px; }
}
/* narrow as well: temperature takes its own half */
@container w (min-height: 145px) and (max-width: 399px) {
  .c.heart { grid-column: 1 / span 3; grid-template-columns: 130px minmax(0, 1fr); column-gap: 6px; }
  .c.temp { grid-column: 4; grid-template-columns: auto auto; justify-content: end; }
  .c.temp .tl-k { display: none; }
  .c.temp b { grid-column: 2; }
}
/* one strip */
@container w (min-width: 1200px) and (max-height: 144px) {
  .vw { display: flex; align-items: center; gap: 26px; }
  .c { flex: 1; }
  .line { grid-template-columns: auto auto minmax(0, 1fr) auto; column-gap: 10px; }
  .line :deep(.bar) { grid-column: 3; grid-row: 1; }
  .line :deep(.n) { grid-column: 4; grid-row: 1; }
  .c.heart { order: 5; flex: none; grid-template-columns: 132px 130px; align-items: center; column-gap: 10px; }
  .c.heart .line { grid-template-columns: auto auto auto; }
  .c.heart .line :deep(.n) { grid-column: 3; }
  .graph { height: 24px; }
  .c.temp { flex: none; grid-template-columns: auto auto auto; column-gap: 10px; }
}
/* the lowest box (the Pilot page's bottom line): all six in one line, each in two of its own: icon and word, then bar
   and number; the heart's history stands beside its number. It takes a little of the body's padding. */
@container w (max-height: 44px) {
  .vw { display: flex; align-items: center; gap: 14px; height: calc(100% + 8px); margin-block: -4px; }
  .c { flex: 1 1 0; }
  .c.water { order: 3; } .c.food { order: 4; }
  .c.heart { order: 5; flex: 1.5 1 0; grid-template-columns: 66px minmax(60px, 1fr); align-items: end; column-gap: 8px; }
  .c .line { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'ic w w' 'bar bar n'; gap: 2px 4px; --vm-size: 11px; --vm-font: 13px; }
  .c .line :deep(.ic) { grid-area: ic; }
  .c .line :deep(.w) { grid-area: w; visibility: visible; font-size: 10px; letter-spacing: 0.02em; line-height: 12px; }
  .c .line :deep(.bar) { grid-area: bar; height: 4px; align-self: center; }
  .c .line :deep(.n) { grid-area: n; line-height: 15px; }
  .c.heart .line { grid-template-columns: auto auto; grid-template-areas: 'ic w' 'n n'; justify-content: start; }
  .graph { height: 16px; }
  .c.temp { order: 6; flex: 0 0 auto; grid-template-columns: auto auto; align-items: center; justify-content: start; gap: 2px 4px; }
  .temp .tl-ic { width: 11px; height: 11px; }
  .temp .tl-k { display: block; font-size: 10px; letter-spacing: 0.02em; line-height: 12px; }
  .temp .long { display: none; }
  .temp b { grid-column: 1 / -1; font-size: 13px; line-height: 15px; }
}
@container w (max-width: 649px) and (max-height: 44px) { .vw { gap: 8px; } }
</style>
