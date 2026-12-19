<script setup lang="ts">
/** Stat ring: a 270-degree gauge with the value in the middle and a caption underneath. Read-only. */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    /** 0..100, or null when there is no reading (the ring is then drawn empty and hatched). */
    pct: number | null;
    /** Text in the middle; defaults to the percentage. */
    value?: string;
    unit?: string;
    label: string;
    sub?: string;
    tone?: 'acc' | 'ok' | 'warn' | 'bad' | 'na';
  }>(),
  { value: undefined, unit: '', sub: '', tone: 'acc' },
);

const R = 42;
const SWEEP = 0.75;
const LEN = 2 * Math.PI * R;
const track = `${(LEN * SWEEP).toFixed(2)} ${LEN.toFixed(2)}`;
const lit = computed(() => `${(LEN * SWEEP * Math.max(0, Math.min(100, props.pct ?? 0)) / 100).toFixed(2)} ${LEN.toFixed(2)}`);
const text = computed(() => props.value ?? (props.pct === null ? '—' : `${Math.round(props.pct)}`));
const showPctSign = computed(() => props.value === undefined && props.pct !== null);
</script>

<template>
  <div class="tl-ring" :class="`t-${pct === null ? 'na' : tone}`">
    <div class="dial">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" :r="R" class="trk" :stroke-dasharray="track" transform="rotate(135 50 50)" />
        <circle v-if="pct !== null && pct > 0" cx="50" cy="50" :r="R" class="lit" :stroke-dasharray="lit" transform="rotate(135 50 50)" />
      </svg>
      <div class="mid">
        <b>{{ text }}<small v-if="showPctSign">%</small></b>
        <span v-if="unit">{{ unit }}</span>
      </div>
    </div>
    <div class="cap">{{ label }}</div>
    <div v-if="sub" class="sub">{{ sub }}</div>
  </div>
</template>

<style scoped>
/* Sized by the height or width it is given, whichever is smaller (--ring from the parent). */
.tl-ring { --r-col: var(--tl-acc); display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; text-align: center; }
.tl-ring.t-warn { --r-col: var(--tl-warn); }
.tl-ring.t-bad { --r-col: var(--tl-bad); }
.tl-ring.t-na { --r-col: var(--tl-faint); }
.dial { position: relative; width: var(--ring, 100%); max-width: 100%; aspect-ratio: 1 / 1; container-type: inline-size; }
svg { display: block; width: 100%; height: 100%; }
.trk { fill: none; stroke: var(--tl-track); stroke-width: 6; }
.t-na .trk { stroke-dasharray: 2 4; }
.lit { fill: none; stroke: var(--r-col); stroke-width: 6; transition: stroke-dasharray 0.3s linear; }
.mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; }
.mid b { font-size: max(13px, 27cqw); font-weight: 700; color: var(--tl-strong); letter-spacing: -0.01em; }
.t-bad .mid b { color: var(--tl-bad); }
.t-warn .mid b { color: var(--tl-warn); }
.mid small { font-size: 0.52em; font-weight: 600; color: var(--tl-dim); margin-left: 1px; }
.mid span { margin-top: 3px; font-size: max(10px, 10cqw); color: var(--tl-dim); }
.cap { margin-top: calc(var(--ring, 80px) * -0.1); font-size: 10.5px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-dim); white-space: nowrap; }
.sub { margin-top: 2px; font-size: 11px; color: var(--tl-dim); white-space: nowrap; }
</style>
