<script setup lang="ts">
/**
 * Heart monitor: the number with a heart that beats in time, and an ECG strip swept by a bright head.
 *
 * Everything that moves is a transform animation, so the compositor does it and no script runs per frame. The
 * trace is drawn once; a cover in the panel's colour slides over it (erased just ahead of the head, fading
 * behind it). All three animations share one length, built at 60 bpm, and follow the rate by playbackRate,
 * which keeps their position: no restart, no jump.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { IC } from '../../../shared/telemetry/live-model';
import { beatsFor, R_AT, rateFor, stepsFor, tracePath, tracePoints, type HeartState } from '../../../shared/telemetry/vitals';

/** `running`: someone can see it. */
const props = defineProps<{ heart: HeartState; running: boolean }>();

const strip = ref<HTMLElement | null>(null);
const cover = ref<HTMLElement | null>(null);
const head = ref<HTMLElement | null>(null);
const icon = ref<SVGElement | null>(null);
const box = ref({ w: 0, h: 0 });
const beats = computed(() => beatsFor(box.value.w));
const points = computed(() => tracePoints(beats.value, box.value.w, box.value.h));
const path = computed(() => {
  const { w, h } = box.value;
  return props.heart.mode === 'beating' ? tracePath(points.value) : `M0 ${h * 0.7}L${w} ${h * 0.7}`;
});

const still = ref(false);
const moving = computed(() => props.heart.mode === 'beating' && !still.value && box.value.w > 0);

let anims: Animation[] = [];
let rate = 0;
function stop(): void {
  anims.forEach((a) => a.cancel());
  anims = [];
}
/** Speed and step count; both leave the position in the sweep where it is. */
function pace(): void {
  const easing = `steps(${stepsFor(beats.value, rate)})`;
  for (const a of anims) {
    a.effect?.updateTiming({ easing });
    a.updatePlaybackRate(rate);
  }
}
/** (Re)build for the current box. The position in the sweep carries over. */
function build(): void {
  const was = anims[0]?.currentTime;
  stop();
  if (!moving.value || !cover.value || !head.value || !icon.value) return;
  const { w } = box.value;
  const n = beats.value;
  const timing: KeyframeAnimationOptions = { duration: n * 1000, iterations: Infinity };
  const pulse: Keyframe[] = [{ offset: 0, transform: 'scale(1)' }];
  for (let i = 0; i < n; i++)
    pulse.push(
      { offset: (i + R_AT - 0.06) / n, transform: 'scale(1)' },
      { offset: (i + R_AT + 0.02) / n, transform: 'scale(1.3)' },
      { offset: (i + R_AT + 0.3) / n, transform: 'scale(1)' },
    );
  pulse.push({ offset: 1, transform: 'scale(1)' });
  anims = [
    cover.value.animate([{ transform: `translateX(${-w}px)` }, { transform: 'translateX(0)' }], timing),
    head.value.animate(points.value.map((p) => ({ offset: p.at, transform: `translate(${p.x}px, ${p.y}px)` })), timing),
    icon.value.animate(pulse, timing),
  ];
  for (const a of anims) {
    if (was !== null && was !== undefined) a.currentTime = was;
    if (!props.running) a.pause();
  }
  pace();
}

watch(
  () => props.heart.bpm,
  (bpm) => {
    if (props.heart.mode !== 'beating' || !bpm) return;
    const next = rateFor(bpm, rate);
    if (next === rate) return;
    rate = next;
    pace();
  },
  { immediate: true },
);
watch([moving, () => box.value.w, () => box.value.h], build, { flush: 'post' });
watch(() => props.running, (on) => anims.forEach((a) => (on ? a.play() : a.pause())));

let ro: ResizeObserver | undefined;
let motion: MediaQueryList | undefined;
const onMotion = () => (still.value = !!motion?.matches);
onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', onMotion);
  onMotion();
  const measure = () => {
    const el = strip.value;
    if (el?.clientWidth) box.value = { w: el.clientWidth, h: el.clientHeight };
  };
  ro = new ResizeObserver(measure);
  if (strip.value) ro.observe(strip.value);
  measure();
  build();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  motion?.removeEventListener('change', onMotion);
  stop();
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
      <div ref="strip" class="run">
      <svg v-if="box.w" class="line" :width="box.w" :height="box.h" :viewBox="`0 0 ${box.w} ${box.h}`"><path :d="path" /></svg>
      <div v-show="moving" ref="cover" class="cover" />
      <i v-show="moving" ref="head" class="head" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.hm { --c: var(--tl-acc); --hi: var(--tl-acc-hi); --under: var(--tl-panel); min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 4px; }
.hm.warn { --c: var(--tl-warn); --hi: var(--tl-warn); }
.hm.bad { --c: var(--tl-bad); --hi: var(--tl-bad); }
.hm.na { --c: var(--tl-faint); --hi: var(--tl-faint); }
.num { flex: none; display: flex; align-items: baseline; gap: 8px; line-height: 1; }
.num b { font-size: clamp(24px, min(17cqh, 13cqw), 72px); font-weight: 700; color: var(--tl-strong); }
.warn .num b, .bad .num b { color: var(--c); }
.na .num b { color: var(--tl-faint); }
.num small { font-size: 12px; font-weight: 600; color: var(--tl-dim); }
.ht { align-self: center; width: clamp(18px, min(9cqh, 7cqw), 38px); height: auto; aspect-ratio: 1; color: var(--c); fill: currentColor; }
.na .ht { fill: none; }
.strip { position: relative; flex: 1; min-height: 34px; overflow: hidden; }
.run { position: absolute; inset: 0 7px; }
.line { display: block; position: absolute; left: 0; top: 0; fill: none; stroke: var(--c); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.none .line { opacity: 0.45; }
/* Twice the strip wide, one tile per strip width: erased just ahead of the head, fading towards it from behind. */
.cover { position: absolute; top: 0; bottom: 0; left: 0; width: 200%; will-change: transform; background: repeating-linear-gradient(90deg, var(--under) 0, var(--under) 3%, color-mix(in srgb, var(--under) 80%, transparent) 9%, color-mix(in srgb, var(--under) 25%, transparent) 36%, transparent 50%); }
.head { position: absolute; left: -4px; top: -4px; width: 8px; height: 8px; border-radius: 50%; background: var(--tl-strong); box-shadow: 0 0 0 3px color-mix(in srgb, var(--hi) 55%, transparent), 0 0 10px 3px var(--hi); will-change: transform; }
</style>
