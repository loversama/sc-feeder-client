<script setup lang="ts">
/** The landing display in the Flight panel, in three drawings to choose from. It never says a number it does not have. */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import ShipHoloFilter from '../../components/ship-holo/ShipHoloFilter.vue';
import { topViewUrl } from '../../../shared/overlay/overlay-format';
import { resolveShipOutline } from '../../../shared/telemetry/ship-outline';
import { easySink, landingTone, secondsLeft, type Idea } from '../widgets/landing-view';

const props = defineProps<{
  idea: Idea;
  /** Metres under the gear. */
  height: number;
  /** m/s downwards; null = not known. */
  sink: number | null;
  landed: boolean;
  /** The height the ship stands at is not known yet: the time is only about right. */
  about: boolean;
  /** [seconds ago, metres under the gear], oldest first. */
  past: Array<[number, number]>;
  className: string;
}>();
const uid = useId();
const box = ref<SVGSVGElement | null>(null);
const W = ref(240), H = ref(180);
const eye = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([e]) => { if (e.contentRect.width) { W.value = e.contentRect.width; H.value = e.contentRect.height; } });
onMounted(() => box.value && eye?.observe(box.value));
onBeforeUnmount(() => eye?.disconnect());

const tone = computed(() => landingTone(props.height, props.sink, props.landed));
const left = computed(() => (props.landed ? null : secondsLeft(props.height, props.sink)));
const words = computed(() => (props.landed ? 'Landed' : left.value === null || left.value > 99 ? '' : `Touchdown in ${props.about ? 'about ' : ''}${Math.max(1, Math.round(left.value))}`));
/** The unit on its own, so it stays a small letter in a theme that writes in capitals. */
const unit = computed(() => (words.value && !props.landed ? '\u00a0s' : ''));
/** One size step up in a large panel. */
const big = computed(() => W.value > 380);
const FOOT = computed(() => (big.value ? 38 : 28));
const G = computed(() => H.value - FOOT.value);
const n = (v: number) => v.toFixed(1);

// ---- A: the line. Time across (always the same seconds), height up (as much as is needed, a little more the lower
// the ship is, so it also sinks in the drawing): steeper = less time ----
const BACK = 10, AHEAD = 15;
const perS = computed(() => W.value / (BACK + AHEAD));
const x0 = computed(() => BACK * perS.value);
const top = computed(() => Math.max(10, 4 * props.height ** 0.9));
const y = (h: number) => G.value - (h / top.value) * (G.value - 6);
const track = computed(() => [...props.past.filter(([ago]) => ago > 0.5 && ago <= BACK + 1.5), [0, props.height] as [number, number]].map(([ago, h]) => `${n(x0.value - ago * perS.value)} ${n(y(h))}`));
const area = computed(() => (track.value.length > 1 ? `M${track.value[0].split(' ')[0]} ${n(G.value)}L${track.value.join('L')}L${n(x0.value)} ${n(G.value)}Z` : ''));
/** Where it meets the ground, or where the drawing ends. */
const goal = computed(() => {
  if (left.value === null) return null;
  const t = Math.min(left.value, AHEAD);
  return { x: x0.value + t * perS.value, y: y(props.height - (props.sink ?? 0) * t), hits: left.value <= AHEAD };
});
const tilt = computed(() => (goal.value ? Math.min(24, (Math.atan2(goal.value.y - y(props.height), goal.value.x - x0.value) * 180) / Math.PI / 3) : 0));
const marks = computed(() => {
  const step = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => top.value / s <= 3.2) ?? 10_000;
  return Array.from({ length: Math.floor(top.value / step) }, (_, i) => (i + 1) * step).filter((h) => y(h) > 12);
});
/** The words stand under the spot; near the right edge they end at the edge, however wide the letters are. */
const word = computed(() => { const x = props.landed || !goal.value ? x0.value : goal.value.x; return x > W.value * 0.65 ? { x: W.value, a: 'end' } : { x, a: 'middle' }; });

// ---- B: gear and ground. The gap shrinks with the root of the height, so the last metres are the longest ----
const S = computed(() => Math.min(W.value / 200, H.value / 190));
const FEET = 70; // the feet under the top of the drawing, in its own units
const feetY = computed(() => 4 + FEET * S.value);
const gap = (h: number) => Math.sqrt(Math.min(Math.max(h, 0), 800) / 800) * (G.value - feetY.value);
const groundY = computed(() => feetY.value + gap(props.height));
/** As far as it falls in three seconds: strokes that reach the ground are too quick. */
const fall = computed(() => (props.landed || props.sink === null || props.sink < 0.3 ? 0 : gap(props.height) - gap(props.height - props.sink * 3)));

