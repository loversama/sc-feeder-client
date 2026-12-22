<script setup lang="ts">
/**
 * Your body in a ship (DESIGN-0332 section 4): health, oxygen, hunger, thirst, heart rate with its history and body
 * temperature, all six at every size. One strip from 900 px wide, three columns of two below that, two of three
 * under 360.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import TlSpark from '../parts/TlSpark.vue';
import { lvlHeart, lvlNeed, lvlTemp, lvlVital } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { row, trend, own } = useTelemetry();
const gauges = computed(() => {
  const r = row.value;
  return [
    { k: 'Health', id: 'health', p: r.health, t: lvlVital(r.health) },
    { k: 'Oxygen', id: 'oxygen', p: r.oxygen, t: lvlVital(r.oxygen) },
    { k: 'Hunger', id: 'hunger', p: r.hunger, t: lvlNeed(r.hunger) },
    { k: 'Thirst', id: 'thirst', p: r.thirst, t: lvlNeed(r.thirst) },
  ];
});
const beats = computed(() => trend.value.slice(-180).map((t) => t[5]));
</script>

<template>
  <TlPanel title="Vitals" :tag="own ? '' : row.name" :tone="row.condition !== 'ok' ? 'bad' : 'acc'">
    <div class="vw">
      <div v-for="g in gauges" :key="g.id" class="c" :class="g.id">
        <span class="tl-k">{{ g.k }}</span><b class="tl-v v-row" :class="g.t">{{ g.p === null ? '—' : `${g.p}%` }}</b><TlBar :pct="g.p" :tone="g.t" />
      </div>
      <div class="c heart">
        <span class="tl-k">Heart<span class="long"> rate</span></span>
        <b class="tl-v v-row" :class="lvlHeart(row.heartRate)">{{ row.heartRate ? Math.round(row.heartRate) : '—' }}<small v-if="row.heartRate">bpm</small></b>
        <span class="graph"><TlSpark :points="beats" :min="40" :max="120" /></span>
      </div>
      <div class="c temp">
        <span class="tl-k"><span class="long">Body </span>temp</span>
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
.health { order: 1; } .oxygen { order: 2; } .heart { order: 3; } .hunger { order: 4; } .thirst { order: 5; } .temp { order: 6; }
.graph { height: clamp(7px, 12cqh, 24px); min-width: 0; }
@container w (max-width: 359px) {
  .vw { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(3, minmax(0, 1fr)); gap: 4px 12px; }
  .long { display: none; }
}
/* very low: a label, its value and nothing under them */
@container w (max-height: 66px) { .c .tl-bar, .graph { display: none; } }
/* one strip */
@container w (min-width: 900px) {
  .vw { display: flex; align-items: center; gap: 26px; }
  .c { flex: 1; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto; align-items: center; gap: 10px; }
  .c .tl-bar { grid-column: 2; grid-row: 1; }
  .c b { grid-column: 3; grid-row: 1; }
  .heart { flex: none; grid-template-columns: auto auto 130px; }
  .heart b { grid-column: 2; }
  .graph { grid-column: 3; grid-row: 1; height: 24px; }
  .temp { flex: none; grid-template-columns: auto auto; }
  .temp b { grid-column: 2; }
}
</style>
