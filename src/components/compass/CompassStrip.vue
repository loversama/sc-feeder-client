<script setup lang="ts">
import { computed } from 'vue';
import { cardinal, headingText, inSpace, markerFar, place, ticks, VIEW_DEG, type CompassState } from '../../../shared/location/compass';
import { wrap180 } from '../../../shared/location/geo';

const props = defineProps<{ state: CompassState }>();
const space = computed(() => inSpace(props.state.strip));
/** Where the star is seen, 0 = left edge; null when it is not in view. */
const sun = computed(() => {
  const s = space.value && props.state.sun;
  if (!s) return null;
  const d = wrap180(s.bearing - props.state.heading);
  return Math.abs(d) <= VIEW_DEG / 2 ? 0.5 + d / VIEW_DEG : null;
});
const marks = computed(() => {
  const list = ticks(props.state.heading, VIEW_DEG, space.value ? (props.state.scale ?? 1) : undefined);
  // the sun stands for the 0 beside it
  return sun.value === null ? list : list.map((t) => (t.deg === 0 && Math.abs(t.x - sun.value!) * VIEW_DEG < 9 ? { ...t, label: '' } : t));
});
// with no direction there is nowhere on the strip to put anybody: they are in the list
const placed = computed(() => (props.state.strip === 'none' ? [] : place(props.state.heading, props.state.markers)));
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
</script>

<template>
  <div class="compass" :class="[state.strip, { held: state.held, open: space }]">
    <!-- the other scale fades in: a strip never jumps from one to the other -->
    <div :key="space ? state.strip : 'ground'" class="tape">
      <div v-for="t in marks" :key="`${t.deg}:${state.scale}`" class="tick" :class="{ major: t.major, named: !!t.label }" :style="{ left: pct(t.x) }">
        <i />
        <span v-if="t.label">{{ t.label }}</span>
      </div>
      <svg v-if="sun !== null" class="sun" viewBox="-8 -8 16 16" :style="{ left: pct(sun) }">
        <circle r="3.2" />
        <path d="M0-7.4V-5M0 5V7.4M-7.4 0H-5M5 0H7.4M-5.2-5.2L-3.6-3.6M3.6 3.6L5.2 5.2M-5.2 5.2L-3.6 3.6M3.6-3.6L5.2-5.2" />
      </svg>
      <div class="needle" />
    </div>
    <div v-if="state.strip === 'nose' || state.strip === 'space'" class="heading">{{ headingText(state.heading) }}</div>
    <!-- the way of movement, not where anybody looks: an estimate -->
    <div v-else-if="state.strip === 'course'" class="heading estimate">Course ~{{ headingText(state.heading) }}</div>
    <div v-else-if="state.strip === 'walked'" class="heading">
      <template v-if="state.ship">Ship faced {{ cardinal(state.heading) }}</template>
      <template v-else><svg class="walker" viewBox="0 0 12 14"><circle cx="7" cy="2" r="1.7" /><path d="M7 4.5L5.5 8.5l2 2V13.5M5.5 8.5L3.5 13M6.5 5.5L3.5 7v2M7 5.5l1.5 2 2 1" /></svg>Walking {{ cardinal(state.heading) }}</template>
    </div>
    <div v-if="state.more && state.strip !== 'none'" class="rest">+{{ state.more }}</div>
    <!-- almost at a gate: how far, and nothing about where -->
    <div v-if="state.here?.length && state.strip !== 'none'" class="here">
      <span v-for="h in state.here" :key="h.key"><b class="sign" :class="h.kind" /><span class="name">{{ h.label }}</span> <span class="far">{{ markerFar({ ...h, bearing: 0, approx: true }) }}</span></span>
    </div>
    <!-- a mark that changes sides is a new one: it must not slide across the strip -->
    <template v-for="m in placed" :key="`${m.key}:${m.off}`">
      <b class="pin" :class="[m.kind, { left: m.off < 0, right: m.off > 0, stale: m.stale }]" :style="{ left: pct(m.x) }" />
      <div v-if="m.row >= 0" class="words" :class="[m.kind, { stale: m.stale }]" :style="{ top: `${63 + m.row * 17}px`, left: pct(m.x), transform: `translateX(-${pct(m.x)})` }">
        <span class="name">{{ m.name }}</span>
        <span class="far">{{ m.text }}</span>
      </div>
    </template>
  </div>
