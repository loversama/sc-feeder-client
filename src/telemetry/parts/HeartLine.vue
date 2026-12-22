<script setup lang="ts">
/**
 * The ECG strip alone (shared/telemetry/heart-trace.ts), any size: the caller sets width and height, and
 * `--trace-bg` if the panel behind is not the usual one. Steps only while it beats and someone can see it.
 * `pulse` gives the size a heart icon should have now.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { heartTrace } from '../../../shared/telemetry/heart-trace';
import type { HeartState } from '../../../shared/telemetry/vitals';
import { onBeatClock } from './beat-clock';

/** `running`: someone can see it. */
const props = defineProps<{ heart: HeartState; running: boolean }>();
const emit = defineEmits<{ pulse: [scale: number] }>();

const run = ref<HTMLElement | null>(null);
const box = ref({ w: 0, h: 0 });
const still = ref(false);
const moving = computed(() => props.heart.mode === 'beating' && !still.value && box.value.w > 0);

let trace: ReturnType<typeof heartTrace> | undefined;
let stop: (() => void) | undefined;
let scale = 1;
function pulse(next: number): void {
  if (next === scale) return;
  scale = next;
  emit('pulse', next);
}
function go(): void {
  stop?.();
  stop = moving.value && props.running ? onBeatClock((s) => pulse(trace?.step(s, props.heart.bpm ?? 60) ?? 1)) : undefined;
}
const show = () => {
  trace?.show(props.heart.mode, !still.value, box.value.w, box.value.h);
  if (!moving.value) pulse(1);
};

watch([() => props.heart.mode, still, () => box.value.w, () => box.value.h], show);
watch([moving, () => props.running], go);

let ro: ResizeObserver | undefined;
let motion: MediaQueryList | undefined;
const onMotion = () => (still.value = !!motion?.matches);
onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', onMotion);
  onMotion();
  if (run.value) trace = heartTrace(run.value);
  const measure = () => {
    const el = run.value;
    if (el?.clientWidth && (el.clientWidth !== box.value.w || el.clientHeight !== box.value.h)) box.value = { w: el.clientWidth, h: el.clientHeight };
  };
  ro = new ResizeObserver(measure);
  if (run.value) ro.observe(run.value);
  measure();
  show();
  go();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  motion?.removeEventListener('change', onMotion);
  stop?.();
});
</script>

<template>
  <div class="strip">
    <!-- inset, so the head is whole at both ends -->
    <div ref="run" class="run" />
  </div>
</template>

<style scoped>
/* its own layer: what is painted is what costs */
.strip { position: relative; min-width: 0; contain: strict; will-change: transform; }
.run { position: absolute; inset: 0 7px; }
</style>
