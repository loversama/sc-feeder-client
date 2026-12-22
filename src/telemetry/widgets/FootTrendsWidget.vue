<script setup lang="ts">
/** On foot: health and heart rate over the time recorded, side by side. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import { duration, fmt } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { trend } = useTelemetry();
const all = computed(() => {
  const of = (i: number) => trend.value.map((t) => t[i]);
  const known = (i: number) => of(i).filter((v): v is number => v !== null);
  const health = known(4);
  const heart = known(5);
  return [
    { k: 'Health', p: of(4), v: health.length ? `${Math.round(Math.min(...health))}%` : '—', n: 'lowest', max: 100, min: 0 },
    { k: 'Heart rate', p: of(5), v: heart.length ? fmt(Math.max(...heart)) : '—', n: 'peak', max: 120, min: 40 },
  ];
});
const span = computed(() => {
  const t = trend.value;
  return t.length > 1 ? `Last ${duration((t[t.length - 1][0] - t[0][0]) * 1000 + 59_000)}` : '';
});
</script>

<template>
  <TlPanel title="Trends" :tag="span">
    <div class="ft">
      <div v-for="r in all" :key="r.k">
        <p><span class="tl-k">{{ r.k }}</span><b class="tl-v v-row">{{ r.v }} <em>{{ r.n }}</em></b></p>
        <TlSpark :points="r.p" :max="r.max" :min="r.min" />
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.ft { height: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; min-height: 0; }
.ft > div { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 4px; min-width: 0; min-height: 0; }
p { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; margin: 0; }
/* the line alone: a full health is not a block */
.ft :deep(.area) { display: none; }
em { font-style: normal; font-weight: 600; color: var(--tl-faint); font-size: 11px; }
</style>