</template>

<style>
/* our own font file, also in this small window (it loads no app styles) */
@font-face { font-family: 'Compass Inter'; src: url('../../telemetry/fonts/inter-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; font-display: block; }
</style>

<style scoped>
/* the last direction, not the present one: plainly dimmed, no degrees, no arrows to what is out of view */
.compass.held {
  opacity: 0.4;
}
.held .heading,
.held .pin.left,
.held .pin.right {
  display: none;
}
.compass {
  position: relative;
  width: 100%;
  height: 116px;
  font-family: 'Compass Inter', 'Segoe UI', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  color: #ececf1;
  user-select: none;
}
.tape {
  position: relative;
  height: 30px;
  overflow: hidden;
  background: rgba(11, 11, 14, 0.97);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-top: 2px solid var(--th-acc, rgb(132, 132, 252));
  /* the ends fade, so a letter does not pop in or out at the edge */
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
}
.tick {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  line-height: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.tick i {
  width: 1px;
  height: 5px;
  background: rgba(255, 255, 255, 0.3);
}
.tick.named i {
  height: 8px;
  background: rgba(255, 255, 255, 0.55);
}
.tick span {
  margin-top: 6px;
  font-size: 10px;
  color: #a1a1ae;
}
.tick.major span {
  font-size: 12px;
  font-weight: 700;
  color: #ececf1;
}
.needle {
  position: absolute;
  top: 0;
  left: 50%;
  width: 2px;
  height: 11px;
  margin-left: -1px;
  background: var(--th-acc, rgb(132, 132, 252));
}
.heading {
  position: absolute;
  top: 29px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 7px 2px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  background: rgba(11, 11, 14, 0.92);
  border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 55%, transparent);
  border-top: 0;
}
.pin {
  position: absolute;
  top: 52px;
  width: 7px;
  height: 7px;
  margin-left: -3.5px;
  transform: rotate(45deg);
  background: #4ade80;
  box-shadow: 0 0 0 1px #000;
}
.pin.place {
  background: #a1a1ae;
}
/* out of view: an arrow at the edge it is nearer to */
.pin.left,
.pin.right {
  width: 6px;
  height: 6px;
  background: transparent;
  box-shadow: none;
  border: solid #4ade80;
  border-width: 0 0 2px 2px;
  margin-left: 2px;
}
.pin.right {
  border-width: 2px 2px 0 0;
  margin-left: -8px;
}
.pin.place.left,
.pin.place.right {
  border-color: #a1a1ae;
}
/* org members, and whoever has not been heard from for a while */
.pin.org {
  background: #60a5fa;
}
.pin.org.left,
.pin.org.right {
  background: transparent;
  border-color: #60a5fa;
}
.pin.stale {
  background: #8b8b96;
}
.pin.stale.left,
.pin.stale.right {
  background: transparent;
  border-color: #8b8b96;
}
/* a mission goal: an amber point down, its own shape beside the diamonds */
.pin.mission {
  width: 10px;
  height: 9px;
  margin-left: -5px;
  transform: none;
  background: #fbbf24;
  box-shadow: none;
  clip-path: polygon(0 0, 100% 0, 50% 100%);
  filter: drop-shadow(0 0 1px #000);
}
.pin.mission.left,
.pin.mission.right {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  clip-path: none;
  background: transparent;
  border-color: #fbbf24;
}
.pin.mission.left {
  margin-left: 2px;
}
.pin.mission.right {
  margin-left: -8px;
}
/* your own marker: a small square */
.pin.marker {
  transform: none;
  background: #ececf1;
}
.pin.marker.left,
.pin.marker.right {
  transform: rotate(45deg);
  background: transparent;
  border-color: #ececf1;
  /* white on a bright sky is lost without it */
  filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000);
}
/* the background: planets, moons and gates, each its own small sign */
.pin.planet,
.sign.planet {
  width: 5px;
  height: 5px;
  transform: none;
  border: 2px solid #9fb0c8;
  border-radius: 50%;
  background: rgba(11, 11, 14, 0.85);
}
.pin.planet {
  margin-left: -4.5px;
}
.pin.moon,
.sign.moon {
  width: 8px;
  height: 8px;
  transform: none;
  border-radius: 50%;
  background: transparent;
  box-shadow: inset -3px 1px 0 0 #9fb0c8;
  filter: drop-shadow(0 0 1px #000);
}
.pin.moon {
  margin-left: -4px;
}
.pin.gate,
.sign.gate {
  width: 5px;
  height: 9px;
  transform: none;
  border: solid #9fb0c8;
  border-width: 0 2px;
  background: transparent;
  box-shadow: none;
  filter: drop-shadow(0 0 1px #000);
}
.pin.gate {
  margin: -1px 0 0 -4.5px;
}
.words.planet,
.words.moon,
.words.gate {
  font-size: 10px;
  background: rgba(11, 11, 14, 0.7);
}
.words.planet .name,
.words.moon .name,
.words.gate .name {
  font-weight: 500;
  color: #aab4c6;
}
.here {
  position: absolute;
  top: 116px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 10px;
  padding: 0 7px;
  white-space: nowrap;
  font-size: 10px;
  line-height: 15px;
  background: rgba(11, 11, 14, 0.82);
}
.sign {
  display: inline-block;
  margin-right: 5px;
  box-sizing: content-box;
}
.words.stale .name {
  color: #a1a1ae;
}
/* the way walked is calmer than the nose; with no direction the strip rests */
.walked .tape .tick {
  opacity: 0.75;
}
.walked .needle {
  background: #9a9aa8;
}
.none .tape .tick {
  opacity: 0.4;
}
/* no direction, no north: plain ticks, no letters, no numbers, no middle mark */
.none .tick span,
.none .needle {
  display: none;
}
.none .tick i {
  height: 5px;
  background: rgba(255, 255, 255, 0.6);
}
.none .tape {
  border-top-color: #6d6d78;
}
.walked .heading {
  white-space: nowrap;
  letter-spacing: 0.02em;
}
.walker {
  width: 9px;
  height: 11px;
  margin-right: 4px;
  vertical-align: -1px;
  fill: #ececf1;
  stroke: #ececf1;
  stroke-width: 1.4;
}
.walker path {
  fill: none;
}
.rest {
  position: absolute;
  top: 31px;
  right: 0;
  padding: 0 5px;
  font-size: 11px;
  font-weight: 600;
  line-height: 15px;
  background: rgba(11, 11, 14, 0.82);
}
/* open space: numbers from the star, and the star */
.open .tape {
  animation: over 0.45s ease;
}
@keyframes over {
  from {
    opacity: 0;
  }
}
.open .tick {
  transition: left 0.1s linear;
}
.sun {
  position: absolute;
  top: 12px;
  width: 16px;
  height: 16px;
  margin-left: -8px;
  transition: left 0.1s linear;
  fill: #ffd76a;
  stroke: #ffd76a;
  stroke-width: 1.5;
}
.course .needle {
  background: #9a9aa8;
}
.heading.estimate {
  white-space: nowrap;
  letter-spacing: 0.02em;
}
/* the marks glide */
.pin,
.words {
  transition: left 0.1s linear, transform 0.1s linear;
}
.words {
  position: absolute;
  display: flex;
  gap: 5px;
  padding: 0 5px;
  white-space: nowrap;
  font-size: 11px;
  line-height: 15px;
  background: rgba(11, 11, 14, 0.82);
}
.name {
  font-weight: 600;
}
.words.place .name {
  font-weight: 500;
  color: #c4c4cf;
}
.far {
  color: #a1a1ae;
}
</style>
