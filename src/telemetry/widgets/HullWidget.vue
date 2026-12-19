<script setup lang="ts">
/** Hull and every shield face as bars: the exact numbers behind the dial. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import { faceLabel, lvlHull, shieldFaceColor } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const rows = computed(() => {
  const s = ship.value;
  const list: { k: string; p: number | null; color?: string; lvl: string; off: boolean }[] = [{ k: 'Hull', p: s?.hull ?? null, lvl: lvlHull(s?.hull ?? null), off: false }];
  const faces = s?.faces.length ? s.faces : [s?.shields ?? null];
  faces.forEach((p, i) => list.push({ k: faces.length === 1 ? 'Shield' : faceLabel(faces.length, i), p, color: p ? shieldFaceColor(p) : undefined, lvl: p === 0 ? 'bad' : '', off: p === 0 }));
  return list;
});
const tag = computed(() => (!ship.value ? '' : ship.value.faces.length > 1 ? `${ship.value.faces.length} faces` : ship.value.shields !== null ? 'Bubble shield' : ''));
</script>

<template>
  <TlPanel title="Hull &amp; shields" :tag="tag">
    <div class="rows" :class="{ many: rows.length > 3 }" :style="{ '--n': rows.length }">
      <div v-for="r in rows" :key="r.k" class="r">
        <span class="tl-k">{{ r.k }}</span>
        <TlBar :pct="r.p" :tone="r.lvl" :color="r.color" />
        <b class="tl-v" :class="r.lvl" :style="r.color ? { color: r.color } : undefined">{{ r.off ? 'Off' : r.p === null ? '—' : `${r.p}%` }}</b>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.rows { height: 100%; display: grid; align-content: space-evenly; gap: 4px; }
.r { display: grid; grid-template-columns: 58px minmax(0, 1fr) auto; align-items: center; gap: 10px; }
.r .tl-v { text-align: right; min-width: 4.1ch; font-size: clamp(13px, calc(34cqh / var(--n)), 22px); line-height: 1.15; }
.r :deep(.tl-bar) { height: clamp(6px, calc(26cqh / var(--n)), 16px); }
/* low box, several faces: two columns */
@container w (max-height: 104px) and (min-width: 250px) {
  .rows.many { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 16px; }
  .many .r { grid-template-columns: 44px minmax(0, 1fr) auto; gap: 6px; }
  .many .r:first-child { grid-column: 1 / -1; }
  .many .tl-v { font-size: 13px; min-width: 3.4ch; }
}
</style>
