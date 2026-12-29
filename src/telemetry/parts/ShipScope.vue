<script setup lang="ts">
/**
 * Top-down ship scope (port of the website's ShipScope): the ship as a hologram in a circle, its shield
 * faces as ring segments around it, and a compass bezel around that.
 *
 *  - Ship: the FleetYards top view of the actual model, nose up, through an SVG filter in the theme's
 *    accent. Until the picture has loaded, or without internet, a generic outline of the size class.
 *  - Shields: one arc per face, clockwise from the nose (order assumed until verified in game). A live
 *    face is always full length; its colour shows the level. A face at 0 is a gap. One face = a bubble.
 *  - Compass: the ship stays nose-up and the bezel turns, always the short way round. The letters stay
 *    upright. No heading (space, on foot, a jump): only the ticks, which do not turn, and no letters or triangles that
 *    would claim a north. When it comes back the letters fade in where they belong.
 *  - Hull: the hologram turns red when integrity is critical.
 *
 * A maker's theme may have a dial of its own (shared/themes/dials.ts): other sides, scale and frame, the same data.
 *
 * Three stacked layers, so the heading (which changes all the time) never repaints the filtered ship.
 * Levels are 0..100, null = no data. `compact` is the small card version.
 */
import { computed, ref, useId, watch } from 'vue';
import ShipHoloFilter from '../../components/ship-holo/ShipHoloFilter.vue';
import { resolveShipOutline } from '../../../shared/telemetry/ship-outline';
import { faceLabel, shieldFaceColor } from '../../../shared/telemetry/live-model';
import { dialOf, FADE, holding, LOST, painted } from '../../../shared/themes/dials';
import { themeId } from './theme-id';
import type { ShieldState } from '../../../shared/telemetry/situation';
import { noPicture, topViewUrl } from '../../../shared/overlay/overlay-format';

const FLEETYARDS_ATTRIBUTION = 'Ship image: Star Citizen © Cloud Imperium Games';

const props = withDefaults(
  defineProps<{
    className?: string | null;
    name?: string | null;
    typeHint?: string | null;
    hull: number | null;
    shields: number | null;
    faces?: number[];
    /** Why a side is at zero, if known: shot down or switched off. Without it only the zero is shown. */
    faceStates?: ShieldState[];
    /** Heading in degrees (0 = north, clockwise). null = not reported. */
    heading?: number | null;
    /** Small card version. */
    compact?: boolean;
  }>(),
  { className: null, name: null, typeHint: null, faces: () => [], faceStates: () => [], heading: null, compact: false },
);
const uid = useId();
const ids = { holo: `sc-holo-${uid}`, clip: `sc-clip-${uid}`, bg: `sc-bg-${uid}`, down: `sc-down-${uid}`, fade: `sc-fade-${uid}`, lost: `sc-lost-${uid}` };

const C = 100;
const RING_R = 84;
const GAP_DEG = 5;

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const hullPct = computed(() => (props.hull === null ? null : clamp(props.hull)));
const shieldPct = computed(() => (props.shields === null ? null : clamp(props.shields)));
/** Faces to draw: the reported faces, or the overall level as one bubble when none are reported. */
const faceList = computed(() => {
  const f = (props.faces ?? []).map(clamp);
  if (f.length) return f;
  return shieldPct.value === null ? [] : [shieldPct.value];
});

/** Theme accent when healthy, amber, orange, then alert red as the face empties. */
const faceColor = shieldFaceColor;

const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: C + r * Math.sin(a), y: C - r * Math.cos(a) };
};
const arc = (from: number, to: number, r: number) => {
  const a = pt(from, r);
  const b = pt(to, r);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
};

const dial = computed(() => dialOf(themeId.value));
/** A dial whose letters run inside its sides. */
const lettersTop = computed(() => (dial.value?.letters ? `calc(${((117 - dial.value.letters) / 2.34).toFixed(2)}cqw - 1em)` : undefined));
const shipSide = computed(() => 124 * (dial.value?.ship ?? 1));

