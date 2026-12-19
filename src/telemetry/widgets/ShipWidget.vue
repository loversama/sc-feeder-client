<script setup lang="ts">
/** The dial: ship, shield ring, compass, with hull and shield numbers beside or below it. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import ShipScope from '../parts/ShipScope.vue';
import { lvlHull, shieldFaceColor } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship, row } = useTelemetry();
const tag = computed(() => ship.value?.makerCode || ship.value?.maker || '');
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
        <p v-if="!ship" class="hint">{{ row.status === 'EVA' ? 'Floating free' : 'Not in a ship' }}</p>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.sw { --d: min(100cqw, calc(100cqh - 52px)); height: 100%; display: grid; place-content: center; justify-items: center; gap: 8px; }
.dial { width: var(--d); }
.nums { display: flex; justify-content: center; gap: clamp(20px, 12cqw, 64px); align-items: baseline; flex-wrap: wrap; }
.n { display: flex; flex-direction: column; }
.n .tl-v { font-size: clamp(22px, 8cqmin, 44px); line-height: 1.05; min-width: 3ch; }
.hint { width: 100%; text-align: center; color: var(--tl-dim); font-size: 12.5px; order: -1; display: none; }
.idle .dial { opacity: 0.6; }

/* wide box: numbers beside the dial */
@container w (min-aspect-ratio: 5/4) {
  .sw { --d: min(100cqh, 62cqw); grid-template-columns: auto auto; align-items: center; gap: clamp(14px, 5cqw, 56px); }
  .nums { flex-direction: column; flex-wrap: nowrap; gap: clamp(8px, 7cqh, 40px); }
  .n .tl-v { font-size: clamp(24px, min(17cqh, 11cqw), 72px); }
}
/* tiny box: just the dial */
@container w (max-height: 170px) and (max-width: 210px) {
  .sw { --d: min(100cqw, 100cqh); }
  .nums { display: none; }
}
</style>
