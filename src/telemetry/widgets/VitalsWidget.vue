<script setup lang="ts">
/**
 * Your body in a ship (DESIGN-0332 section 4): health, oxygen, water, food, heart rate with its beating heart and
 * history, and body temperature, all six at every size. One strip from 900 px wide, three columns of two below that, two of three
 * under 360.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import TlSpark from '../parts/TlSpark.vue';
import { onBeatClock } from '../parts/beat-clock';
import { IC, lvlTemp } from '../../../shared/telemetry/live-model';
import { beatRate, pulseScale } from '../../../shared/telemetry/heart-trace';
import { heartState, vitalList } from '../../../shared/telemetry/vitals';
import { useTelemetry } from '../useTelemetry';

const { row, trend, own, looking } = useTelemetry();
const gauges = computed(() => vitalList(row.value));
const heart = computed(() => heartState(row.value));

/** The heart icon beats with the rate, stepped by the one clock of every heart on screen. */
const icon = ref<SVGElement | null>(null);
let beat = 0;
let shown = 1;
let stop: (() => void) | undefined;
const size = (scale: number) => {
  if (icon.value && scale !== shown) icon.value.style.transform = `scale(${(shown = scale)})`;
};
watch(() => looking.value && heart.value.mode === 'beating' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches, (go) => {
  stop?.();
  stop = go
    ? onBeatClock((seconds) => {
        const rate = beatRate(heart.value.bpm ?? 60);
        const passed = Math.min(0.25, seconds);
        beat = (beat + passed * rate) % 1;
        const since = beat / rate;
        size(since < passed ? pulseScale(0) : pulseScale(since));
      })
    : undefined;
  if (!go) size(1);
}, { immediate: true });
onBeforeUnmount(() => stop?.());
const beats = computed(() => trend.value.slice(-180).map((t) => t[5]));
</script>

<template>
  <TlPanel title="Vitals" :tag="own ? '' : row.name" :tone="row.condition !== 'ok' ? 'bad' : 'acc'">
    <div class="vw">
      <div v-for="g in gauges" :key="g.key" class="c" :class="g.key" :title="g.label">
        <span class="tl-k"><svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[g.icon]" /></svg><span class="word">{{ g.label }}</span></span>
        <b class="tl-v v-row" :class="g.level">{{ g.pct === null ? '—' : `${g.pct}%` }}</b><TlBar :pct="g.pct" :tone="g.level" />
      </div>
      <div class="c heart" title="Heart rate">
        <span class="tl-k"><svg ref="icon" class="tl-ic ht" :class="heart.level" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.heart" /></svg><span class="word">Heart<span class="long"> rate</span></span></span>
        <b class="tl-v v-row" :class="heart.level">{{ heart.bpm ?? '—' }}<small v-if="heart.bpm !== null">bpm</small></b>
        <span class="graph"><TlSpark :points="beats" :min="40" :max="120" /></span>
      </div>
      <div class="c temp" title="Body temperature">
        <span class="tl-k"><svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.thermo" /></svg><span class="word"><span class="long">Body </span>temp</span></span>
        <b class="tl-v v-row" :class="lvlTemp(row.bodyTemp)">{{ row.bodyTemp ? row.bodyTemp.toFixed(1) : '—' }}<small v-if="row.bodyTemp">°C</small></b>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
/* three columns of two: health, oxygen, heart / hunger, thirst, temperature */
.vw { height: 100%; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 6px 18px; }
.c { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto; align-content: center; align-items: baseline; gap: 4px 6px; min-width: 0; min-height: 0; }
.c .tl-bar, .graph { grid-column: 1 / -1; }
.health { order: 1; } .oxygen { order: 2; } .heart { order: 3; } .water { order: 4; } .food { order: 5; } .temp { order: 6; }
.c .tl-k { display: flex; align-items: center; gap: 5px; }
.c .tl-ic { width: 13px; height: 13px; flex: none; }
/* the beating heart grows past its place for a moment */
.heart .tl-k { overflow: visible; }
.ht { fill: currentColor; color: var(--tl-acc); will-change: transform; }
.ht.warn { color: var(--tl-warn); }
.ht.bad { color: var(--tl-bad); }
.ht.na { color: var(--tl-faint); fill: none; }
.graph { height: clamp(7px, 12cqh, 24px); min-width: 0; }
@container w (max-width: 399px) {
  .vw { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(3, minmax(0, 1fr)); gap: 4px 12px; }
  /* two columns: health, oxygen / water, food / heart, temperature */
  .water { order: 3; } .food { order: 4; } .heart { order: 5; }
  .long { display: none; }
  .c .tl-k { letter-spacing: 0.04em; gap: 3px; }
}
/* the short words where a third of the width has no room for the long ones */
@container w (max-width: 639px) { .long { display: none; } .c .tl-k { letter-spacing: 0.08em; } }
@container w (max-width: 419px) { .c .tl-k { letter-spacing: 0.02em; gap: 3px; } .c { column-gap: 3px; } .vw { column-gap: 10px; } }
/* no room for the word: the icon alone, the word on hover */
@container w (max-width: 279px) { .c .word { display: none; } }
/* very low: a label, its value and nothing under them */
@container w (max-height: 66px) and (max-width: 899px) { .c .tl-bar, .graph { display: none; } }
/* three rows in a low box: thinner bars, tighter lines */
@container w (max-width: 399px) and (max-height: 99px) { .vw { row-gap: 2px; } .c { row-gap: 1px; line-height: 1.1; } .c .tl-bar { height: 3px; } .graph { height: 5px; } }
/* one strip */
@container w (min-width: 900px) {
  .vw { display: flex; align-items: center; gap: 26px; }
  .c .tl-k { min-width: max-content; }
  .c { flex: 1; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto; align-items: center; gap: 10px; }
  .c .tl-bar { grid-column: 2; grid-row: 1; }
  .c b { grid-column: 3; grid-row: 1; }
  .heart { order: 5; flex: none; grid-template-columns: auto auto 130px; }
  .heart b { grid-column: 2; }
  .graph { grid-column: 3; grid-row: 1; height: 24px; }
  .temp { flex: none; grid-template-columns: auto auto; }
  .temp b { grid-column: 2; }
}
</style>
