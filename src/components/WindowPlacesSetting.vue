<script setup lang="ts">
/** Settings card: windows reopen where they were, and a way back when that goes wrong. */
import { onMounted, ref } from 'vue';

const on = ref(true);
const done = ref(false);
const invoke = <T,>(ch: string, ...a: unknown[]) => window.logMonitorApi.invoke(ch, ...a) as Promise<T>;
onMounted(async () => (on.value = await invoke<boolean>('window-places:get').catch(() => true)));
const save = async () => (on.value = await invoke<boolean>('window-places:set', on.value));
const reset = async () => {
  done.value = await invoke<boolean>('window-places:reset');
};
</script>

<template>
  <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
    <div class="flex items-center justify-between mb-2">
      <h4 class="text-lg font-semibold text-theme-text-white">Reopen Windows Where They Were</h4>
      <el-switch v-model="on" aria-label="Reopen windows where they were" @change="save" />
    </div>
    <p class="text-gray-400 text-sm mb-4">Every window comes back on its own monitor, at the same size, and the ones you had open are opened again. The in-game overlays keep their own settings.</p>
    <el-button @click="reset">Reset window positions</el-button>
    <span v-if="done" class="ml-3 text-sm text-gray-400" role="status">Done. Open windows are on your main monitor.</span>
  </div>
</template>
