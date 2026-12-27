<script setup lang="ts">
/**
 * The way down, from the side: the ship you are in on the line of its own height, ahead of it dots to where it meets the
 * ground at the present rate. Across is time (always the same seconds) and up is height (as much as is needed), so
 * steeper always means less time. It never says a number it does not have.
 */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { shipSide } from '../../../shared/telemetry/ship-side';
import { HOLD_MS, landingTone, secondsLeft, type Tone } from '../widgets/landing-view';

const props = defineProps<{
  /** Metres under the gear. */
  height: number;
  /** m/s downwards; null = not known. */
  sink: number | null;
  /** The rate is worked out from the heights, not sent by the game: no colour from it. */
  worked: boolean;
  landed: boolean;
  /** The height the ship stands at is not known yet, or the rate is worked out: the time is only about right. */
  about: boolean;
  /** The game has sent nothing for some seconds: the picture stands still and foretells nothing. */
  quiet: boolean;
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
const n = (v: number) => v.toFixed(1);

const rate = computed(() => (props.quiet ? null : props.sink));
const now = computed(() => landingTone(props.height, rate.value, props.landed, props.worked));
const tone = ref<Tone>(now.value === 'ok' ? 'ok' : 'calm');
let hold: ReturnType<typeof setTimeout> | undefined;
watch(now, (t) => { clearTimeout(hold); if (t === 'warn' || t === 'bad') hold = setTimeout(() => (tone.value = t), HOLD_MS); else tone.value = t; }, { immediate: true });
onBeforeUnmount(() => clearTimeout(hold));
const left = computed(() => (props.landed ? null : secondsLeft(props.height, rate.value)));
const words = computed(() => (props.landed ? 'Landed' : props.quiet ? 'No new data' : left.value === null || left.value > 99 ? '' : `Touchdown in ${props.about ? 'about ' : ''}${Math.max(1, Math.round(left.value))}`));
/** The unit on its own, so it stays a small letter in a theme that writes in capitals. */
const unit = computed(() => (words.value.startsWith('T') ? '\u00a0s' : ''));

/** One size step up in a large panel. */
const big = computed(() => W.value > 380 && H.value > 170);
/** A low, wide panel: a smaller ship, and the alarm beside it, not under it. */
const low = computed(() => H.value < 140);
const G = computed(() => H.value - (big.value ? 38 : 28));
const BACK = 10, AHEAD = 15;
const perS = computed(() => W.value / (BACK + AHEAD));
const x0 = computed(() => BACK * perS.value);
/** A little more room above the lower the ship is, so it also sinks in the drawing. */
const top = computed(() => Math.max(10, 4 * props.height ** 0.9));
const y = (h: number) => G.value - (h / top.value) * (G.value - 6);
const at = computed(() => y(props.height));
const track = computed(() => [...props.past.filter(([ago]) => ago > 0.5 && ago <= BACK + 1.5), [0, props.height] as [number, number]].map(([ago, h]) => `${n(x0.value - ago * perS.value)} ${n(y(h))}`));
const area = computed(() => (track.value.length > 1 ? `M${track.value[0].split(' ')[0]} ${n(G.value)}L${track.value.join('L')}L${n(x0.value)} ${n(G.value)}Z` : ''));
/** Where it meets the ground, or where the drawing ends. */
const goal = computed(() => {
  if (left.value === null) return null;
  const t = Math.min(left.value, AHEAD);
  return { x: x0.value + t * perS.value, y: y(props.height - (rate.value ?? 0) * t), hits: left.value <= AHEAD };
});
const marks = computed(() => {
  const step = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => top.value / s <= 3.2) ?? 10_000;
  return Array.from({ length: Math.floor(top.value / step) }, (_, i) => (i + 1) * step).filter((h) => y(h) > 12);
});
/** The words stand under the spot; near the right edge they end at the edge, however wide the letters are. */
const word = computed(() => { const x = goal.value?.x ?? x0.value; return x > W.value * 0.65 ? { x: W.value, a: 'end' as const } : { x, a: 'middle' as const }; });

