<script setup lang="ts">
/** Settings card: windows reopen where they were, and a way back when that goes wrong. */
import { onMounted, ref } from 'vue';
import SettingsCard from './settings/SettingsCard.vue';
import SettingRow from './settings/SettingRow.vue';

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
  <SettingsCard anchor="window-places">
    <SettingRow label="Reopen windows where they were" help="Every window comes back on its own monitor, at the same size, and the ones you had open are opened again. The in-game overlays keep their own settings.">
      <el-switch v-model="on" aria-label="Reopen windows where they were" @change="save" />
    </SettingRow>
    <SettingRow label="Window positions" help="Something off screen? Bring every open window back to your main monitor.">
      <span v-if="done" class="s-note" role="status">Done. Open windows are on your main monitor.</span>
      <el-button @click="reset">Reset window positions</el-button>
    </SettingRow>
  </SettingsCard>
</template>
