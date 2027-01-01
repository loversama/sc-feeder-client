<script setup lang="ts">
/**
 * Doing it by hand: which file, which line, and that the game must be restarted. Also what is said when VOIDLOG did
 * not write the file. Only reads while it is open, and notices by itself when the line is there.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

type File = { channel: string; path: string; exists: boolean; readOnly: boolean; enabled: boolean; triggerEnabled: boolean };

const props = defineProps<{
  /** These files; without it, every channel found. */
  paths?: string[];
  /** The game control line is the one asked for, not telemetry's. */
  control?: boolean;
  /** Why we did not write it; without it the player asked for the instructions. */
  why?: 'read-only' | 'refused' | null;
}>();
const emit = defineEmits<{ changed: []; close: [] }>();

const TELEMETRY = 'server.game.telemetry.enabled';
const CONTROL = 'server.game.telemetry.trigger.actions.enabled';
const api = (window as any).logMonitorApi;
const key = computed(() => (props.control ? CONTROL : TELEMETRY));
const name = computed(() => (props.control ? 'Game control' : 'Telemetry'));
const files = ref<File[]>([]);
const has = (f: File) => (props.control ? f.triggerEnabled : f.enabled);
const done = computed(() => files.value.filter(has));
const windows = computed(() => files.value.some((f) => f.path.includes('\\')));
const headline = computed(() => {
  if (!done.value.length) return '';
  const where = done.value.length === files.value.length ? '' : ` for ${done.value.map((f) => f.channel).join(', ')}`;
  return `${name.value} is on${where}. Restart the game.`;
});
/** Offered for write-protected files only: with no rights on the folder it could not work. */
const forMe = computed(() => (props.why === 'refused' ? [] : files.value.filter((f) => f.readOnly && !has(f))));
const refusedHere = ref(false);
const reason = computed(() => (refusedHere.value ? 'refused' : props.why));
const copied = ref('');
/** By hand a write-protected file can't be saved either. */
const locked = computed(() => reason.value !== 'refused' && windows.value && files.value.some((f) => f.readOnly && !has(f)));
const busy = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

async function look() {
  const before = done.value.length;
  const now = await api?.invoke('telemetry:cfg-manual', props.paths ? [...props.paths] : undefined).catch(() => null);
  if (!now) return;
  const first = !files.value.length;
  files.value = now;
  if (!first && done.value.length !== before) emit('changed');
}
async function addForMe() {
  busy.value = true;
  for (const f of forMe.value) {
    const r = await api.invoke('telemetry:cfg-add', f.path, !!props.control).catch(() => null);
    if (r?.why === 'refused') refusedHere.value = true;
  }
  busy.value = false;
  await look();
}
async function copy(k: string) {
  await api?.invoke('telemetry:cfg-copy-line', k);
  copied.value = k;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = ''), 2000);
}
const open = (p: string) => api?.invoke('telemetry:cfg-open-folder', p);

watch(() => props.paths, () => void look());
onMounted(() => {
  void look();
  timer = setInterval(look, 3000);
  window.addEventListener('focus', look);
});
onUnmounted(() => {
  clearInterval(timer);
  clearTimeout(copiedTimer);
  window.removeEventListener('focus', look);
});
</script>

<template>
  <div class="by-hand" role="group" :aria-label="`Set up ${name.toLowerCase()} by hand`">
    <div class="head">
      <p v-if="headline" class="on" role="status">{{ headline }}</p>
      <p v-else-if="reason === 'read-only'" class="lead">VOIDLOG can’t change user.cfg on this PC: the file is write-protected. Add this line yourself:</p>
      <p v-else-if="reason === 'refused'" class="lead">VOIDLOG can’t change user.cfg on this PC: {{ windows ? 'Windows' : 'the system' }} does not allow it. Add this line yourself:</p>
      <p v-else class="lead">Set it up by hand: add this line to user.cfg.</p>
      <button type="button" class="bare" @click="emit('close')">Close</button>
    </div>
    <div class="line">
      <code>{{ key }}=1</code>
      <button type="button" @click="copy(key)">{{ copied === key ? 'Copied' : 'Copy line' }}</button>
    </div>
    <ul>
      <li v-for="f in files" :key="f.path">
        <span class="ch">{{ f.channel }}</span>
        <span class="where">
          <span class="path">{{ f.path }}</span>
          <span v-if="!f.exists && !has(f)" class="new">Not there yet: create it, named user.cfg (not user.cfg.txt).</span>
        </span>
        <span v-if="has(f)" class="ok">The line is there</span>
        <button v-else type="button" @click="open(f.path)">Open folder</button>
      </li>
    </ul>
    <p v-if="done.length < files.length" class="how">Open the file in a text editor, add the line (or change it, if it is there with another value), save, then restart the game.</p>
    <p v-if="locked" class="how">If it can’t be saved: right-click user.cfg, Properties, untick Read-only, save the line, then tick it again.</p>
    <p v-if="reason === 'refused' && windows" class="how">If it can’t be saved there: start Notepad with “Run as administrator” and open the file from it, or copy the file to the desktop, change the copy and drag it back; Windows then asks.</p>
    <div v-if="forMe.length" class="for-me">
      <button type="button" class="main" :disabled="busy" @click="addForMe">Add it for me</button>
      <span>Takes the write protection off for this one change, then puts it back.</span>
    </div>
    <div v-if="!control" class="extra">
      <p class="how">Only if you also want game control (pressing ship buttons from VOIDLOG), add this line too:</p>
      <div class="line">
        <code>{{ CONTROL }}=1</code>
        <button type="button" @click="copy(CONTROL)">{{ copied === CONTROL ? 'Copied' : 'Copy line' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.by-hand { container-type: inline-size; padding: 12px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); font-size: 13px; line-height: 1.45; text-align: left; }
p { margin: 0 !important; }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.lead { font-weight: 600; color: var(--th-strong, #fff); }
.on { font-weight: 700; color: #4ade80; }
.how { margin-top: 8px !important; color: var(--th-dim, #a1a1ae); }
.line { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 6px; padding: 8px 10px; background: rgba(0, 0, 0, 0.35); border-radius: 2px; }
code { min-width: 0; user-select: all; overflow-wrap: anywhere; color: var(--th-strong, #fff); }
ul { list-style: none; margin: 8px 0 0; padding: 0; }
li { display: grid; grid-template-columns: minmax(44px, auto) minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 4px 0; }
.ch { font-weight: 600; color: var(--th-strong, #fff); }
.where { display: flex; flex-direction: column; min-width: 0; }
.path { user-select: all; overflow-wrap: anywhere; color: var(--th-dim, #a1a1ae); }
.new { color: var(--th-strong, #fff); }
.ok { color: #4ade80; font-weight: 600; white-space: nowrap; }
.for-me { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 10px; color: var(--th-dim, #a1a1ae); }
.extra { margin-top: 10px; border-top: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
button { flex: none; padding: 4px 12px !important; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.2)) !important; border-radius: 2px; background: transparent; color: var(--th-strong, #fff); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
button:hover { background: rgba(255, 255, 255, 0.08); }
.main { border-color: var(--th-acc, #8484fc) !important; }
@container (max-width: 440px) {
  li { grid-template-columns: minmax(0, 1fr) auto; }
  .where { grid-column: 1 / -1; order: 3; }
}
.bare { border-color: transparent !important; color: var(--th-dim, #a1a1ae); }
</style>
