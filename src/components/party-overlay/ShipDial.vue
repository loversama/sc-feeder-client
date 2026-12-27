<script setup lang="ts">
/**
 * Mini ship dial for the in-game overlay, matching the website's compact ShipScope: the FleetYards top
 * view of the ship (nose up) as the same line drawing as the big scope, inside a perfect circle, the shield faces as separate ring segments with
 * visible gaps (a face at 0 is left out), and N/E/S/W letters outside the ring (no heading in the
 * roster, so the bezel rests with N up). Deliberately cheap: the drawing is its own layer, so it is filtered once
 * per ship and hull state and a shield change does not repaint it. What moves lies over it (ShipDialFx.vue).
 */
import { computed, ref, useId, watch } from 'vue';
import type { Fx } from '../../../shared/overlay/overlay-effects';
import ShipDialFx from './ShipDialFx.vue';
import { shake, useReplay } from './useOverlayFx';
import ShipHoloFilter from '../ship-holo/ShipHoloFilter.vue';
import { noPicture, shieldArcs, topViewUrl, worn } from '../../../shared/overlay/overlay-format';

const props = defineProps<{ className: string; faces: number[]; shields: number | null; hull: number | null; size: number; /** in-game overlays only, with effects on */ fx?: Fx; calm?: boolean }>();
const dial = ref<Element | null>(null);
useReplay(() => props.fx?.hull?.n, dial, (el) => props.calm || shake(el, props.fx!.hull!.strength === 2 ? 3 : 2));

const url = computed(() => topViewUrl(props.className));
const failed = ref(false);
const holo = `sc-dial-holo-${useId()}`;
watch(url, () => (failed.value = false));
// shields are always down in a jump: old values the data may still carry are not drawn
const arcs = computed(() => (props.fx?.jump?.trip.stage === 'travelling' ? [] : shieldArcs(props.faces, props.shields, 50, 40, 14)));
const hullBad = computed(() => props.hull !== null && props.hull < 25);
const LETTERS = [
  { l: 'N', x: 50, y: 2.5 },
  { l: 'E', x: 97.5, y: 50 },
  { l: 'S', x: 50, y: 97.5 },
  { l: 'W', x: 2.5, y: 50 },
];
</script>

<template>
  <div ref="dial" class="dial" :class="{ critical: hullBad }" :style="{ width: `${size}px`, height: `${size}px` }">
    <svg viewBox="0 0 100 100" class="dial-svg" aria-hidden="true">
      <circle cx="50" cy="50" r="40" class="track" />
      <circle cx="50" cy="50" r="34" class="face" :class="{ bad: hullBad }" />
      <template v-for="(a, i) in arcs" :key="i">
        <circle v-if="a.full" cx="50" cy="50" r="40" fill="none" :stroke="worn(a.color)" stroke-width="5" />
        <path v-else :d="a.d!" fill="none" :stroke="worn(a.color)" stroke-width="5" stroke-linecap="butt" />
      </template>
      <text v-for="c in LETTERS" :key="c.l" :x="c.x" :y="c.y" class="letter" text-anchor="middle" dominant-baseline="central">{{ c.l }}</text>
    </svg>
    <div class="ship">
      <svg v-if="url && !failed" class="holo" viewBox="0 0 124 124" aria-hidden="true">
        <defs><ShipHoloFilter :id="holo" /></defs>
        <image :href="url" width="124" height="124" preserveAspectRatio="xMidYMid meet" transform="rotate(90 62 62)" :filter="`url(#${holo})`" @error="failed = true; noPicture(url!)" />
      </svg>
      <svg v-else viewBox="0 0 40 40" class="generic" aria-hidden="true">
        <path d="M20 4 L27 30 L20 26 L13 30 Z" />
      </svg>
    </div>
    <ShipDialFx v-if="fx" :fx="fx" :calm="!!calm" :faces="faces" :shields="shields" :hull="hull" />
  </div>
</template>

<style scoped>
.dial {
  position: relative;
  flex: none;
  --holo: var(--tl-acc, var(--th-acc, #8484fc));
  --holo-hi: color-mix(in srgb, var(--holo) 45%, #fff);
}
.dial.critical {
  --holo: var(--tl-bad, #ef4444);
  --holo-hi: color-mix(in srgb, var(--holo) 50%, #fff);
}
.dial-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.track {
  fill: none;
  stroke: none;
  stroke-width: 5;
}
.face {
  fill: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 10%, transparent);
  stroke: rgba(255, 255, 255, 0.12);
  stroke-width: 0.8;
}
.face.bad {
  fill: rgba(239, 68, 68, 0.16);
}
.letter {
  font-size: 8px;
  font-weight: 700;
  fill: #a1a1ae;
}
.ship {
  position: absolute;
  inset: 22%;
  border-radius: 50%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.holo {
  width: 100%;
  height: 100%;
  will-change: transform;
}
.generic {
  width: 70%;
  height: 70%;
  fill: none;
  stroke: var(--holo);
  stroke-width: 1.5;
}
</style>
