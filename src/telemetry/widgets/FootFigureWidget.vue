<script setup lang="ts">
/** The figure, its body switch, and a label at each injured part. */
import { computed, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import FigureView from '../figure/FigureView.vue';
import type { Zone } from '../figure/figure.js';
import type { BodyPart } from '../../../shared/telemetry/injuries';
import { injuryRows, TIER_COLOURS } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { kit, now, body, setBody, realColours, setRealColours, figureMissing } = useTelemetry();
const ZONE: Record<BodyPart, Zone> = { head: 'head', torso: 'torso', armL: 'leftArm', armR: 'rightArm', legL: 'leftLeg', legR: 'rightLeg' };

const box = ref<HTMLElement>();
const points = ref<Partial<Record<Zone, [number, number]>>>({});
const size = ref({ w: 0, h: 0 });
function take(p: Partial<Record<Zone, [number, number]>>): void {
  points.value = p;
  size.value = { w: box.value?.clientWidth ?? 0, h: box.value?.clientHeight ?? 0 };
}
watch(body, () => (points.value = {}));

const GAP = 34;
/** Each label goes to the edge its part is nearer to; two on one side keep apart. */
const labels = computed(() => {
  const { w, h } = size.value;
  const placed = injuryRows(kit.value?.injuries, now.value).flatMap((i) => {
    const at = points.value[ZONE[i.part]];
    return at ? [{ ...i, x: at[0], y: at[1], left: at[0] < w / 2, top: at[1] }] : [];
  });
  for (const left of [true, false]) {
    let next = 0;
    for (const l of placed.filter((p) => p.left === left).sort((a, b) => a.y - b.y)) {
      l.top = Math.min(Math.max(l.y, next, 16), h - 16);
      next = l.top + GAP;
    }
  }
  return placed;
});
</script>

<template>
  <TlPanel title="Kit" flush>
    <template #actions>
      <div class="sw" role="group" aria-label="Figure colours">
        <button v-for="c in [false, true]" :key="String(c)" type="button" :class="{ on: realColours === c }" :aria-pressed="realColours === c" :title="c ? 'The armour in its own colours' : 'The VOIDLOG look'" @click="setRealColours(c)">{{ c ? 'Real colours' : 'Violet' }}</button>
      </div>
      <div class="sw" role="group" aria-label="Body">
        <button v-for="b in (['m', 'f'] as const)" :key="b" type="button" :class="{ on: body === b }" :aria-pressed="body === b" @click="setBody(b)">{{ b === 'm' ? 'Male' : 'Female' }}</button>
      </div>
    </template>
    <div ref="box" class="fw">
      <FigureView v-if="kit" :kit="kit" :body="body" :injuries="kit.injuries" :real="realColours" @points="take" @available="(yes) => (figureMissing = !yes)" />
      <svg class="lines" aria-hidden="true">
        <g v-for="l in labels" :key="l.part" :style="{ color: TIER_COLOURS[l.tier] }">
          <path :d="`M${l.x} ${l.y}L${l.left ? 96 : size.w - 96} ${l.top}H${l.left ? 82 : size.w - 82}`" />
          <circle :cx="l.x" :cy="l.y" r="3" />
        </g>
      </svg>
      <div v-for="l in labels" :key="l.part" class="lb" :class="{ right: !l.left }" :style="{ top: `${l.top}px`, color: TIER_COLOURS[l.tier] }">
        <b>{{ l.name }}</b><span>Tier {{ l.tier }}</span>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.fw { position: relative; height: 100%; }
.lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.lines path { fill: none; stroke: currentColor; stroke-width: 1; opacity: 0.7; }
.lines circle { fill: var(--tl-panel); stroke: currentColor; stroke-width: 2; }
.lb { position: absolute; left: 12px; transform: translateY(-50%); display: flex; flex-direction: column; font-size: 12.5px; line-height: 1.2; pointer-events: none; }
.lb.right { left: auto; right: 12px; align-items: end; }
.lb span { font-size: 11px; color: var(--tl-dim); }
.sw { flex: none; display: flex; border: 1px solid var(--tl-line-soft); }
.sw button { border: 0; background: none; padding: 1px 9px; font: inherit; font-size: 11px; font-weight: 700; color: var(--tl-dim); cursor: pointer; }
.sw button.on { background: var(--tl-acc); color: var(--tl-panel); }
</style>
