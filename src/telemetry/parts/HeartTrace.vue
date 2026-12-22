<script setup lang="ts">
/**
 * Heart monitor: the number with a heart that beats in time, and an ECG strip swept by a bright head.
 *
 * Built to be cheap to paint. The trace is cut into narrow pieces; a timer moves the head a few steps a second
 * and only changes the pieces next to it (drawn, fading, erased), so a step repaints about a hundred pixels of
 * width, not the strip. No animation runs between steps. The rate is read at every step, so a change of rate
 * changes the speed and nothing restarts.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { IC } from '../../../shared/telemetry/live-model';
import { beatRate, beatsFor, PIECE, pieceLevel, pulseScale, R_AT, tracePath, tracePieces, tracePoints, yAt, type HeartState } from '../../../shared/telemetry/vitals';

/** `running`: someone can see it. `fps`: steps a second. */
const props = defineProps<{ heart: HeartState; running: boolean; fps: number }>();

const run = ref<HTMLElement | null>(null);
const line = ref<SVGSVGElement | null>(null);
const head = ref<HTMLElement | null>(null);
const icon = ref<SVGElement | null>(null);
const box = ref({ w: 0, h: 0 });
const beats = computed(() => beatsFor(box.value.w));
const points = computed(() => tracePoints(beats.value, box.value.w, box.value.h));
const still = ref(false);
const moving = computed(() => props.heart.mode === 'beating' && !still.value && box.value.w > 0);
const pieces = computed(() => (moving.value ? tracePieces(points.value, box.value.w) : []));
/** The whole line at once: standing still (reduced motion), no reading, or dead. */
const whole = computed(() => {
  const { w, h } = box.value;
  return props.heart.mode === 'beating' ? tracePath(points.value) : `M0 ${h * 0.7}L${w} ${h * 0.7}`;
});

/** Position in the sweep, in beats. */
let pos = 0;
let last = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let at = -1;
let scale = 1;
let paths: SVGPathElement[] = [];
let levels: number[] = [];

function draw(): void {
  const n = paths.length;
  if (!n || !head.value) return;
  const i = Math.min(n - 1, Math.floor((pos / beats.value) * n));
  if (i !== at) {
    at = i;
    for (let k = 0; k < n; k++) {
      const l = pieceLevel(k, i, n);
      if (l === levels[k]) continue;
      levels[k] = l;
      paths[k].setAttribute('class', `l${l}`);
    }
    // At the end of its piece, so the line stops exactly at the dot.
    const x = Math.min(box.value.w, (i + 1) * PIECE);
    head.value.style.transform = `translate(${x}px, ${yAt(points.value, x)}px)`;
  }
  const next = pulseScale(((pos - R_AT + 1) % 1) / beatRate(props.heart.bpm ?? 60));
  if (next !== scale && icon.value) {
    scale = next;
    icon.value.style.transform = `scale(${next})`;
  }
}
function step(): void {
  const now = performance.now();
  // Never a leap after a stall: at most a quarter of a second.
  pos = (pos + Math.min(0.25, (now - last) / 1000) * beatRate(props.heart.bpm ?? 60)) % beats.value;
  last = now;
  draw();
}
function halt(): void {
  clearInterval(timer);
  timer = undefined;
}
function go(): void {
  halt();
  if (!moving.value || !props.running) return;
  last = performance.now();
  timer = setInterval(step, 1000 / props.fps);
}
/** New pieces (size, mode): find them and paint the current position. */
function rebuild(): void {
  paths = moving.value && line.value ? Array.from(line.value.querySelectorAll('path')) : [];
  levels = [];
  at = -1;
  pos %= beats.value;
  if (!moving.value && icon.value) {
    scale = 1;
    icon.value.style.transform = '';
  }
  draw();
}

watch(pieces, rebuild, { flush: 'post' });
watch([moving, () => props.running, () => props.fps], go);

let ro: ResizeObserver | undefined;
let motion: MediaQueryList | undefined;
const onMotion = () => (still.value = !!motion?.matches);
onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change', onMotion);
  onMotion();
  const measure = () => {
    const el = run.value;
    if (el?.clientWidth && (el.clientWidth !== box.value.w || el.clientHeight !== box.value.h)) box.value = { w: el.clientWidth, h: el.clientHeight };
  };
  ro = new ResizeObserver(measure);
  if (run.value) ro.observe(run.value);
  measure();
  rebuild();
  go();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  motion?.removeEventListener('change', onMotion);
  halt();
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
      <div ref="run" class="run">
        <svg v-if="box.w" ref="line" class="line" :width="box.w" :height="box.h" :viewBox="`0 0 ${box.w} ${box.h}`">
          <template v-if="moving"><path v-for="(d, i) in pieces" :key="i" :d="d" /></template>
          <path v-else :d="whole" />
        </svg>
        <i v-show="moving" ref="head" class="head" />
      </div>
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
.run { position: absolute; inset: 0 7px; }
.line { display: block; position: absolute; left: 0; top: 0; overflow: visible; fill: none; stroke: var(--c); stroke-width: 2; stroke-linejoin: round; }
.none .line { opacity: 0.45; }
.l0 { opacity: 0; }
.l1 { opacity: 1; }
.l2 { opacity: 0.75; }
.l3 { opacity: 0.55; }
.l4 { opacity: 0.38; }
.head { position: absolute; left: -4px; top: -4px; width: 8px; height: 8px; border-radius: 50%; background: var(--tl-strong); box-shadow: 0 0 0 2px var(--hi); will-change: transform; }
</style>