// ---- C: the ring closes from the top on both sides, and is whole on the ground ----
const R = computed(() => Math.min(W.value, H.value - FOOT.value + 6) / 2 - 5);
const cx = computed(() => W.value / 2), cy = computed(() => R.value + 5);
const closed = computed(() => (props.landed ? 1 : 1 - Math.sqrt(Math.min(props.height, 1000) / 1000)));
const pt = (deg: number, r: number) => `${n(cx.value + r * Math.sin((deg * Math.PI) / 180))} ${n(cy.value - r * Math.cos((deg * Math.PI) / 180))}`;
const arc = (a: number, b: number, r: number) => `M${pt(a, r)}A${n(r)} ${n(r)} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${pt(b, r)}`;
/** The sink rate against what is easy at this height: a third of the way round is just easy. */
const pace = computed(() => (props.landed || props.sink === null ? 0 : Math.min(1, Math.max(0, props.sink) / easySink(props.height) / 2) * 100));
const url = computed(() => topViewUrl(props.className));
const outline = computed(() => resolveShipOutline(props.className).outline);
const loaded = ref('');
watch(url, (u) => { loaded.value = ''; if (!u) return; const i = new Image(); i.onload = () => (loaded.value = u); i.src = u; }, { immediate: true });
</script>

<template>
  <svg ref="box" class="landing" :class="[`t-${tone}`, { big }]" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="[tone === 'bad' ? 'Too fast' : '', words + unit].filter(Boolean).join('. ') || 'Landing'">
    <template v-if="idea === 'line'">
      <defs>
        <linearGradient :id="`${uid}f`"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset=".25" stop-color="#fff" /></linearGradient>
        <mask :id="`${uid}m`" maskUnits="userSpaceOnUse" x="0" y="0" :width="W" :height="H"><rect :width="W" :height="H" :fill="`url(#${uid}f)`" /></mask>
      </defs>
      <g v-for="m in marks" :key="m"><path :d="`M0 ${n(y(m))}H${n(W - 38)}`" class="grid" /><text :x="W" :y="y(m) + 3.5" class="scale" text-anchor="end">{{ m >= 1000 ? `${m / 1000} km` : `${m} m` }}</text></g>
      <g :mask="`url(#${uid}m)`"><path v-if="area" :d="area" class="area" /><path v-if="track.length > 1" :d="`M${track.join('L')}`" class="track" /></g>
      <path :d="`M0 ${n(G)}H${n(W)}`" class="ground" />
      <template v-if="goal">
        <path :d="`M${n(x0)} ${n(y(height))}L${n(goal.x)} ${n(goal.y)}`" class="ahead" />
        <path v-if="goal.hits" :d="`M${n(Math.min(goal.x, W - 7) - 7)} ${n(G)}h14`" class="spot" />
      </template>
      <g :transform="`translate(${n(x0)} ${n(y(height) - (landed ? 9 : 0))}) rotate(${n(landed ? 0 : tilt)}) scale(${big ? 1.5 : 1.1})`">
        <path d="M-15 -5L-10 -5L-6 -2L4 -4L16 2L8 5L-13 5Z" class="ship" />
        <path d="M-8 5V8M-10.5 8H-5.500M7 5V8M4.500 8H9.500" class="leg" />
      </g>
      <text v-if="tone === 'bad'" :x="Math.min(W - 70, (goal?.x ?? x0) + 14)" :y="(y(height) + G) / 2 + 4" class="alarm">Too fast</text>
      <text v-if="words" :x="word.x" :y="G + (big ? 25 : 19)" class="words" :style="{ textAnchor: word.a as 'end' }">{{ words }}<tspan v-if="unit" class="unit">{{ unit }}</tspan></text>
    </template>

    <template v-else-if="idea === 'gear'">
      <defs><linearGradient :id="`${uid}e`" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="soil" stop-opacity=".34" /><stop offset="1" class="soil" stop-opacity=".04" /></linearGradient></defs>
      <path :d="`M0 ${n(groundY)}H${n(W)}V${n(G + 2)}H0Z`" :fill="`url(#${uid}e)`" class="earth" />
      <path :d="`M0 ${n(groundY)}H${n(W)}`" class="ground" :class="{ on: true }" />
      <g v-if="fall > 1.5" class="fall"><path v-for="i in [-25, -15, 15, 25]" :key="i" :d="`M${n(W / 2 + i * S)} ${n(feetY)}v${n(Math.min(fall, groundY - feetY))}`" /></g>
      <g :transform="`translate(${n(W / 2)} 4) scale(${n(S * 100)}e-2)`">
        <path d="M-92 34L-60 27L-26 24L-17 10L-8 4H8L17 10L26 24L60 27L92 34L60 39L28 43L18 50H-18L-28 43L-60 39Z" class="ship wide" />
        <path d="M-11 11H11L15 20H-15ZM-26 24L-17 34H17L26 24M-60 27V39M60 27V39" class="detail" />
        <circle cx="-43" cy="33" r="5" class="detail" /><circle cx="43" cy="33" r="5" class="detail" />
        <path d="M-32 42L-38 67M32 42L38 67M0 50V67" class="leg" /><path d="M-47 68.500H-31M31 68.500H47M-7 68.500H7" class="pad" />
      </g>
      <text v-if="tone === 'bad'" :x="W - 2" :y="(feetY + groundY) / 2 + 5" text-anchor="end" class="alarm">Too fast</text>
      <text v-if="words" :x="W / 2" :y="H - (big ? 13 : 9)" class="words">{{ words }}<tspan v-if="unit" class="unit">{{ unit }}</tspan></text>
    </template>

    <template v-else>
      <defs><ShipHoloFilter :id="`${uid}h`" /></defs>
      <circle :cx="cx" :cy="cy" :r="R" class="rail" />
      <circle v-if="closed >= 1" :cx="cx" :cy="cy" :r="R" class="close" />
      <template v-else><path :d="arc(0, 180 * closed, R)" class="close" /><path :d="arc(0, -180 * closed, R)" class="close" /></template>
      <path :d="arc(-100, 100, R - 9)" class="rail thin" transform-origin="center" />
      <path v-if="pace > 1" :d="arc(-100, -100 + pace * 2, R - 9)" class="pace" />
      <path :d="`M${pt(0, R - 14)}L${pt(0, R - 5)}`" class="limit" />
      <image v-if="loaded" class="holo" :href="loaded" :x="cx - R * .54" :y="cy - R * .6" :width="R * 1.08" :height="R * 1.08" :transform="`rotate(90 ${cx} ${cy - R * .06})`" :filter="`url(#${uid}h)`"><title>Ship image: Star Citizen © Cloud Imperium Games</title></image>
      <path v-else :d="outline.hull" class="ship" :transform="`translate(${n(cx - R * .6)} ${n(cy - R * .6)}) scale(${n(R * 1.2)}e-2)`" />
      <text v-if="tone === 'bad'" :x="cx" :y="cy + R * .8" text-anchor="middle" class="alarm">Too fast</text>
      <text v-if="words" :x="cx" :y="H - (big ? 9 : 5)" class="words">{{ words }}<tspan v-if="unit" class="unit">{{ unit }}</tspan></text>
    </template>
  </svg>
