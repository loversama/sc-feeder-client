<script setup lang="ts">
/**
 * Trend line that fills its box. `points` are raw values, oldest first; null = no reading (a gap).
 * The scale is fixed by `max`, or fits the data.
 */
import { computed } from 'vue';

const props = withDefaults(defineProps<{ points: Array<number | null>; max?: number; min?: number; tone?: 'acc' | 'warn' | 'bad' | 'shield' | 'heart' }>(), { max: undefined, min: 0, tone: 'acc' });

const W = 200;
const H = 60;
const shape = computed(() => {
  const p = props.points;
  const known = p.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const lo = Math.min(props.min, ...known);
  const hi = Math.max(props.max ?? -Infinity, ...known, lo + 1e-6);
  const xy = (v: number, i: number) => `${((i / (p.length - 1)) * W).toFixed(1)} ${(H - 1.5 - ((v - lo) / (hi - lo)) * (H - 4)).toFixed(1)}`;
  let line = '';
  let area = '';
  let start = -1;
  const close = (end: number) => {
    if (start < 0) return;
    const pts = p.slice(start, end).map((v, k) => xy(v as number, start + k));
    line += `M${pts.join('L')}`;
    area += `M${((start / (p.length - 1)) * W).toFixed(1)} ${H}L${pts.join('L')}L${(((end - 1) / (p.length - 1)) * W).toFixed(1)} ${H}Z`;
    start = -1;
  };
  p.forEach((v, i) => {
    if (v === null) close(i);
    else if (start < 0) start = i;
  });
  close(p.length);
  return { line, area };
});
</script>

<template>
  <svg class="tl-spark" :class="`t-${tone}`" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
    <template v-if="shape">
      <path :d="shape.area" class="area" />
      <path :d="shape.line" class="line" vector-effect="non-scaling-stroke" />
    </template>
    <path v-else :d="`M0 ${H - 2} H${W}`" class="flat" vector-effect="non-scaling-stroke" />
  </svg>
</template>

<style scoped>
.tl-spark { display: block; width: 100%; height: 100%; min-height: 0; color: var(--tl-acc); }
.t-shield { color: var(--tl-shield); }
.t-heart { color: var(--tl-heart); }
.t-warn { color: var(--tl-warn); }
.t-bad { color: var(--tl-bad); }
.area { fill: currentColor; opacity: 0.14; }
.line { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.flat { fill: none; stroke: var(--tl-line); stroke-width: 1; stroke-dasharray: 2 4; }
</style>
