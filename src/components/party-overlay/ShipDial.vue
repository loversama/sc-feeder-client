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
import { noPicture, shieldArcs, shieldColor, topViewUrl, worn } from '../../../shared/overlay/overlay-format';
import { dialOf, FADE, holding, LOST, painted, point } from '../../../shared/themes/dials';
import { themeId } from '../../telemetry/parts/theme-id';

const props = defineProps<{ className: string; faces: number[]; shields: number | null; hull: number | null; size: number; /** in-game overlays only, with effects on */ fx?: Fx; calm?: boolean }>();
const dial = ref<Element | null>(null);
useReplay(() => props.fx?.hull?.n, dial, (el) => props.calm || shake(el, props.fx!.hull!.strength === 2 ? 3 : 2));

const url = computed(() => topViewUrl(props.className));
const failed = ref(false);
const holo = `sc-dial-holo-${useId()}`;
watch(url, () => (failed.value = false));
// shields are always down in a jump: old values the data may still carry are not drawn
const arcs = computed(() => (props.fx?.jump?.trip.stage === 'travelling' ? [] : shieldArcs(props.faces, props.shields, 50, 40, 14).map((a) => ({ ...a, holds: holding(themeId.value, a.i, a.n, a.level, 14) }))));
/** A maker's dial of its own (shared/themes/dials.ts), in that drawing's own units; north is up, so what turns stands still here. */
const own = computed(() => dialOf(themeId.value));
const sides = computed(() => {
  const d = own.value;
  if (!d || props.fx?.jump?.trip.stage === 'travelling') return [];
  const levels = props.faces.length ? props.faces : props.shields === null ? [] : [props.shields];
  return levels.map((level, i) => ({ lines: d.side(i, levels.length, level), color: worn(shieldColor(level)) }));
});
const ownLetters = computed(() => ['N', 'E', 'S', 'W'].map((l, i) => ({ l, ...point(i * 90, own.value?.letters ?? 107) })));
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
    <svg v-if="own" viewBox="-17 -17 234 234" class="dial-svg own" aria-hidden="true">
      <path v-for="(l, i) in [...own.still, ...own.turn]" :key="i" :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="{ strokeWidth: l.w, opacity: l.o, strokeLinecap: l.round ? 'round' : undefined }" />
      <circle v-if="own.ring" cx="100" cy="100" :r="own.ring" class="dl acc2" pathLength="360" stroke-dasharray="75 15" stroke-dashoffset="-7.5" stroke-width="1.2" />
      <g v-for="(s, i) in sides" :key="`s${i}`" :style="{ color: s.color }">
        <template v-for="(l, k) in s.lines" :key="k">
          <radialGradient v-if="l.fade" :id="`${holo}-f${i}`" gradientUnits="userSpaceOnUse" cx="100" cy="100" :r="l.fade"><stop v-for="[o, a] in FADE" :key="o" :offset="o" stop-color="currentColor" :stop-opacity="a" /></radialGradient>
          <path :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="painted(l, `${holo}-f${i}`, own.under ? 2.5 : 1)" fill-rule="evenodd" />
        </template>
      </g>
      <text v-for="c in ownLetters" :key="c.l" :x="c.x" :y="c.y" class="letter" text-anchor="middle" dominant-baseline="central">{{ c.l }}</text>
    </svg>
    <svg v-else viewBox="0 0 100 100" class="dial-svg" aria-hidden="true">
      <circle cx="50" cy="50" r="40" class="track" />
      <circle cx="50" cy="50" r="34" class="face" :class="{ bad: hullBad }" />
      <template v-for="(a, i) in arcs" :key="i">
        <circle v-if="a.full" cx="50" cy="50" r="40" fill="none" :stroke="worn(a.color)" stroke-width="5" />
        <path v-else :d="a.d!" fill="none" :stroke="worn(a.color)" stroke-width="5" stroke-linecap="butt" :opacity="a.holds ? LOST : undefined" />
        <template v-if="a.holds && !a.full">
          <clipPath :id="`${holo}-${i}`"><path :d="a.holds" transform="scale(0.5)" /></clipPath>
          <g :clip-path="`url(#${holo}-${i})`"><path :d="a.d!" fill="none" :stroke="worn(a.color)" stroke-width="5" stroke-linecap="butt" /></g>
        </template>
      </template>
      <text v-for="c in LETTERS" :key="c.l" :x="c.x" :y="c.y" class="letter" text-anchor="middle" dominant-baseline="central">{{ c.l }}</text>
    </svg>
    <div class="ship" :style="own ? { inset: `${50 - 26.5 * own.ship}%` } : undefined">
      <svg v-if="url && !failed" class="holo" viewBox="0 0 124 124" aria-hidden="true">
        <defs><ShipHoloFilter :id="holo" :fine="own?.fine" :glow="own?.glow" :solid="own?.under" /></defs>
        <image :href="url" width="124" height="124" preserveAspectRatio="xMidYMid meet" transform="rotate(90 62 62)" :filter="`url(#${holo})`" @error="failed = true; noPicture(url!)" />
      </svg>
      <svg v-else viewBox="0 0 40 40" class="generic" aria-hidden="true">
        <path d="M20 4 L27 30 L20 26 L13 30 Z" />
      </svg>
    </div>
    <!-- the ring of a maker's dial is a little smaller: what moves goes with it -->
    <div v-if="fx" class="moves" :class="{ own }"><ShipDialFx :fx="fx" :calm="!!calm" :faces="faces" :shields="shields" :hull="hull" /></div>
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
.moves { position: absolute; inset: 0; pointer-events: none; }
.moves.own { inset: 5%; }
.own .letter { font-size: 17px; fill: var(--th-dim, #a1a1ae); }
.dl { fill: none; stroke-linejoin: round; }
.dl.side { stroke: currentColor; } .df.side { fill: currentColor; }
.dl.line { stroke: var(--th-line); } .dl.soft { stroke: var(--th-line-soft); } .dl.acc { stroke: var(--th-acc); } .dl.acc2 { stroke: var(--th-acc2); } .dl.data { stroke: var(--th-data); }
.dl.ground { stroke: var(--th-bg); } .df.ground { fill: var(--th-bg); } .df.data { fill: var(--th-data); } .df.line { fill: var(--th-line); } .df.soft { fill: var(--th-line-soft); } .df.acc { fill: var(--th-acc); } .df.acc2 { fill: var(--th-acc2); }
</style>
