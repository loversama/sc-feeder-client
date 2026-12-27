<script setup lang="ts">
import { computed } from 'vue';
import { headingText, place, ticks, type CompassState } from '../../../shared/location/compass';

const props = defineProps<{ state: CompassState }>();
const marks = computed(() => ticks(props.state.heading ?? 0));
const placed = computed(() => place(props.state.heading ?? 0, props.state.markers));
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
</script>

<template>
  <div class="compass">
    <div class="tape">
      <div v-for="t in marks" :key="t.deg" class="tick" :class="{ major: t.major, named: !!t.label }" :style="{ left: pct(t.x) }">
        <i />
        <span v-if="t.label">{{ t.label }}</span>
      </div>
      <div class="needle" />
    </div>
    <div class="heading">{{ headingText(state.heading ?? 0) }}</div>
    <div v-if="state.more" class="rest">+{{ state.more }}</div>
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
  background: rgba(11, 11, 14, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-top: 2px solid rgb(132, 132, 252);
  /* the ends fade, so a letter does not pop in or out at the edge */
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
}
.tick {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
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
  margin-top: 3px;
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
  background: rgb(132, 132, 252);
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
  border: 1px solid rgba(132, 132, 252, 0.55);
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
.words.stale .name {
  color: #a1a1ae;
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
