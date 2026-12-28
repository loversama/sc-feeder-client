<script setup lang="ts">
/** Settings > About: the version, and a check for a newer one. */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { UpdateStatus } from '../../shared/update-state';
import SettingsCard from './settings/SettingsCard.vue';
import SettingRow from './settings/SettingRow.vue';

defineProps<{ version: string }>();
const api = (window as any).logMonitorApi;
const s = ref<UpdateStatus>({ state: 'idle' });
/** Linux only: X11 / XWayland / native Wayland, and the GNOME tray note. */
const display = ref<{ mode: string | null; summary: string; trayNote: string | null } | null>(null);
const restarting = ref(false);
let off: (() => void) | undefined;

const text = computed(() => {
  const v = s.value.version ? `Version ${s.value.version}` : 'An update';
  switch (s.value.state) {
    case 'checking': return 'Checking for updates…';
    case 'latest': return 'You have the latest version.';
    case 'available': return `${v} is available.`;
    case 'downloading': return `${v} is downloading: ${s.value.percent ?? 0}%`;
    case 'ready': return `${v} is ready. It installs when VOIDLOG restarts.`;
    case 'failed': return s.value.install ? 'The update did not install. Check for updates to try again.' : 'The update check did not work. Check your internet connection and try again.';
    case 'unsupported': return 'Updates are only available in the installed app (on Linux, the AppImage).';
    default: return 'VOIDLOG checks by itself every hour.';
  }
});
const checked = computed(() => (s.value.checkedAt ? new Date(s.value.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''));
const busy = computed(() => s.value.state === 'checking' || s.value.state === 'downloading');

const check = async () => { s.value = (await api.invoke('updates:check')) ?? s.value; };
const install = () => { restarting.value = true; api.installUpdate(); };

onMounted(async () => {
  off = api.onUpdateStatus((n: UpdateStatus) => {
    s.value = n;
    if (n.state !== 'ready') restarting.value = false;
  });
  s.value = (await api.invoke('updates:get')) ?? s.value;
  display.value = (await api.invoke('app:display-info').catch(() => null)) ?? null;
});
onUnmounted(() => off?.());
</script>

<template>
  <SettingsCard title="VOIDLOG.GG desktop app" anchor="version">
    <SettingRow>
      <template #label><span class="s-mono version">{{ version }}</span></template>
      <template #help><span role="status">{{ text }}</span><template v-if="checked"> Last checked at {{ checked }}.</template></template>
      <el-button v-if="s.state === 'ready'" type="success" :loading="restarting" @click="install">Restart and update</el-button>
      <el-button v-else-if="s.state === 'available'" type="primary" @click="api.downloadUpdate()">Download update</el-button>
      <el-button v-else type="primary" :loading="busy" @click="check">{{ busy ? (s.state === 'checking' ? 'Checking' : 'Downloading') : 'Check for updates' }}</el-button>
    </SettingRow>
    <el-progress v-if="s.state === 'downloading'" :percentage="s.percent ?? 0" :stroke-width="6" :show-text="false" color="#6363f7" />
  </SettingsCard>
  <SettingsCard v-if="display?.mode" title="Linux desktop" anchor="linux-display">
    <dl class="s-kv">
      <dt>Display</dt><dd data-test="display-mode"><b>{{ display.mode === 'xwayland' ? 'XWayland' : display.mode === 'wayland' ? 'Native Wayland' : 'X11' }}</b> · {{ display.summary }}</dd>
      <dt>Tray icon</dt><dd>{{ display.trayNote }}</dd>
    </dl>
  </SettingsCard>
</template>

<style scoped>
.version { font-size: 15px; font-weight: 600; color: var(--th-strong, #fff); }
</style>