const segments = computed(() => {
  const n = faceList.value.length;
  const span = n ? 360 / n : 0;
  return faceList.value.map((level, i) => {
    const centre = i * span;
    const lp = dial.value?.at(i, n) ?? pt(centre, 73.5);
    return {
      i,
      level,
      label: faceLabel(n, i),
      color: faceColor(level),
      // n === 1 is drawn as a full circle instead of an arc.
      d: n > 1 && level > 0 ? arc(centre - span / 2 + GAP_DEG / 2, centre + span / 2 - GAP_DEG / 2, RING_R) : null,
      holds: holding(themeId.value, i, n, level),
      lines: dial.value?.side(i, n, level) ?? null,
      lx: lp.x,
      ly: lp.y,
    };
  });
});
const bubble = computed(() => (faceList.value.length === 1 ? segments.value[0] : null));
const WORD: Partial<Record<ShieldState, string>> = { down: 'DOWN', off: 'OFF' };
const showFaceLabels = computed(() => !props.compact && (faceList.value.length === 2 || faceList.value.length === 4));

// --- compass ---------------------------------------------------------------------
const hasHeading = computed(() => typeof props.heading === 'number' && Number.isFinite(props.heading));
const headingDeg = computed(() => (hasHeading.value ? ((Math.round(props.heading as number) % 360) + 360) % 360 : null));
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const headingText = computed(() => (headingDeg.value === null ? '' : `${headingDeg.value}° ${POINTS[Math.round(headingDeg.value / 45) % 8]}`));

/**
 * Bezel rotation in degrees. It moves with the data, five times a second, and has no CSS transition on
 * purpose: one that runs all the time makes the window redraw at the monitor's full rate (144 a second).
 */
const rot = ref(hasHeading.value ? -(props.heading as number) : 0);
watch(
  () => props.heading,
  (h, before) => {
    if (typeof h !== 'number' || !Number.isFinite(h)) return;
    // back after none: there at once, not turned round from where it was left
    if (typeof before !== 'number') rot.value = -h;
    else rot.value += ((((-h - rot.value) % 360) + 540) % 360) - 180;
  },
);

const CARDINALS = ['N', 'E', 'S', 'W'];
const chevrons = CARDINALS.map((l, i) => {
  const tip = pt(i * 90, 92.4);
  const a = pt(i * 90 - 2.1, 88.2);
  const b = pt(i * 90 + 2.1, 88.2);
  return { l, d: `M ${tip.x.toFixed(2)} ${tip.y.toFixed(2)} L ${a.x.toFixed(2)} ${a.y.toFixed(2)} L ${b.x.toFixed(2)} ${b.y.toFixed(2)} Z` };
});
/** Longer ticks every 30 degrees (the cardinal points carry a chevron instead). */
const majorTicks = [30, 60, 120, 150, 210, 240, 300, 330]
  .map((deg) => {
    const a = pt(deg, 91);
    const b = pt(deg, 97.5);
    return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} L ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  })
  .join(' ');

// --- ship ------------------------------------------------------------------------
const resolved = computed(() => resolveShipOutline(props.className, props.typeHint, props.name));
const outline = computed(() => resolved.value.outline);
// The outline shows until the picture has really loaded (slow line) and stays when it cannot (offline).
const url = computed(() => topViewUrl(props.className));
const loaded = ref<string | null>(null);
watch(
  url,
  (u) => {
    loaded.value = null;
    if (!u) return;
    const img = new Image();
    img.onload = () => url.value === u && (loaded.value = u);
    img.onerror = () => noPicture(u);
    img.src = u;
  },
  { immediate: true },
);
const image = computed(() => loaded.value);

const critical = computed(() => hullPct.value !== null && hullPct.value < 30);

const fmtPct = (p: number | null) => (p === null ? 'no data' : `${Math.round(p)}%`);
const ariaLabel = computed(() => {
  const faces = faceList.value.length > 1 ? ` (${segments.value.map((s) => `${s.label} ${s.level > 0 ? `${Math.round(s.level)}%` : (WORD[props.faceStates[s.i]] ?? '0%').toLowerCase()}`).join(', ')})` : '';
  const hdg = headingText.value ? `, heading ${headingText.value}` : '';
  return `${props.name || 'Vehicle'}: hull ${fmtPct(hullPct.value)}, shields ${shieldPct.value === 0 ? (WORD[props.faceStates[0]] ?? '0%').toLowerCase() : fmtPct(shieldPct.value)}${faces}${hdg}`;
});
</script>

