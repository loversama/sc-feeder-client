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
  <TlPanel title="Surroundings" flush>
    <div class="fit"><div class="tl-cells env">
      <div v-for="c in cells" :key="c.label">
        <span class="tl-k">{{ c.label }}</span>
        <b class="tl-v v-fact" :class="c.level" :title="c.value">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></b>
      </div>
    </div></div>
  </TlPanel>
</template>

<style scoped>
.fit { height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 2px 12px 0; }
.env { grid-template-columns: repeat(auto-fit, minmax(98px, 1fr)); max-height: 100%; overflow: auto; }
.env > div { display: flex; flex-direction: column; gap: 2px; }
.env .tl-v { overflow: hidden; text-overflow: ellipsis; }
@container w (max-width: 420px) { .env { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
/* a low panel: less room around the values, never a value cut */
/* no height for two rows: one, the columns as wide as their words need, never a value cut */
@container w (max-height: 100px) { .env { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: auto; } }
/* narrow and in one row: less air, so that no value ends in dots */
@container w (max-width: 379px) and (max-height: 100px) {
  .fit { padding-inline: 8px; }
  .env > div { padding-inline: 5px; }
  .env .tl-k { letter-spacing: 0; }
}
@container w (max-height: 74px) {
  .env { overflow: hidden; }
  .env > div { padding: 2px 7px; gap: 0; }
  .env .tl-k { letter-spacing: 0.08em; }
}
/* narrow and low: four words side by side only fit with less air still */
@container w (max-width: 379px) and (max-height: 74px) {
  .fit { padding-inline: 6px; }
  .env > div { padding-inline: 3px; }
  .env .tl-k { letter-spacing: 0; }
}
/* one line high: smaller print, and no frame */
@container w (max-height: 30px) {
  .fit { padding-top: 0; }
  .env { border: 0; }
  .env > div { padding-block: 0; }
  .env .tl-k { font-size: 9px; line-height: 10px; }
  .env .tl-v { font-size: 12px; line-height: 12px; }
}
</style>