// ---- the ship: its feet stand on the line. Long ships by their length, tall ones by their height ----
const side = computed(() => shipSide(props.className));
const loaded = ref('');
watch(() => side.value?.url ?? '', (u) => { loaded.value = ''; if (!u) return; const i = new Image(); i.onload = () => side.value?.url === u && (loaded.value = u); i.src = u; }, { immediate: true });
const LEG = computed(() => (big.value ? 7 : 5));
const ship = computed(() => {
  const s = side.value;
  if (!s || loaded.value !== s.url) return null;
  const k = Math.min((big.value ? 170 : 114) / s.w, (big.value ? 88 : low.value ? 32 : 60) / s.h);
  const w = s.w * k, h = s.h * k, leg = s.feet.length ? LEG.value : 0;
  return { url: s.url, w, h, leg, feet: s.feet.map((f) => ({ x: (f.x - 0.5) * w, up: leg + f.up * h })) };
});
/** The nose follows the way down, gently. */
const tilt = computed(() => (props.landed || !goal.value ? 0 : Math.min(12, (Math.atan2(goal.value.y - at.value, goal.value.x - x0.value) * 180) / Math.PI / 4)));
/** The alarm stands beside the dots, under the ship's nose. */
const note = computed(() => {
  const t = tone.value === 'bad' ? 'Too fast' : tone.value === 'warn' ? 'Slow down' : '';
  if (!t) return null;
  const w = big.value ? 108 : 82, h = big.value ? 28 : 21;
  return { t, w, h, x: Math.min(W.value - w, Math.max((goal.value?.x ?? 0) + 12, x0.value + (low.value ? 72 : 34))), y: G.value - h - 9 };
});
</script>

<template>
  <svg ref="box" class="landing" :class="[`t-${tone}`, { big, quiet }]" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="[note?.t ?? '', words + unit].filter(Boolean).join('. ') || 'Landing'">
    <defs>
      <linearGradient :id="`${uid}f`"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset=".25" stop-color="#fff" /></linearGradient>
      <mask :id="`${uid}m`" maskUnits="userSpaceOnUse" x="0" y="0" :width="W" :height="H"><rect :width="W" :height="H" :fill="`url(#${uid}f)`" /></mask>
      <!-- the grey picture in the theme's colours: dark parts the accent, light parts nearly white, a rim of panel around it -->
      <filter :id="`${uid}s`" x="-6%" y="-12%" width="112%" height="124%" color-interpolation-filters="sRGB">
        <feMorphology in="SourceAlpha" operator="dilate" radius="1.6" result="fat" /><feFlood class="f-rim" /><feComposite in2="fat" operator="in" result="rim" />
        <feFlood class="f-low" /><feComposite in2="SourceAlpha" operator="in" result="low" />
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  .75 .75 .75 0 -1.05" result="lightA" />
        <feFlood class="f-high" /><feComposite in2="lightA" operator="in" /><feComposite in2="SourceAlpha" operator="in" result="high" />
        <feMerge><feMergeNode in="rim" /><feMergeNode in="low" /><feMergeNode in="high" /></feMerge>
      </filter>
    </defs>
    <g v-for="m in marks" :key="m"><path :d="`M0 ${n(y(m))}H${n(W - 38)}`" class="grid" /><text :x="W" :y="y(m) + 3.5" class="scale" text-anchor="end">{{ m >= 1000 ? `${m / 1000} km` : `${m} m` }}</text></g>
    <g :mask="`url(#${uid}m)`"><path v-if="area" :d="area" class="area" /><path v-if="track.length > 1" :d="`M${track.join('L')}`" class="track" /></g>
    <path :d="`M0 ${n(G)}H${n(W)}`" class="ground" />
    <template v-if="goal">
      <path :d="`M${n(x0)} ${n(at)}L${n(goal.x)} ${n(goal.y)}`" class="ahead" />
      <path v-if="goal.hits" :d="`M${n(Math.min(goal.x, W - 7) - 7)} ${n(G)}h14`" class="spot" />
    </template>
    <g :transform="`translate(${n(x0)} ${n(at)}) rotate(${n(tilt)})`">
      <template v-if="ship">
        <image :href="ship.url" :x="-ship.w / 2" :y="-ship.h - ship.leg" :width="ship.w" :height="ship.h" :filter="`url(#${uid}s)`"><title>Ship image: Star Citizen © Cloud Imperium Games</title></image>
        <!-- over the picture: its dark rim would cut the legs off from the hull -->
        <path v-for="f in ship.feet" :key="f.x" :d="`M${n(f.x)} ${n(-f.up - 2)}V-1`" class="leg" />
        <path v-for="f in ship.feet" :key="`p${f.x}`" :d="`M${n(f.x - LEG * 0.8)} -1h${n(LEG * 1.6)}`" class="pad" />
      </template>
      <!-- no picture of this ship: a plain mark, never another ship -->
      <path v-else d="M-9 -14H9L0 -1Z" class="mark" />
    </g>
    <g v-if="note" :transform="`translate(${n(note.x)} ${n(note.y)})`">
      <rect v-if="tone === 'bad'" :width="note.w" :height="note.h" class="block" />
      <text :x="note.w / 2" :y="note.h / 2" class="note">{{ note.t }}</text>
    </g>
    <text v-if="words" :x="word.x" :y="G + (big ? 25 : 19)" class="words" :style="{ textAnchor: word.a }">{{ words }}<tspan v-if="unit" class="unit">{{ unit }}</tspan></text>
  </svg>
