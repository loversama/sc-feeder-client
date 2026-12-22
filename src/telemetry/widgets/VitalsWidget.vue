<script setup lang="ts">
/** Your body: four gauges plus heart rate and temperature. A strip when low, rings when there is room. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlRing from '../parts/TlRing.vue';
import TlBar from '../parts/TlBar.vue';
import TlSpark from '../parts/TlSpark.vue';
import { lvlHeart, lvlNeed, lvlTemp, lvlVital } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { row, trend, own } = useTelemetry();
const gauges = computed(() => {
  const r = row.value;
  return [
    { k: 'Health', p: r.health, t: lvlVital(r.health) },
    { k: 'Oxygen', p: r.oxygen, t: lvlVital(r.oxygen) },
    { k: 'Hunger', p: r.hunger, t: lvlNeed(r.hunger) },
    { k: 'Thirst', p: r.thirst, t: lvlNeed(r.thirst) },
  ];
});
const beats = computed(() => trend.value.slice(-180).map((t) => t[5]));
</script>

<template>
  <TlPanel title="Vitals" :tag="own ? '' : row.name" :tone="row.condition !== 'ok' ? 'bad' : 'acc'">
    <div class="vw">
      <div class="rings"><TlRing v-for="g in gauges" :key="g.k" :label="g.k" :pct="g.p" :tone="g.t" /></div>
      <div class="bars">
        <div v-for="g in gauges" :key="g.k" class="b">
          <span class="tl-k">{{ g.k }}</span><b class="tl-v" :class="g.t">{{ g.p === null ? '—' : `${g.p}%` }}</b><TlBar :pct="g.p" :tone="g.t" />
        </div>
      </div>
      <div class="facts">
        <div class="f heart">
          <TlSpark class="sp" :points="beats" :min="40" :max="120" />
          <span class="tl-k">Heart</span><b class="tl-v" :class="lvlHeart(row.heartRate)">{{ row.heartRate ? Math.round(row.heartRate) : '—' }}<small v-if="row.heartRate">bpm</small></b>
        </div>
        <div class="f"><span class="tl-k">Body</span><b class="tl-v" :class="lvlTemp(row.bodyTemp)">{{ row.bodyTemp ? row.bodyTemp.toFixed(1) : '—' }}<small v-if="row.bodyTemp">°C</small></b></div>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.vw { height: 100%; display: grid; gap: clamp(8px, 4cqh, 24px); grid-template-rows: auto minmax(58px, 1fr); }
.rings { --ring: min(23cqw, calc(100cqh - 100px)); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: center; }
.bars { display: none; }
.facts { display: grid; grid-template-columns: 1.3fr 1fr; gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.f { position: relative; display: flex; flex-direction: column; justify-content: center; padding: 6px 12px; background: var(--tl-panel); min-width: 0; min-height: 0; }
.f > :not(.sp) { position: relative; }
.f .tl-v { font-size: clamp(18px, min(10cqh, 7.6cqw), 54px); line-height: 1.1; }
.sp { position: absolute; inset: 30% 0 0; height: 70%; opacity: 0.5; }

/* room for a real chart: the number moves to its corner */
@container w (min-height: 400px) {
  .facts { grid-template-columns: 2fr 1fr; }
  .f { justify-content: flex-start; padding: 14px 16px; }
  .sp { opacity: 0.85; }
}
/* tall and narrow: rings two by two */
@container w (max-aspect-ratio: 1/1) and (min-height: 260px) {
  .rings { --ring: min(40cqw, calc(43cqh - 52px)); row-gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* low: bars instead of rings */
@container w (max-height: 190px) {
  .vw { gap: 10px; grid-template-rows: minmax(0, 1fr) auto; }
  .rings { display: none; }
  .bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 20px; align-content: space-evenly; min-height: 0; }
  .b { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 2px 8px; min-width: 0; }
  .b .tl-v { font-size: clamp(13px, 13cqh, 20px); line-height: 1.1; }
  .b :deep(.tl-bar) { grid-column: 1 / -1; }
}
/* low and wide: one row */
@container w (max-height: 190px) and (min-width: 640px) {
  .vw { grid-template-rows: none; grid-template-columns: minmax(0, 2.4fr) minmax(220px, 1fr); gap: 20px; }
  .bars { grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: center; }
  .b { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .b .tl-v { font-size: clamp(16px, min(30cqh, 4.4cqw), 46px); margin-bottom: 4px; }
  .b :deep(.tl-bar) { height: clamp(7px, 9cqh, 14px); }
}
@container w (max-height: 110px) and (max-width: 639px) { .facts { display: none; } .vw { grid-template-rows: minmax(0, 1fr); } }
</style>

<!-- not scoped: the rule looks at the page around the widget -->
<style>
/* your own On foot page in one column has a low vitals panel: small rings there, not bars */
@container w (min-height: 130px) and (max-height: 190px) and (max-width: 639px) {
  .tlp.onfoot .vw { grid-template-rows: auto minmax(58px, 1fr); }
  .tlp.onfoot .vw .rings { display: grid; --ring: calc(100cqh - 78px); }
  .tlp.onfoot .vw .bars { display: none; }
}
</style>
