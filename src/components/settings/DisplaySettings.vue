<script setup lang="ts">
/** Settings → Telemetry & Overlay: VOIDLOG displays on this PC (the iCUE widgets), adding and removing them. */
import { onMounted, onUnmounted, ref } from 'vue';
import type { DisplayState } from '../../../shared/display/protocol';
import SettingsCard from './SettingsCard.vue';
import SettingRow from './SettingRow.vue';

const api = (window as any).logMonitorApi;
const s = ref<DisplayState | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;

async function call(channel: string, arg?: unknown): Promise<void> {
  s.value = await api.invoke(channel, arg).catch(() => s.value);
}
onMounted(() => {
  void call('displays:state');
  timer = setInterval(() => void call('displays:state'), 1000);
});
onUnmounted(() => {
  clearInterval(timer);
  if (s.value?.pairing) void api.invoke('displays:pair', false).catch(() => undefined);
});
const day = (at: number) => new Date(at).toLocaleDateString();
</script>

<template>
  <SettingsCard v-if="s" title="Displays on this PC" anchor="displays" description="Shows your telemetry, org, party and body cams in the VOIDLOG widgets for Corsair iCUE. A display can only read.">
    <template #action>
      <el-switch :model-value="s.on" data-test="displays-switch" aria-label="Displays on this PC" @change="(v: boolean) => call('displays:on', v)" />
    </template>
    <template v-if="s.on">
      <p v-if="s.problem" class="s-bad">{{ s.problem }}</p>
      <SettingRow v-for="d in s.displays" :key="d.id" :label="d.name" :help="`${d.connected ? 'Connected' : 'Not connected'} · added ${day(d.addedAt)}`">
        <el-button size="small" @click="call('displays:remove', d.id)">Remove</el-button>
      </SettingRow>
      <SettingRow v-for="w in s.waiting" :key="w.id" :label="`${w.name} shows ${w.code}`">
        <el-button size="small" type="primary" @click="call('displays:allow', w.id)">Allow</el-button>
      </SettingRow>
      <p v-if="s.pairing && !s.waiting.length && !s.problem" class="s-note">Waiting for a widget…</p>
      <div class="s-actions">
        <el-button size="small" data-test="displays-add" @click="call('displays:pair', !s.pairing)">{{ s.pairing ? 'Done' : 'Add a display' }}</el-button>
        <span v-if="s.waiting.length" class="s-note">Allow only the number you see on your display.</span>
      </div>
    </template>
  </SettingsCard>
</template>