</template>

<style scoped>
.landing { --c: var(--tl-acc); --t: var(--tl-strong); display: block; width: 100%; height: 100%; overflow: visible; }
.t-warn { --c: var(--tl-warn); --t: var(--tl-warn); }
.t-bad { --c: var(--tl-bad); --t: var(--tl-bad); }
.t-ok { --t: var(--tl-ok); }
.quiet { --t: var(--tl-faint); }
.quiet .track, .quiet .leg, .quiet .pad { opacity: 0.45; }
.grid { stroke: var(--tl-line-soft); }
.scale { font-size: 10px; fill: var(--tl-faint); }
.scale, .unit { text-transform: none; }
.area { fill: var(--tl-acc); opacity: 0.12; }
.track { fill: none; stroke: var(--tl-acc); stroke-width: 2; stroke-linejoin: round; }
.ground { stroke: var(--tl-dim); stroke-width: 1.5; }
.ahead { stroke: var(--c); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 0.1 6.5; }
.spot { stroke: var(--c); stroke-width: 4; }
.f-rim { flood-color: var(--tl-panel); }
.f-low { flood-color: color-mix(in srgb, var(--tl-acc) 62%, var(--tl-panel)); }
.f-high { flood-color: color-mix(in srgb, var(--tl-acc) 14%, var(--tl-strong)); }
.quiet .f-low { flood-color: color-mix(in srgb, var(--tl-faint) 35%, var(--tl-panel)); }
.quiet .f-high { flood-color: color-mix(in srgb, var(--tl-faint) 70%, var(--tl-panel)); }
.leg { stroke: var(--tl-dim); stroke-width: 1.6; }
.pad { stroke: var(--tl-strong); stroke-width: 2; }
.mark { fill: var(--tl-strong); stroke: var(--tl-panel); stroke-width: 3; paint-order: stroke; }
.words { font-size: 12.5px; font-weight: 700; fill: var(--t); }
.t-ok .words { font-size: 14px; font-weight: 800; }
.block { fill: var(--tl-bad); }
.note { font-size: 13px; font-weight: 800; text-anchor: middle; dominant-baseline: central; fill: var(--tl-warn); }
.t-bad .note { fill: var(--tl-on-bad); }
.big .words { font-size: 16px; }
.big .note { font-size: 17px; }
.big .scale { font-size: 11px; }
</style>
