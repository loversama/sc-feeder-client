<script setup lang="ts">
/**
 * What moves on the ship dial: NAV (ring, a sweep, spool, ready, lining up), a shield side flashing, the hull
 * hit and low. Separate layers over the dial, so only opacity and transform animate and the ship is not redrawn.
 */
import { computed, ref } from 'vue';
import type { Fx } from '../../../shared/overlay/overlay-effects';
import { LOW_HULL } from '../../../shared/overlay/overlay-effects';
import { shieldArcs } from '../../../shared/overlay/overlay-format';
import { blink, tint, useReplay } from './useOverlayFx';

const props = defineProps<{ fx: Fx; calm: boolean; faces: number[]; shields: number | null; hull: number | null }>();

const stage = computed(() => props.fx.jump?.trip.stage ?? null);
const nav = computed(() => stage.value === 'idle' || stage.value === 'charging' || stage.value === 'ready' || stage.value === 'aligning');
/** 0..100 of the ring: the drive's spool, then its calibration. Unknown for another player: no fill. */
const fill = computed(() => {
  const j = props.fx.jump;
  if (!j || j.spool === undefined || (stage.value !== 'charging' && stage.value !== 'ready' && stage.value !== 'aligning')) return null;
  return Math.max(0, Math.min(100, stage.value === 'charging' ? j.trip.charge * 100 : 100));
});

/** The share of the way, on the ring the shields leave empty in a jump (with shields up, theirs stays). */
const way = computed(() => {
  const t = props.fx.jump?.trip;
  return t?.stage === 'travelling' && t.progress !== null && !props.faces.some((f) => f > 0) ? t.progress * 100 : null;
});

/** The arcs of the sides that were hit, whole, also for one that is now gone. */
const hitArcs = computed(() => {
  const side = props.fx.side;
  const n = props.faces.length || (props.shields === null ? 0 : 1);
  if (!side || !n) return [];
  const all = shieldArcs(Array(n).fill(100), 100, 50, 40, 14);
  return side.faces.flatMap((i) => (all[i] ? [all[i]] : []));
});

const sweep = ref<Element | null>(null);
const ready = ref<Element | null>(null);
const side = ref<Element | null>(null);
const hit = ref<Element | null>(null);
useReplay(() => props.fx.nav, sweep, (el) => {
  if (props.calm) return;
  el.animate([{ transform: 'rotate(0deg)', opacity: 1 }, { opacity: 1, offset: 0.75 }, { transform: 'rotate(360deg)', opacity: 0 }], { duration: 1100, easing: 'ease-in-out' });
});
useReplay(() => props.fx.ready, ready, (el) => (props.calm ? tint(el, 0.8) : blink(el, 2, 750, 0.85)));
useReplay(() => props.fx.side?.n, side, (el) => {
  const s = props.fx.side!;
  if (props.calm || !s.blink) tint(el, s.down ? 1 : 0.8);
  else blink(el, 1, s.down ? 800 : 450, s.down ? 1 : 0.85);
});
useReplay(() => props.fx.hull?.n, hit, (el) => {
  const h = props.fx.hull!;
  if (props.calm || !h.blink) tint(el, 0.75);
  else blink(el, h.strength === 2 ? 3 : 2, 320, h.strength === 2 ? 1 : 0.8);
});
</script>

<template>
  <i v-if="fx.hull" ref="hit" class="layer hurt" data-fx="hull" />
  <i v-if="props.hull !== null && props.hull < LOW_HULL" class="layer low fx-beat" :class="{ calm }" data-fx="low" />
  <svg v-if="nav" class="layer" viewBox="0 0 100 100" aria-hidden="true" data-fx="nav">
    <circle cx="50" cy="50" r="40" class="navring" />
    <circle v-if="fill !== null" cx="50" cy="50" r="40" class="spool" :class="{ full: stage !== 'charging' }" pathLength="100" :stroke-dasharray="`${fill} 100`" transform="rotate(-90 50 50)" />
  </svg>
  <svg v-if="way !== null" class="layer" viewBox="0 0 100 100" aria-hidden="true" data-fx="way">
    <circle cx="50" cy="50" r="40" class="navring" />
    <circle cx="50" cy="50" r="40" class="spool" pathLength="100" :stroke-dasharray="`${way} 100`" transform="rotate(-90 50 50)" />
  </svg>
  <i v-if="fx.nav" ref="sweep" class="layer sweep" data-fx="sweep" />
  <svg v-if="fx.ready" ref="ready" class="layer once" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" class="readyring" /></svg>
  <div v-if="stage === 'aligning'" class="layer align" :class="{ calm }" data-fx="align">
    <svg v-for="i in 3" :key="i" viewBox="0 0 20 8" :style="{ '--i': i - 1 }"><path d="M2 7 L10 2 L18 7" /></svg>
  </div>
  <svg v-if="fx.side" ref="side" class="layer once" viewBox="0 0 100 100" aria-hidden="true" data-fx="side">
    <template v-for="(a, i) in hitArcs" :key="i">
      <circle v-if="a.full" cx="50" cy="50" r="40" :class="{ down: fx.side.down }" class="struck" />
      <path v-else :d="a.d!" :class="{ down: fx.side.down }" class="struck" />
    </template>
  </svg>
</template>

<style scoped>
.layer { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.hurt, .once, .sweep { opacity: 0; }
.hurt { border-radius: 50%; inset: 13%; width: auto; height: auto; background: radial-gradient(circle, rgba(239, 68, 68, 0.8) 0 45%, rgba(239, 68, 68, 0.55) 70%, rgba(239, 68, 68, 0.9) 100%); box-shadow: 0 0 0 2px #f87171; }
.low { border-radius: 50%; inset: 13%; width: auto; height: auto; box-shadow: 0 0 0 2px #f87171, inset 0 0 10px 2px rgba(239, 68, 68, 0.8); opacity: 0.25; }
:global(html[data-beat='1'] .fx-beat) { opacity: 0.55; }
:global(html[data-beat='2'] .fx-beat) { opacity: 0.9; }
.low.calm { opacity: 0.8; }
circle, path { fill: none; }
.navring { stroke: rgba(196, 196, 255, 0.35); stroke-width: 1.4; stroke-dasharray: 2 3; }
.spool { stroke: #b4b4ff; stroke-width: 4.5; }
.spool.full { stroke: #e2e2ff; }
.readyring { stroke: #fff; stroke-width: 6.5; }
.sweep { border-radius: 50%; inset: 6%; width: auto; height: auto; background: conic-gradient(from 0deg, transparent 0 250deg, rgba(196, 196, 255, 0.95) 358deg, transparent 360deg); -webkit-mask: radial-gradient(closest-side, transparent 76%, #000 78%); mask: radial-gradient(closest-side, transparent 76%, #000 78%); }
.align svg { position: absolute; left: 38%; width: 24%; top: calc(20% + var(--i) * 9%); overflow: visible; opacity: 0.2; animation: toNose 1.2s steps(5) infinite; animation-delay: calc((2 - var(--i)) * 0.2s); will-change: opacity, transform; }
.align path { stroke: #fff; stroke-width: 2.4; }
@keyframes toNose { 0% { opacity: 0.2; transform: translateY(3px); } 35% { opacity: 1; } 100% { opacity: 0.2; transform: translateY(-5px); } }
.align.calm svg { animation: none; opacity: 0.85; }
.struck { stroke: #fff; stroke-width: 9; }
.struck.down { stroke: #ff5d5d; stroke-width: 11; }
</style>
