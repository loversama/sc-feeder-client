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
.fit { height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 2px 12px 0; }
.st { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.st > div { display: flex; flex-direction: column; gap: 2px; }
.st .tl-v { overflow: hidden; text-overflow: ellipsis; }
/* a low panel: one row, the columns as wide as their words need, never a value cut */
@container w (max-height: 74px) {
  .st { overflow: hidden; }
  .st > div { padding: 2px 7px; gap: 0; }
  .st .tl-k { letter-spacing: 0.08em; }
}
/* one line high: smaller print, and no frame */
@container w (max-height: 30px) {
  .fit { padding-top: 0; }
  .st { border: 0; }
  .st > div { padding-block: 0; }
  .st .tl-k { font-size: 9px; line-height: 10px; }
  .st .tl-v { font-size: 12px; line-height: 12px; }
}
</style>
