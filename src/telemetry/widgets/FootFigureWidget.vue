<script setup lang="ts">
/** The figure, its body switch, and a label at each injured part. */
import { computed, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import FigureView from '../figure/FigureView.vue';
import type { Zone } from '../figure/figure.js';
import type { BodyPart } from '../../../shared/telemetry/injuries';
import { injuryRows, TIER_COLOURS, TIER_NOTE, wornLabel } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { own, kit, wornAt, now, body, setBody, realColours, figureMissing } = useTelemetry();
const ZONE: Record<BodyPart, Zone> = { head: 'head', torso: 'torso', armL: 'leftArm', armR: 'rightArm', legL: 'leftLeg', legR: 'rightLeg' };

/** The weight of the armour worn, read from the chest piece's class; '' = not known. */
const armour = computed(() => {
  const m = /_(light|medium|heavy)_/.exec(kit.value?.slots.core?.cls.toLowerCase() ?? '');
  return m ? `${m[1]} armour` : '';
});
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
  <TlPanel :title="own ? 'Your character' : 'Character'" :tag="wornAt ? wornLabel(wornAt, now) : ''" flush>
    <template #actions>
      <span v-if="!wornAt && armour" class="tl-k weight">{{ armour }}</span>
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
        <b>{{ l.name }}</b> <span :title="TIER_NOTE">Tier {{ l.tier }}</span>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.fw { position: relative; height: 100%; }
.lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.lines path { fill: none; stroke: currentColor; stroke-width: 1; opacity: 0.7; }
.lines circle { fill: var(--tl-panel); stroke: currentColor; stroke-width: 2; }
.lb { position: absolute; left: 12px; transform: translateY(-50%); padding: 4px 9px; background: color-mix(in srgb, var(--tl-panel) 86%, transparent); border-left: 2px solid currentColor; font-size: 12px; line-height: 1.2; white-space: nowrap; color: var(--tl-strong); pointer-events: none; }
.lb b { color: var(--tl-strong); }
.lb.right { left: auto; right: 12px; }
.lb span { font-size: 11px; color: var(--tl-dim); pointer-events: auto; }
/* no room for it beside the title and the switch */
@container p (max-width: 479px) { .weight { display: none; } }
.sw { flex: none; display: flex; align-self: stretch; gap: 2px; }
.sw button { border: 0; background: none; padding: 0 8px; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); cursor: pointer; }
.sw button:hover { color: var(--tl-strong); }
.sw button.on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
@media (pointer: coarse) { .sw button { min-height: 44px; min-width: 56px; } }
</style>