</template>

<style scoped>
.landing { --c: var(--tl-acc); --t: var(--tl-strong); display: block; width: 100%; height: 100%; overflow: visible; color: var(--c); }
.t-warn { --c: var(--tl-warn); --t: var(--tl-warn); }
.t-bad { --c: var(--tl-bad); --t: var(--tl-bad); }
path:not(.earth), circle { fill: none; }
.landing .area { fill: var(--tl-acc); }
.landing .ship { fill: var(--tl-strong); }
.landing .ship.wide { fill: color-mix(in srgb, var(--tl-acc) 20%, var(--tl-panel)); }
.grid { stroke: var(--tl-line-soft); }
.scale { font-size: 10px; fill: var(--tl-faint); }
.scale, .unit { text-transform: none; }
.area { fill: var(--tl-acc); opacity: 0.12; }
.track { stroke: var(--tl-acc); stroke-width: 2; stroke-linejoin: round; }
.ground { stroke: var(--tl-dim); stroke-width: 1.5; }
.ahead { stroke: var(--c); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 0.1 6.5; }
.spot { stroke: var(--c); stroke-width: 4; }
.ship { fill: var(--tl-strong); stroke: var(--tl-panel); stroke-width: 2.5; paint-order: stroke; }
.ship.wide { fill: color-mix(in srgb, var(--tl-acc) 20%, var(--tl-panel)); stroke: var(--tl-acc-hi); stroke-width: 1.6; stroke-linejoin: round; }
.detail { stroke: var(--tl-acc); stroke-width: 1; opacity: 0.7; }
.leg { stroke: var(--tl-strong); stroke-width: 2; }
.pad { stroke: var(--tl-strong); stroke-width: 3.5; }
.soil { stop-color: var(--c); }
.fall { stroke: var(--c); stroke-width: 2.5; }
.rail { stroke: var(--tl-track); stroke-width: 7; }
.rail.thin { stroke-width: 3; }
.close { stroke: var(--c); stroke-width: 7; }
.pace { stroke: var(--tl-strong); stroke-width: 3; }
.t-warn .pace, .t-bad .pace { stroke: var(--c); }
.limit { stroke: var(--tl-dim); stroke-width: 1.5; }
.words { font-size: 12.5px; font-weight: 700; fill: var(--t); text-anchor: middle; }
.alarm { font-size: 15px; font-weight: 800; fill: var(--tl-bad); paint-order: stroke; stroke: var(--tl-panel); stroke-width: 4px; }
.t-ok .words { fill: var(--tl-ok); font-size: 14px; font-weight: 800; }
.big .words { font-size: 16px; }
.big .alarm { font-size: 20px; }
.big .scale { font-size: 11px; }
</style>
