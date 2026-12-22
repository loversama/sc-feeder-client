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
  <TlPanel title="Status" flush>
    <div class="fit"><div class="tl-cells st">
      <div><span class="tl-k">Operator mode</span><b class="tl-v v-fact">{{ operator }}</b></div>
      <div><span class="tl-k">Game</span><b class="tl-v v-fact">{{ game }}</b></div>
    </div></div>
  </TlPanel>
</template>

<style scoped>
/* as much room around as other panels have, less in a low one */
.fit { height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 12px; }
.st { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.st > div { display: flex; flex-direction: column; gap: 2px; }
.st .tl-v { overflow: hidden; text-overflow: ellipsis; }
@container w (max-height: 74px) { .fit { padding-block: 2px; } }
@container w (max-height: 52px) { .st > div { padding-block: 2px; gap: 0; } }
@container w (max-height: 40px) { .fit { padding-block: 0; } .st > div { padding-block: 0; } .st .tl-k { font-size: 9px; line-height: 11px; } .st .tl-v { font-size: 12.5px; } }
@container w (max-height: 27px) { .st > div { flex-direction: row; align-items: center; justify-content: space-between; gap: 6px; padding-inline: 6px; } }
</style>
