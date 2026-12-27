<script setup lang="ts">
/** Heart monitor: the number with a heart that beats in time, and the ECG strip. */
import { computed, ref } from 'vue';
import HeartLine from './HeartLine.vue';
import { IC } from '../../../shared/telemetry/live-model';
import type { HeartState } from '../../../shared/telemetry/vitals';

/** `running`: someone can see it. */
const props = defineProps<{ heart: HeartState; running: boolean }>();

const icon = ref<SVGElement | null>(null);
const beat = (scale: number) => {
  if (icon.value) icon.value.style.transform = `scale(${scale})`;
};

const said = computed(() => (props.heart.mode === 'flat' ? 'Heart rate 0, dead' : props.heart.bpm === null ? 'Heart rate: no reading' : `Heart rate ${props.heart.bpm} beats a minute`));
</script>

<template>
  <div class="hm" :class="[heart.level, heart.mode]" role="img" :aria-label="said">
    <div class="num">
      <svg ref="icon" class="tl-ic ht" viewBox="0 0 24 24"><path :d="IC.heart" /></svg>
      <b>{{ heart.bpm ?? '—' }}</b><small>bpm</small>
    </div>
    <HeartLine class="line" :heart="heart" :running="running" @pulse="beat" />
  </div>
</template>

<style scoped>
.hm { --c: var(--tl-heart); --hi: var(--tl-heart-hi); min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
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
/* never taller than 90 px */
.line { flex: none; height: clamp(34px, 30cqh, 90px); color: var(--c); }
</style>
