<script setup lang="ts">
/** CrimeStat, what your controls are doing, and the state of the game itself. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { useTelemetry } from '../useTelemetry';

const { local } = useTelemetry();
const crime = computed(() => local.value?.crime ?? null);
const known = computed(() => crime.value !== null || !!local.value?.game);
</script>

<template>
  <TlPanel title="Status" :tone="crime ? (crime >= 3 ? 'bad' : 'warn') : 'acc'">
    <div v-if="known" class="st">
      <div class="cs">
        <span class="tl-k">CrimeStat</span>
        <b class="tl-v" :class="(crime ?? 0) >= 3 ? 'bad' : crime ? 'warn' : ''">{{ crime === null ? '—' : crime || 'Clean' }}</b>
        <div class="pips" role="img" :aria-label="`CrimeStat ${crime ?? 'unknown'} of 5`"><i v-for="i in 5" :key="i" :class="{ on: i <= (crime ?? 0), bad: (crime ?? 0) >= 3 }" /></div>
      </div>
      <div class="rest">
        <div><span class="tl-k">Operator mode</span><b class="tl-v">{{ local?.operator || 'None' }}</b></div>
        <div><span class="tl-k">Game</span><b class="tl-v">{{ local?.game?.menu ? 'Menu open' : local?.game?.stage || '—' }}</b></div>
      </div>
    </div>
    <NeedsOwnGame v-else text="CrimeStat and operator mode show here in the game (5.0.205 or newer)." />
  </TlPanel>
</template>

<style scoped>
.st { height: 100%; display: grid; grid-template-columns: 1fr 1.2fr; gap: 14px; align-items: center; }
.cs, .rest > div { display: flex; flex-direction: column; min-width: 0; }
.cs .tl-v { font-size: clamp(20px, min(30cqh, 11cqw), 56px); line-height: 1.05; }
.pips { display: flex; gap: 4px; margin-top: 6px; max-width: 150px; }
.pips i { flex: 1; height: 6px; background: var(--tl-track); }
.pips i.on { background: var(--tl-warn); }
.pips i.on.bad { background: var(--tl-bad); }
.rest { display: grid; gap: clamp(2px, 5cqh, 18px); }
.rest .tl-v { font-size: clamp(14px, min(14cqh, 6cqw), 26px); line-height: 1.15; font-weight: 600; }
@container w (max-aspect-ratio: 1/1) { .st { grid-template-columns: minmax(0, 1fr); } }
</style>
