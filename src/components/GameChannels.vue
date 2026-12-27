<script setup lang="ts">
/** Star Citizen game folder + detected channels (LIVE, PTU, ...). The active channel is highlighted. */
import { onMounted, onUnmounted, ref } from 'vue';
import { ElMessage } from 'element-plus';

type Channel = { name: string; dir: string; logPath: string; hasLog: boolean; mtimeMs: number; size: number; active: boolean };
type State = { mode: 'root' | 'single'; root: string; logPath: string; active: string | null; channels: Channel[]; notFound?: boolean };

const emit = defineEmits<{ (e: 'single-file'): void }>();
const api = (window as any).logMonitorApi;
const state = ref<State | null>(null);
const busy = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;

async function load() {
  try {
    state.value = await api.invoke('channels:get');
  } catch {
    /* main process not ready yet */
  }
}

async function pickRoot() {
  busy.value = true;
  try {
    const r = await api.invoke('channels:select-root');
    if (!r) return;
    if (r.ok) ElMessage.success(`Watching ${r.channels.join(', ')}`);
    else ElMessage.error(r.error ?? 'Could not use that folder');
    await load();
  } finally {
    busy.value = false;
  }
}

const ago = (ms: number) => {
  if (!ms) return 'no Game.log yet';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return `written ${s}s ago`;
  if (s < 5400) return `written ${Math.round(s / 60)} min ago`;
  if (s < 172800) return `written ${Math.round(s / 3600)} h ago`;
  return `written ${Math.round(s / 86400)} days ago`;
};

onMounted(async () => {
  await load();
  timer = setInterval(load, 3000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <div v-if="state" class="gc">
    <div v-if="state.notFound" class="gc-missing" data-test="game-not-found">
      <p class="s-warn">Star Citizen was not found in the usual places. Choose the Star Citizen folder, the one that contains LIVE, PTU, ...</p>
      <el-button type="primary" :disabled="busy" @click="pickRoot">Choose your Star Citizen folder</el-button>
    </div>
    <div class="gc-path">
      <code v-if="state.notFound" class="s-inset s-mono gc-unset" data-test="game-folder-unset">Not set</code>
      <code v-else class="s-inset s-mono" :title="state.mode === 'root' ? state.root : state.logPath"><bdi>{{ state.mode === 'root' ? state.root : state.logPath }}</bdi></code>
      <el-button v-if="!state.notFound" type="primary" :disabled="busy" @click="pickRoot">Change</el-button>
    </div>
    <p v-if="!state.notFound" class="s-note">
      {{ state.mode === 'root'
        ? 'The Star Citizen folder (contains LIVE, PTU, ...). Every channel is watched; the one the game last wrote to is read and shared.'
        : 'Single Game.log mode (custom layout). Pick the Star Citizen folder to watch every channel.' }}
      <button v-if="state.mode === 'root'" type="button" class="s-link" @click="emit('single-file')">Use a single Game.log folder instead</button>
    </p>
    <div class="gc-channels">
      <div v-for="c in state.channels" :key="c.name" class="gc-chip" :class="{ on: c.active }">
        <div class="gc-name">{{ c.name }}<span v-if="c.active" class="gc-active">active</span></div>
        <div class="gc-when">{{ ago(c.mtimeMs) }}</div>
      </div>
      <div v-if="!state.channels.length && !state.notFound" class="s-warn">No channel found in this folder.</div>
    </div>
  </div>
</template>

<style scoped>
.gc > * + * { margin-top: 10px; }
.gc-missing { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.gc-missing .s-warn { margin: 0; }
.gc-path { display: flex; align-items: stretch; gap: 8px; }
/* One line; a long path keeps its end (the folder name) visible. */
.gc-path code { flex: 1; min-width: 0; display: block; line-height: 20px; padding: 6px 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; direction: rtl; text-align: left; }
.gc-path code.gc-unset { direction: ltr; color: var(--th-dim, rgba(255, 255, 255, 0.5)); }
.gc-path .el-button { height: auto; min-height: 32px; }
.gc-channels { display: flex; flex-wrap: wrap; gap: 8px; }
.gc-chip { min-width: 120px; padding: 6px 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); }
.gc-chip.on { border-color: rgba(74, 222, 128, 0.55); background: rgba(74, 222, 128, 0.08); }
.gc-name { color: var(--th-strong, #fff); font-size: 13px; font-weight: 600; }
.gc-chip:not(.on) .gc-name { color: var(--th-dim, #c4c4cc); }
.gc-active { margin-left: 8px; color: #4ade80; font-size: 11.5px; font-weight: 600; }
.gc-when { color: var(--th-dim, #a1a1aa); font-size: 11.5px; }
</style>
