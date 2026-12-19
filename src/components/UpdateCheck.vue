<script setup lang="ts">
/** Settings > About: the version, and a check for a newer one. */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { UpdateStatus } from '../../shared/update-state';

defineProps<{ version: string }>();
const api = (window as any).logMonitorApi;
const s = ref<UpdateStatus>({ state: 'idle' });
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
    case 'failed': return 'The update check did not work. Check your internet connection and try again.';
    case 'unsupported': return 'Updates are only available in the installed app.';
    default: return 'VOIDLOG checks by itself every hour.';
  }
});
const checked = computed(() => (s.value.checkedAt ? new Date(s.value.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''));
const busy = computed(() => s.value.state === 'checking' || s.value.state === 'downloading');

const check = async () => { s.value = (await api.invoke('updates:check')) ?? s.value; };
const install = () => { restarting.value = true; api.installUpdate(); };

onMounted(async () => {
  off = api.onUpdateStatus((n: UpdateStatus) => { s.value = n; });
  s.value = (await api.invoke('updates:get')) ?? s.value;
});
onUnmounted(() => off?.());
</script>

<template>
  <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
    <h4 class="text-lg font-semibold text-theme-text-white mb-2">Application Version</h4>
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="min-w-0">
        <p class="text-theme-text-light font-mono">{{ version }}</p>
        <p class="text-gray-400 text-sm mt-2" role="status">{{ text }}</p>
        <p v-if="checked" class="text-gray-500 text-xs mt-1">Last checked at {{ checked }}</p>
      </div>
      <el-button v-if="s.state === 'ready'" type="success" :loading="restarting" @click="install">Restart and update</el-button>
      <el-button v-else-if="s.state === 'available'" type="primary" @click="api.downloadUpdate()">Download update</el-button>
      <el-button v-else type="primary" :loading="busy" @click="check">{{ busy ? (s.state === 'checking' ? 'Checking' : 'Downloading') : 'Check for updates' }}</el-button>
    </div>
    <el-progress v-if="s.state === 'downloading'" class="mt-4" :percentage="s.percent ?? 0" :stroke-width="6" :show-text="false" color="#6363f7" />
  </div>
</template>