<template>
  <span class="scope" :class="{ compact, critical, own: dial, under: dial?.under }" role="img" :aria-label="ariaLabel">
    <!-- 1. Still layer: face, grid and the ship. The hologram filter is the costly part, so it is only
            painted when the ship, its hull state or the theme changes. -->
    <!-- 0. Sides that lie under the ship: a layer of their own, so a shield change doesn't repaint the drawing over it. -->
    <svg v-if="dial?.under" class="layer" data-own viewBox="-17 -17 234 234">
        <g v-for="s in segments" :key="s.i" class="side" :class="{ empty: s.level <= 0, down: faceStates[s.i] === 'down' }" :style="s.level > 0 ? { color: s.color } : undefined">
          <template v-for="(l, k) in s.lines ?? []" :key="k">
            <radialGradient v-if="l.fade" :id="`${ids.fade}-${s.i}`" gradientUnits="userSpaceOnUse" :cx="C" :cy="C" :r="l.fade"><stop v-for="[o, a] in FADE" :key="o" :offset="o" stop-color="currentColor" :stop-opacity="a" /></radialGradient>
            <path :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="painted(l, `${ids.fade}-${s.i}`, compact ? 2 : 1)" />
          </template>
        </g>
    </svg>
    <svg class="layer still" viewBox="-17 -17 234 234">
      <defs>
        <ShipHoloFilter :id="ids.holo" :fine="dial?.fine" :glow="dial?.glow" :solid="dial?.under" />
        <clipPath :id="ids.clip"><circle :cx="C" :cy="C" r="76" /></clipPath>
        <radialGradient :id="ids.bg">
          <stop offset="0" class="bg-stop" stop-opacity="0.14" />
          <stop offset="1" class="bg-stop" stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle :cx="C" :cy="C" r="98.5" class="bezel" />
      <template v-if="!compact">
        <circle :cx="C" :cy="C" r="76" :fill="`url(#${ids.bg})`" class="inner" />
        <circle :cx="C" :cy="C" r="52" class="grid" />
        <circle :cx="C" :cy="C" r="27" class="grid" />
      </template>
      <path v-for="(l, i) in dial?.still ?? []" :key="i" :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="{ strokeWidth: l.w, opacity: l.o, strokeLinecap: l.round ? 'round' : undefined }" />
      <g v-if="className || name" :clip-path="`url(#${ids.clip})`">
        <image v-if="image" :href="image" :x="C - shipSide / 2" :y="C - shipSide / 2" :width="shipSide" :height="shipSide" preserveAspectRatio="xMidYMid meet" transform="rotate(90 100 100)" :filter="`url(#${ids.holo})`">
          <title>{{ FLEETYARDS_ATTRIBUTION }}</title>
        </image>
        <g v-else :transform="`translate(${C - shipSide / 2} ${C - shipSide / 2}) scale(${shipSide / 100})`">
          <path :d="outline.hull" class="o-fill" />
          <path v-for="(d, i) in outline.details ?? []" :key="i" :d="d" class="o-detail" />
          <path :d="outline.hull" class="o-edge" />
        </g>
      </g>
      </svg>

    <!-- 2. Compass: one composited layer turned by CSS, so a heading change repaints nothing. -->
    <svg v-if="!compact" class="layer compass" viewBox="-17 -17 234 234" :style="{ transform: `rotate(${rot}deg)` }">
      <path v-for="(l, i) in dial?.turn ?? []" :key="i" :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="{ strokeWidth: l.w, opacity: l.o, strokeLinecap: l.round ? 'round' : undefined }" />
      <circle :cx="C" :cy="C" r="94.5" class="ticks" />
      <path :d="majorTicks" class="tick-major" />
      <path v-for="c in hasHeading ? chevrons : []" :key="c.l" :d="c.d" class="chevron" :class="{ north: c.l === 'N' }" />
    </svg>
    <!-- A line broken by the letters is painted where it stands, not turned as a picture: that would fray it. Without a heading the
         gaps stand square again, not where the letters were last. -->
    <svg v-if="dial?.ring && !compact" class="layer" data-own viewBox="-17 -17 234 234"><circle :cx="C" :cy="C" :r="dial.ring" class="dl acc2" pathLength="360" stroke-dasharray="75 15" :stroke-dashoffset="(hasHeading ? -rot : 0) - 7.5" stroke-width="1.2" /></svg>
    <span v-for="(l, i) in hasHeading ? CARDINALS : []" :key="l" class="arm" :style="{ transform: `rotate(${rot + i * 90}deg)` }">
      <b :class="{ north: l === 'N' }" :style="{ transform: `rotate(${-rot - i * 90}deg)`, top: lettersTop }">{{ l }}</b>
    </span>

    <!-- 3. Nose mark, shield ring and read-outs. -->
    <svg class="layer" viewBox="-17 -17 234 234">
      <path v-if="hasHeading && !dial" d="M100 10.6 L95.6 2.4 H104.4 Z" class="lubber" />
      <template v-if="dial && !dial.under">
        <g v-for="s in segments" :key="s.i" class="side" :class="{ empty: s.level <= 0, down: faceStates[s.i] === 'down' }" :style="s.level > 0 ? { color: s.color } : undefined">
          <path v-for="(l, k) in s.lines ?? []" :key="k" :d="l.d" :class="[l.w ? 'dl' : 'df', l.ink]" :style="{ strokeWidth: l.w, opacity: l.o, strokeLinecap: l.round ? 'round' : undefined }" fill-rule="evenodd" />
        </g>
      </template>
      <path v-if="dial && hasHeading" d="M100 10.6 L95.6 2.4 H104.4 Z" class="lubber" />
      <template v-if="!dial">
        <circle v-if="bubble && bubble.level > 0" :cx="C" :cy="C" :r="RING_R" class="face" :style="{ stroke: bubble.color }" />
        <template v-for="s in segments" :key="s.i">
          <path v-if="s.d" :d="s.d" class="face" :style="{ stroke: s.color, opacity: s.holds ? LOST : undefined }" />
          <template v-if="s.d && s.holds">
            <clipPath :id="`${ids.lost}-${s.i}`"><path :d="s.holds" /></clipPath>
            <g :clip-path="`url(#${ids.lost}-${s.i})`"><path :d="s.d" class="face" :style="{ stroke: s.color }" /></g>
          </template>
        </template>
      </template>
      <!-- in a theme DOWN stands on a solid box, as wide as the word in that theme's letters -->
      <defs v-if="themeId">
        <filter :id="ids.down" x="-9%" y="0" width="118%" height="100%" color-interpolation-filters="sRGB">
          <feFlood class="f-down" /><feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <g v-if="showFaceLabels" class="labels" :class="{ four: segments.length === 4 }">
        <template v-if="dial?.words && segments.length === 4"><text v-for="s in segments.slice(1)" :key="`w${s.i}`" :x="s.lx" :y="s.ly - 6.4" class="word">{{ s.label.toUpperCase() }}</text></template>
        <text v-for="s in segments" :key="s.i" :x="s.lx" :y="s.ly + 2.2" :class="[`at${s.i}`, { zero: s.level <= 0, down: faceStates[s.i] === 'down' }]" :style="s.level > 0 ? { fill: s.color } : undefined" :filter="themeId && s.level <= 0 && faceStates[s.i] === 'down' ? `url(#${ids.down})` : undefined"><tspan v-if="dial?.words && s.i === 0 && segments.length === 4" class="word">{{ s.level > 0 ? 'FRONT ' : '' }}</tspan>{{ s.level > 0 ? Math.round(s.level) : (WORD[faceStates[s.i]] ?? '0') }}</text>
      </g>
      <g v-if="!compact && headingText" class="hdg">
        <text x="-15" y="-8.5" class="hdg-k">HDG</text>
        <text x="-15" y="3" class="hdg-v">{{ headingText }}</text>
      </g>
    </svg>
  </span>
