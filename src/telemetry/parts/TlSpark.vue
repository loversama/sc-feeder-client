<script setup lang="ts">
/**
 * Trend line that fills its box. `points` are raw values, oldest first; null = no reading (a gap).
 * The scale is fixed by `max`, or fits the data. A maker's theme may draw it its own way (shared/themes/charts.ts).
 */
import { computed, useId } from 'vue';
import { drawChart, gaugesOf, H, W, type Chart } from '../../../shared/themes/charts';
import { themeId } from './theme-id';

const props = withDefaults(defineProps<{
  points: Array<number | null>; max?: number; min?: number; tone?: 'acc' | 'warn' | 'bad' | 'shield' | 'heart';
  /** the reading that matters where several share one step */ keep?: 'high' | 'low'; /** second of the newest reading */ at?: number;
  /** large enough for a theme's mark at the newest or highest reading */ marked?: boolean;
}>(), { max: undefined, min: 0, tone: 'acc', keep: 'high', at: 0 });

const PLAIN: Chart = { shape: 'line', layers: ['line'] };
const fade = useId();
const chart = computed(() => gaugesOf(themeId.value).chart ?? PLAIN);
const shape = computed(() => drawChart(chart.value, props));
</script>

<template>
  <svg class="tl-spark" :class="[`t-${tone}`, { marked: marked && chart.mark }]" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
    <template v-if="shape">
      <linearGradient v-if="chart !== PLAIN" :id="fade" x1="0" y1="0" x2="0" :y2="H" gradientUnits="userSpaceOnUse"><stop class="from" offset="0" /><stop class="to" offset="1" /></linearGradient>
      <path :d="shape.area" class="area" :style="chart !== PLAIN ? { '--fade': `url(#${fade})` } : undefined" />
      <path v-if="shape.floor" :d="shape.floor" class="floor" vector-effect="non-scaling-stroke" />
      <path v-for="l in chart.layers" :key="l" :d="shape.line" :class="l" vector-effect="non-scaling-stroke" />
      <template v-if="marked && shape.mark">
        <path v-if="chart.mark === 'peak'" :d="`M${shape.mark.x} 0V${H}`" class="plumb" vector-effect="non-scaling-stroke" />
        <path :d="`M${shape.mark.x} ${shape.mark.y}h0`" class="dot" vector-effect="non-scaling-stroke" />
      </template>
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
.line, .halo, .glow, .floor { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.from { stop-color: currentColor; } .to { stop-color: currentColor; stop-opacity: 0; }
.floor { stroke-width: 1; opacity: 0.55; }
.halo { stroke-width: 7; opacity: 0.18; }
.glow { stroke-width: 15; opacity: 0.09; }
/* the mark on the newest reading stands half outside */
.marked { overflow: visible; }
.plumb { fill: none; stroke: currentColor; stroke-width: 1; opacity: 0.55; }
.dot { fill: none; stroke: currentColor; stroke-width: 7; stroke-linecap: round; }
.flat { fill: none; stroke: var(--tl-line); stroke-width: 1; stroke-dasharray: 2 4; }
</style>
