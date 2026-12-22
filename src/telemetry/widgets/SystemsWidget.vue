<script setup lang="ts">
/** The ship's ten warning lights. Each says its state in words too, so colour is never the only cue. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { ANN_TITLE } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const WORD = { off: 'Off', nominal: 'OK', warn: 'Caution', bad: 'Warning', unknown: '—' } as const;
const tag = computed(() => {
  const w = ship.value?.warnings ?? [];
  return !ship.value?.hasLamps ? '' : w.length ? `${w.length} ${w.length === 1 ? 'warning' : 'warnings'}` : 'All clear';
});
const tone = computed(() => (ship.value?.warnings.some((w) => w.level === 'bad') ? 'bad' : ship.value?.warnings.length ? 'warn' : 'acc'));
</script>

<template>
  <TlPanel title="Warning lights" :tag="tag" :tone="tone">
    <div v-if="ship?.hasLamps" class="lamps">
      <div v-for="l in ship.lamps" :key="l.key" class="lamp" :class="[l.level, { blink: l.blink }]" :title="`${ANN_TITLE[l.key]}: ${WORD[l.level]}`">
        <b>{{ l.key.toUpperCase() }}</b><span class="name">{{ ANN_TITLE[l.key] }}</span><em>{{ WORD[l.level] }}</em>
      </div>
    </div>
    <div v-else class="none"><p class="tl-empty">The ship's warning lights show here in flight.</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.lamps { height: 100%; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 4px; }
.lamp { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; min-width: 0; overflow: hidden; border: 1px solid var(--tl-line-soft); color: var(--tl-faint); }
.lamp b { font-size: clamp(11px, min(13cqh, 4.4cqw), 22px); line-height: 1.1; font-weight: 800; letter-spacing: 0.06em; }
.lamp em { font-style: normal; font-size: 10.5px; font-weight: 600; opacity: 0.9; }
.lamp .name { display: none; font-size: 11px; font-weight: 600; white-space: nowrap; }
.lamp.nominal { color: var(--tl-acc-hi); border-color: color-mix(in srgb, var(--tl-acc) 42%, transparent); }
.lamp.warn { color: var(--tl-on-warn); background: var(--tl-warn); border-color: var(--tl-warn); }
.lamp.bad { color: var(--tl-on-bad); background: var(--tl-bad); border-color: var(--tl-bad); }
/* Eight blinks, then steady: an endless one redraws the window at the monitor's full rate. */
.lamp.blink { animation: tl-blink 1s steps(2, start) 8; }
@keyframes tl-blink { 50% { opacity: 0.35; } }
@container w (max-height: 88px) { .lamp em { display: none; } }
@container w (min-width: 520px) and (min-height: 130px) { .lamp .name { display: block; } }
@container w (max-aspect-ratio: 4/5) { .lamps { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container w (max-height: 60px) and (min-width: 420px) { .lamps { grid-template-columns: repeat(10, minmax(0, 1fr)); } }
</style>
