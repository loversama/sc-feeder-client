<script setup lang="ts">
/** The opened person's own readings, where a ship leads the view: health, oxygen, water, food, heart, body temperature. */
import { computed } from 'vue';
import { IC, lvlTemp, type Level, type Row } from '../../../shared/telemetry/live-model';
import { vitalList } from '../../../shared/telemetry/vitals';
import VitalMark from '../parts/VitalMark.vue';
import CamsPanel from './CamsPanel.vue';

const props = defineProps<{ row: Row; bpm: number | null; heart: Level }>();
const list = computed(() => vitalList(props.row));
</script>

<template>
  <CamsPanel class="own-vitals" title="Vitals" :tone="heart === 'bad' ? 'bad' : 'acc'">
    <div class="box">
    <div class="six">
      <VitalMark v-for="v in list" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" />
      <VitalMark kind="heart" shape="row" :value="bpm" :level="heart" />
      <div class="temp" title="Body temperature">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.thermo" /></svg><span>Body temp</span>
        <b :class="lvlTemp(row.bodyTemp)">{{ row.bodyTemp ? `${row.bodyTemp.toFixed(1)} °C` : '—' }}</b>
      </div>
    </div>
    </div>
  </CamsPanel>
</template>

<style scoped>
.box { container: ov / inline-size; }
/* nothing under it: the two lines take the room, one size larger */
.fill :deep(.void-panel-b) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.fill .box { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.fill .six { flex: 1; align-content: space-evenly; --vm-size: 16px; --vm-font: 16px; }
.fill .temp { font-size: 12px; } .fill .temp b { font-size: 16px; } .fill .temp svg { width: 16px; height: 16px; }
@container ov (max-width: 299px) { .temp span { display: none; } }
.six { --vm-size: 13px; --vm-font: 12.5px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; }
@container ov (min-width: 480px) { .six { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.temp { min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.temp svg { flex: none; width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.temp b { margin-left: auto; font-size: 13px; letter-spacing: 0; color: var(--tl-strong); }
.temp b.warn { color: var(--tl-warn); } .temp b.bad { color: var(--tl-bad); }
</style>
