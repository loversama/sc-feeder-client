<script setup lang="ts">
/**
 * Heart monitor: the number with a heart that beats in time, and the ECG strip (shared/telemetry/heart-trace.ts).
 * A timer steps the trace only while it beats and someone can see it.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { IC } from '../../../shared/telemetry/live-model';
import { heartTrace, STEPS } from '../../../shared/telemetry/heart-trace';
import type { HeartState } from '../../../shared/telemetry/vitals';

/** `running`: someone can see it. */
const props = defineProps<{ heart: HeartState; running: boolean }>();

const run = ref<HTMLElement | null>(null);
const icon = ref<SVGElement | null>(null);
const box = ref({ w: 0, h: 0 });
const still = ref(false);
const moving = computed(() => props.heart.mode === 'beating' && !still.value && box.value.w > 0);

let trace: ReturnType<typeof heartTrace> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;
let scale = 1;
function beat(next: number): void {
  if (next === scale || !icon.value) return;
  scale = next;
  icon.value.style.transform = `scale(${next})`;
}
function step(): void {
  const now = performance.now();
  beat(trace?.step((now - last) / 1000, props.heart.bpm ?? 60) ?? 1);
  last = now;
}
function go(): void {
  clearInterval(timer);
  timer = undefined;
  if (!moving.value || !props.running) return;
  last = performance.now();
  timer = setInterval(step, 1000 / STEPS);
}
const show = () => {
  trace?.show(props.heart.mode, !still.value, box.value.w, box.value.h);
  if (!moving.value) beat(1);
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
  clearInterval(timer);
});

const said = computed(() => (props.heart.mode === 'flat' ? 'Heart rate 0, dead' : props.heart.bpm === null ? 'Heart rate: no reading' : `Heart rate ${props.heart.bpm} beats a minute`));
</script>

<template>
  <div class="hm" :class="[heart.level, heart.mode]" role="img" :aria-label="said">
    <div class="num">
      <svg ref="icon" class="tl-ic ht" viewBox="0 0 24 24"><path :d="IC.heart" /></svg>
      <b>{{ heart.bpm ?? '—' }}</b><small>bpm</small>
    </div>
    <div class="strip">
      <!-- inset, so the head is whole at both ends -->
      <div ref="run" class="run" />
    </div>
  </div>
</template>

<style scoped>
.hm { --c: var(--tl-acc); --hi: var(--tl-acc-hi); min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
.hm.warn { --c: var(--tl-warn); --hi: var(--tl-warn); }
.hm.bad { --c: var(--tl-bad); --hi: var(--tl-bad); }
.hm.na { --c: var(--tl-faint); --hi: var(--tl-faint); }
.num { flex: none; display: flex; align-items: baseline; gap: 8px; line-height: 1; }
.num b { font-size: clamp(24px, min(17cqh, 13cqw), 72px); font-weight: 700; color: var(--tl-strong); }
.warn .num b, .bad .num b { color: var(--c); }
.na .num b { color: var(--tl-faint); }
.num small { font-size: 12px; font-weight: 600; color: var(--tl-dim); }
.ht { align-self: center; width: clamp(18px, min(9cqh, 7cqw), 38px); height: auto; aspect-ratio: 1; color: var(--c); fill: currentColor; will-change: transform; }
.na .ht { fill: none; }
/* Its own layer, never taller than 90 px: what is painted is what costs. */
.strip { position: relative; flex: none; height: clamp(34px, 30cqh, 90px); contain: strict; will-change: transform; }
.run { position: absolute; inset: 0 7px; color: var(--c); }
</style>
