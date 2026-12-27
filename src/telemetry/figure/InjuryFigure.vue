<script setup lang="ts">
/**
 * The figure to turn, with a label at each injured part (On foot, and a person opened on the body cams). In 2D, and
 * until everything it wears is built, the drawn person stands there with the hurt limbs coloured.
 */
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import FigureView from './FigureView.vue';
import CamsShape from '../cams/CamsShape.vue';
import { bodyWaits, local3d, waits } from './built';
import type { Zone } from './figure.js';
import type { KitView } from '../../../shared/telemetry/kit';
import type { GearBody } from '../../../shared/telemetry/gear-set';
import type { BodyPart, Injuries } from '../../../shared/telemetry/injuries';
import { injuryRows, TIER_COLOURS, TIER_NOTE } from '../widgets/gear-format';

const props = defineProps<{ kit: (KitView & { injuries?: Injuries }) | null; body: GearBody; real?: boolean; now: number; tight?: boolean; mine?: boolean }>();

const ZONE: Record<BodyPart, Zone> = { head: 'head', torso: 'torso', armL: 'leftArm', armR: 'rightArm', legL: 'leftLeg', legR: 'rightLeg' };
const box = ref<HTMLElement>();
const points = ref<Partial<Record<Zone, [number, number]>>>({});
const size = ref({ w: 0, h: 0 });
/** The model has been drawn at least once since 3D was switched on. */
const ready = ref(false);
watch(() => local3d.value.on, () => ((ready.value = false), (points.value = {})));
const building = computed(() => bodyWaits(props.body) || Object.values(props.kit?.slots ?? {}).some((item) => waits(item?.cls, props.body)));
const flat = computed(() => !local3d.value.on || !props.kit || !ready.value || building.value);
/**
 * A model that could not be drawn is no reason to take the figure away: the drawn person stands there, and it is
 * tried again a while later (something built in the meantime is drawn at once, by itself).
 */
const RETRY_MS = [30_000, 120_000, 600_000];
const attempt = ref(0);
let tries = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
function available(yes: boolean): void {
  ready.value = yes;
  clearTimeout(retry);
  if (yes) tries = 0;
  else retry = setTimeout(() => (attempt.value += 1), RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
}
onBeforeUnmount(() => clearTimeout(retry));
function take(p: Partial<Record<Zone, [number, number]>>): void {
  points.value = p;
  size.value = { w: box.value?.clientWidth ?? 0, h: box.value?.clientHeight ?? 0 };
}
watch(() => props.body, () => (points.value = {}));

const GAP = 34;
/** Each label goes to the edge its part is nearer to; two on one side keep apart. */
const labels = computed(() => {
  const { w, h } = size.value;
  const placed = injuryRows(props.kit?.injuries, props.now).flatMap((i) => {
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
  return flat.value ? [] : placed;
});
</script>

<template>
    <div ref="box" class="fw">
      <!-- it is drawn underneath while the drawn person stands in its place: asking for it is what gets it built -->
      <FigureView v-if="kit && local3d.on" :key="attempt" class="model" :class="{ behind: flat }" :kit="kit" :body="body" :mine="mine" :injuries="kit.injuries" :real="real" :tight="tight" @points="take" @available="available" />
      <CamsShape v-if="flat" class="flat" :body="body" :injuries="kit?.injuries" known />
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
</template>

<style scoped>
.fw { position: relative; height: 100%; }
.model { transition: opacity 0.25s ease-out; }
.model.behind { opacity: 0; pointer-events: none; }
.flat { position: absolute; inset: 0; }
@media (prefers-reduced-motion: reduce) { .model { transition: none; } }
.lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.lines path { fill: none; stroke: currentColor; stroke-width: 1; opacity: 0.7; }
.lines circle { fill: var(--tl-panel); stroke: currentColor; stroke-width: 2; }
.lb { position: absolute; left: 12px; transform: translateY(-50%); padding: 4px 9px; background: color-mix(in srgb, var(--tl-panel) 86%, transparent); border-left: 2px solid currentColor; font-size: 12px; line-height: 1.2; white-space: nowrap; color: var(--tl-strong); pointer-events: none; }
.lb b { color: var(--tl-strong); }
.lb.right { left: auto; right: 12px; }
.lb span { font-size: 11px; color: var(--tl-dim); pointer-events: auto; }
</style>
