<script setup lang="ts">
/** What the suit's sensors read outside: four places that never move; "—" for what it does not say. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { useTelemetry } from '../useTelemetry';

const { row } = useTelemetry();
const CELLS = [['Outside', 'Outside'], ['Atmosphere', 'Air'], ['Gravity', 'Gravity'], ['Pressure', 'Pressure']] as const;
const cells = computed(() => {
  const by = new Map(row.value.env.map((e) => [e.label, e]));
  // the number and its unit apart, so that the unit can stand small
  const all = CELLS.map(([from, label]) => {
    const e = by.get(from);
    const m = e ? /^(-?[\d.]+) (.+)$/.exec(e.value) : null;
    return { label, value: m ? m[1] : (e?.value ?? '—'), unit: m?.[2] ?? '', level: e?.level ?? '' };
  });
  const extra = row.value.env.filter((e) => !CELLS.some(([from]) => from === e.label)).map((e) => ({ label: e.label, value: e.value, unit: '', level: e.level ?? '' }));
  return [...all, ...extra];
});
</script>

<template>
  <TlPanel title="Surroundings">
    <div class="tl-cells env">
      <div v-for="c in cells" :key="c.label">
        <span class="tl-k">{{ c.label }}</span>
        <b class="tl-v v-fact" :class="c.level" :title="c.value">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></b>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.env { grid-template-columns: repeat(auto-fit, minmax(98px, 1fr)); max-height: 100%; overflow: auto; }
.env > div { display: flex; flex-direction: column; gap: 2px; }
.env .tl-v { overflow: hidden; text-overflow: ellipsis; }
@container w (max-width: 330px) { .env { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container w (max-height: 60px) { .env > div { padding-block: 3px; } .env .tl-k { font-size: 9px; } }
</style>
