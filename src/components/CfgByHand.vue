<script setup lang="ts">
/** The one line for user.cfg, for a player who adds it themselves; notices by itself when it is there. */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

const TELEMETRY = 'server.game.telemetry.enabled';
const props = defineProps<{
  files: Array<{ channel: string; path: string }>;
  /** Without "=1". */
  cfgKey?: string;
  /** We tried and the system would not let us. */
  refused?: boolean;
}>();
const emit = defineEmits<{ found: []; close: [] }>();

const api = (window as any).logMonitorApi;
const key = computed(() => props.cfgKey ?? TELEMETRY);
const line = computed(() => `${key.value}=1`);
const there = ref<string[]>([]);
const copied = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

async function look() {
  const now: string[] = (await api?.invoke('telemetry:cfg-check', props.files.map((f) => f.path), key.value)) ?? [];
  const news = now.some((p) => !there.value.includes(p));
  there.value = now;
  if (news) emit('found');
}
async function copy() {
  await api?.invoke('telemetry:cfg-copy-line', key.value);
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = false), 2000);
}
const open = (p: string) => api?.invoke('telemetry:cfg-open-folder', p);

watch(() => props.files, () => void look());
onMounted(() => {
  void look();
  timer = setInterval(look, 2000);
});
onUnmounted(() => {
  clearInterval(timer);
  clearTimeout(copiedTimer);
});
</script>

<template>
  <div class="by-hand" role="group" aria-label="Set it up by hand">
    <p v-if="refused" class="lead">VOIDLOG could not change {{ files.length > 1 ? 'these files' : 'this file' }}. That is fine: you can add the line yourself.</p>
    <p class="how">Open the file in a text editor (make it if it is not there), add this line or change it if it is already there, save, then start the game.</p>
    <div class="line">
      <code>{{ line }}</code>
      <button type="button" @click="copy">{{ copied ? 'Copied' : 'Copy line' }}</button>
    </div>
    <ul>
      <li v-for="f in files" :key="f.path">
        <span class="ch">{{ f.channel }}</span>
        <span class="path">{{ f.path }}</span>
        <span v-if="there.includes(f.path)" class="ok">The line is there</span>
        <button v-else type="button" @click="open(f.path)">Open folder</button>
      </li>
    </ul>
    <div class="foot"><button type="button" class="bare" @click="emit('close')">Close</button></div>
  </div>
</template>

<style scoped>
.by-hand { margin-top: 10px; padding: 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); font-size: 13px; line-height: 1.5; text-align: left; }
p { margin: 0 0 8px; }
.lead { font-weight: 600; color: var(--th-strong, #fff); }
.how { color: var(--th-dim, #a1a1ae); }
.line { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 10px; background: rgba(0, 0, 0, 0.35); border-radius: 2px; }
code { user-select: all; overflow-wrap: anywhere; color: var(--th-strong, #fff); }
ul { list-style: none; margin: 8px 0 0; padding: 0; }
li { display: grid; grid-template-columns: 96px minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 36px; }
.ch { font-weight: 600; color: var(--th-strong, #fff); }
.path { user-select: all; overflow-wrap: anywhere; color: var(--th-dim, #a1a1ae); }
.ok { color: #4ade80; font-weight: 600; white-space: nowrap; }
button { flex: none; padding: 4px 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.2)); border-radius: 2px; background: transparent; color: var(--th-strong, #fff); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
button:hover { background: rgba(255, 255, 255, 0.08); }
.foot { display: flex; justify-content: flex-end; margin-top: 4px; }
.bare { border-color: transparent; color: var(--th-dim, #a1a1ae); }
</style>
