<script setup lang="ts">
/**
 * The dial: ship, shield ring and compass, with hull and shield numbers below it, or beside it in a wide
 * box. A very wide box (top of a portrait page) also gets heading and a bar per shield face.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import ShipScope from '../parts/ShipScope.vue';
import { faceLabel, lvlHull, shieldFaceColor } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship, row } = useTelemetry();
const tag = computed(() => ship.value?.makerCode || ship.value?.maker || '');
const faces = computed(() => {
  const s = ship.value;
  if (!s) return [];
  const list = s.faces.length ? s.faces : s.shields !== null ? [s.shields] : [];
  return list.map((p, i) => ({ k: list.length === 1 ? 'Shield' : faceLabel(list.length, i), p, color: p ? shieldFaceColor(p) : undefined }));
});
const heading = computed(() => ship.value?.readouts.find((r) => r.label === 'Heading') ?? null);
</script>

<template>
  <TlPanel :title="ship?.name ?? 'Ship'" :tag="ship ? tag : ''" :tone="ship?.hull != null && ship.hull < 30 ? 'bad' : 'acc'">
    <div class="sw" :class="{ idle: !ship }">
      <div class="dial">
        <ShipScope :class-name="ship?.className" :name="ship?.name" :type-hint="ship?.typeHint" :hull="ship?.hull ?? null" :shields="ship?.shields ?? null" :faces="ship?.faces" :heading="ship?.heading ?? null" />
      </div>
      <div class="nums">
        <div class="n">
          <span class="tl-k">Hull</span>
          <b class="tl-v" :class="lvlHull(ship?.hull ?? null)">{{ ship?.hull ?? '—' }}<small v-if="ship?.hull != null">%</small></b>
        </div>
        <div class="n">
          <span class="tl-k">Shields</span>
          <b v-if="ship?.shields === 0" class="tl-v bad">Down</b>
          <b v-else class="tl-v" :style="ship?.shields != null ? { color: shieldFaceColor(ship.shields) } : undefined">{{ ship?.shields ?? '—' }}<small v-if="ship?.shields != null">%</small></b>
        </div>
        <div class="n hdg">
          <span class="tl-k">Heading</span>
          <b class="tl-v">{{ heading?.value ?? '—' }}<small v-if="heading">{{ heading.unit }}</small></b>
        </div>
      </div>
      <div v-if="ship" class="bars">
        <div class="b"><span>Hull</span><TlBar :pct="ship.hull" :tone="lvlHull(ship.hull)" /><b class="tl-v" :class="lvlHull(ship.hull)">{{ ship.hull === null ? '—' : `${ship.hull}%` }}</b></div>
        <div v-for="f in faces" :key="f.k" class="b"><span>{{ f.k }}</span><TlBar :pct="f.p" :color="f.color" :tone="f.p ? '' : 'bad'" /><b class="tl-v" :class="{ bad: !f.p }" :style="{ color: f.color }">{{ f.p ? `${f.p}%` : 'Off' }}</b></div>
      </div>
      <p v-else class="hint">{{ row.status === 'EVA' ? 'Floating free' : 'Not in a ship' }}</p>
    </div>
  </TlPanel>
</template>

<style scoped>
.sw { --d: min(100cqw, calc(100cqh - 52px)); height: 100%; display: grid; place-content: center; justify-items: center; gap: 8px; }
.dial { width: var(--d); }
.nums { display: flex; justify-content: center; gap: clamp(20px, 12cqw, 64px); align-items: baseline; flex-wrap: wrap; }
.n { display: flex; flex-direction: column; }
.n .tl-v { font-size: clamp(22px, 8cqmin, 44px); line-height: 1.05; min-width: 3ch; }
.hdg, .bars, .hint { display: none; }
.hint { color: var(--tl-dim); font-size: 14px; }
.idle .dial { opacity: 0.6; }

/* wide box: numbers beside the dial */
@container w (min-aspect-ratio: 5/4) {
  .sw { --d: min(100cqh, 62cqw); grid-template-columns: auto auto; align-items: center; gap: clamp(14px, 5cqw, 56px); }
  .nums { flex-direction: column; flex-wrap: nowrap; gap: clamp(8px, 7cqh, 40px); }
  .n .tl-v { font-size: clamp(24px, min(17cqh, 11cqw), 72px); }
}
/* across the top of a tall page: dial on the left, everything else beside it */
@container w (min-aspect-ratio: 17/10) and (min-width: 560px) and (min-height: 210px) {
  .sw { --d: min(100cqh, 48cqw); place-content: stretch; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); align-items: center; gap: clamp(8px, 4cqh, 24px) clamp(22px, 5cqw, 64px); }
  .dial { grid-row: 1 / -1; }
  .nums { width: 100%; flex-direction: row; justify-content: space-between; align-self: end; gap: 12px; }
  .hdg { display: flex; }
  .dial :deep(.hdg) { display: none; } /* said beside it */
  .n .tl-v { font-size: clamp(24px, min(15cqh, 6cqw), 64px); min-width: 0; }
  .bars { align-self: stretch; width: 100%; display: grid; align-content: space-evenly; gap: 4px; }
  .b { display: grid; grid-template-columns: 52px minmax(0, 1fr) 46px; align-items: center; gap: 12px; font-size: 13px; color: var(--tl-dim); }
  .b .tl-v { text-align: right; font-size: 14px; }
  .b :deep(.tl-bar) { height: clamp(7px, 4cqh, 14px); }
  .hint { display: block; justify-self: start; }
}
/* tiny box: just the dial */
@container w (max-height: 170px) and (max-width: 210px) {
  .sw { --d: min(100cqw, 100cqh); }
  .nums { display: none; }
}
</style>
