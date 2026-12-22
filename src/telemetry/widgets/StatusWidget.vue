<script setup lang="ts">
/** What your controls are doing and the state of the game. CrimeStat stands with the location. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { useTelemetry } from '../useTelemetry';

const { local } = useTelemetry();
const operator = computed(() => (local.value ? local.value.operator || 'None' : '—'));
const game = computed(() => (local.value?.game?.menu ? 'Menu open' : local.value?.game?.stage || '—'));
</script>

<template>
  <TlPanel title="Status">
    <div class="tl-cells st">
      <div><span class="tl-k">Operator mode</span><b class="tl-v v-fact">{{ operator }}</b></div>
      <div><span class="tl-k">Game</span><b class="tl-v v-fact">{{ game }}</b></div>
    </div>
  </TlPanel>
</template>

<style scoped>
.st { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.st > div { display: flex; flex-direction: column; gap: 2px; }
.st .tl-v { overflow: hidden; text-overflow: ellipsis; }
@container w (max-height: 60px) { .st > div { padding-block: 3px; } }
</style>
