<script setup lang="ts">
/** The heart trace of one panel: painted once, then only moved (utils/telemetry/heartTrace). The wall's clock steps it. */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useWallClock } from './rules/clock';
import { heartTrace } from '../../../shared/telemetry/heart-trace';

/** `icon`: the heart that beats in time. `large`: the opened person. */
const props = defineProps<{ bpm: number; icon?: SVGElement | null; large?: boolean }>();
const run = ref<HTMLElement | null>(null);
const clock = useWallClock();
let trace: ReturnType<typeof heartTrace> | undefined;
let scale = 1;

function step(seconds: number) {
  const next = trace?.step(seconds, props.bpm) ?? 1;
  if (next === scale || !props.icon) return;
  scale = next;
  props.icon.style.transform = next === 1 ? '' : `scale(${next})`;
}
let w = 0;
let h = 0;
const show = () => trace?.show('beating', !clock.still.value, w, h);
let ro: ResizeObserver | undefined;
let leave: (() => void) | undefined;
watch(clock.still, show);
onMounted(() => {
  const el = run.value!;
  trace = heartTrace(el);
  trace.step(0, props.bpm);
  const measure = () => {
    if (el.clientWidth === w && el.clientHeight === h) return;
    [w, h] = [el.clientWidth, el.clientHeight];
    show();
    // Two people with the same rate do not beat as one.
    if (!leave) for (let i = Math.floor(Math.random() * 12); i > 0; i--) trace!.step(0.25, 60);
    leave ??= clock.join(step, props.large);
  };
  ro = new ResizeObserver(measure);
  ro.observe(el);
  measure();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  leave?.();
  if (props.icon) props.icon.style.transform = '';
});
</script>

<template>
  <div ref="run" class="run" aria-hidden="true" />
</template>

<style scoped>
.run { position: absolute; inset: 0 7px; color: color-mix(in srgb, var(--h) 80%, #fff); }
</style>