</template>

<style scoped>
/* once, as they appear: an animation that runs all the time makes the window redraw at the monitor's full rate */
.arm b, .chevron, .lubber, .hdg { animation: heading-in 0.4s ease-out; }
@keyframes heading-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .arm b, .chevron, .lubber, .hdg { animation: none; } }
.scope { --holo: var(--tl-acc); --holo-hi: color-mix(in srgb, var(--tl-acc) 45%, #fff); position: relative; display: block; width: 100%; aspect-ratio: 1 / 1; color: var(--holo); container-type: inline-size; }
.scope.critical { --holo: var(--tl-bad); --holo-hi: color-mix(in srgb, var(--tl-bad) 50%, #fff); }
.layer { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
.still { will-change: transform; }
.compass { will-change: transform; }

.bezel { fill: var(--tl-bg); stroke: var(--tl-line); stroke-width: 1; }
.ticks { fill: none; stroke: color-mix(in srgb, var(--tl-strong) 22%, transparent); stroke-width: 3; stroke-dasharray: 0.7 7.547; }
.tick-major { fill: none; stroke: color-mix(in srgb, var(--tl-strong) 36%, transparent); stroke-width: 0.9; }
.inner { stroke: var(--tl-line-soft); stroke-width: 0.6; }
.bg-stop { stop-color: currentColor; }
.grid { fill: none; stroke: var(--tl-line); stroke-width: 0.6; stroke-dasharray: 1 4; }
.chevron { fill: color-mix(in srgb, var(--tl-strong) 50%, transparent); }
.chevron.north { fill: var(--tl-acc); }
.lubber { fill: var(--tl-strong); stroke: var(--tl-bg); stroke-width: 1.4; paint-order: stroke; }

/* Compass letters: each sits on an arm turned about the centre and is turned back to stay upright. */
.arm { position: absolute; left: 50%; top: 0; width: 0; height: 100%; will-change: transform; pointer-events: none; }
.arm b { position: absolute; left: -1em; top: 0.1cqw; width: 2em; height: 2em; display: grid; place-items: center; font-size: max(10px, 4.2cqw); line-height: 1; font-weight: 800; color: var(--tl-dim); }
.arm b.north { color: var(--tl-strong); }
.compact .arm b { font-size: min(7cqw, 14px); top: -1cqw; }
/* too small to read */
@container (max-width: 89px) { .arm { display: none; } }
@container (max-width: 139px) { .compact .arm { display: none; } }

.hdg-k { font-size: 6.6px; font-weight: 800; letter-spacing: 0.14em; fill: var(--tl-faint); }
.hdg-v { font-size: 9.8px; font-weight: 700; fill: var(--tl-strong); font-variant-numeric: tabular-nums; }
/* too small to read: the flight widget has the number */
@container (max-width: 250px) { .hdg { display: none; } }

.face { fill: none; stroke-width: 6; stroke-linecap: butt; }
.compact .face { stroke-width: 9; }
.compact .bezel { stroke-width: 1.6; }

/* a maker's own dial */
.dl { fill: none; stroke-linejoin: round; }
.dl.side { stroke: currentColor; } .df.side { fill: currentColor; }
.dl.line { stroke: var(--th-line, var(--tl-line)); } .dl.soft { stroke: var(--th-line-soft, var(--tl-line-soft)); } .dl.acc { stroke: var(--tl-acc); } .dl.acc2 { stroke: var(--th-acc2, var(--tl-acc)); } .dl.data { stroke: var(--th-data, var(--tl-acc)); }
.dl.ground { stroke: var(--tl-bg); } .df.ground { fill: var(--tl-bg); } .df.data { fill: var(--th-data, var(--tl-acc)); } .df.line { fill: var(--th-line, var(--tl-line)); } .df.soft { fill: var(--th-line-soft, var(--tl-line-soft)); } .df.acc { fill: var(--tl-acc); } .df.acc2 { fill: var(--th-acc2, var(--tl-acc)); }
g.side.empty { color: var(--tl-faint); } .under g.side.empty:not(.down) { opacity: 0.55; } g.side.down { color: var(--tl-bad); }

.o-fill { fill: currentColor; fill-opacity: 0.14; }
.o-detail { fill: none; stroke: currentColor; stroke-opacity: 0.55; stroke-width: 0.7; stroke-linecap: round; stroke-linejoin: round; }
.o-edge { fill: none; stroke: currentColor; stroke-width: 1.1; stroke-linejoin: round; }
.labels text { font-size: 6.6px; font-weight: 700; letter-spacing: 0.04em; text-anchor: middle; font-variant-numeric: tabular-nums; paint-order: stroke; stroke: var(--tl-bg); stroke-width: 2.2px; stroke-linejoin: round; }
.labels text.zero { fill: var(--tl-faint); }
.labels text.down { fill: var(--tl-bad); }
.f-down { flood-color: var(--th-alarm, var(--tl-bad)); }
/* smaller dial: larger figures, moved in from the ring */
@container (max-width: 250px) {
  .labels text { font-size: 12px; letter-spacing: 0; stroke-width: 6px; }
  .labels .at0 { transform: translateY(5px); }
  .four .at1 { transform: translateX(-5px); }
  .four .at3 { transform: translateX(5px); }
}
@container (max-width: 190px) { .labels text { font-size: 14px; } }
/* DOWN beside a flank may reach a little over the edge on a small dial */
.own .layer:last-of-type { overflow: visible; }
/* the numbers of a dial of its own already stand clear of its sides */
.own .labels text { transform: none !important; }
@container (max-width: 250px) { .own .labels text { font-size: 11.5px; stroke-width: 4px; translate: 0 1.8px; } }
.labels .word { font-size: 5.6px; font-weight: 600; fill: var(--tl-text); text-decoration: none; stroke-width: 1.2px; }
@container (max-width: 300px) { .labels .word { display: none; } }
@container (max-width: 120px) { .labels { display: none; } }
</style>
