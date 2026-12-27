<script setup lang="ts">
/**
 * Shown once, when the player is first in a party in the game, or has an org and gear is new to it
 * (electron/modules/party-watch.ts). The server starts that sharing only after it hears that this line was seen.
 */
import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import { offerText, PARTY_LINE_TEXT, seenClock, type Offer } from '../../shared/party-default';

const ipc = (window as any).ipcRenderer;
const show = ref<Offer | null>(null);
/** After "Don't share": what is off now. */
const done = ref('');
const failed = ref(false);
/** "Don't share" is still being sent again. */
const trying = ref(false);
const busy = ref(false);
let clock = seenClock();
let told = false;
let declined = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function tell() {
  clearTimeout(timer);
  if (told || declined || !show.value) return;
  told = true;
  if ((await ipc?.invoke('party-notice:shown').catch(() => false)) !== true) told = false;
}
/** Counts only while the window can be seen. */
function count() {
  clearTimeout(timer);
  const visible = !!show.value && document.visibilityState === 'visible';
  clock.set(visible);
  if (visible && !told && !declined) timer = setTimeout(tell, clock.left());
}
async function offer(line: Offer | null) {
  // Once it counted or was answered, it stays until the player closes it.
  if (!line && (told || declined)) return;
  // another line than the one before is new: its own 5 seconds, its own answer
  if (line && (!show.value || offerText(line) !== offerText(show.value))) {
    clearTimeout(timer);
    clock = seenClock();
    told = declined = failed.value = false;
    done.value = '';
    busy.value = trying.value = false;
  }
  show.value = line;
  await nextTick();
  count();
}
const asLine = (x: unknown): Offer | null =>
  (typeof x === 'string' ? x in PARTY_LINE_TEXT : typeof (x as { text?: unknown } | null)?.text === 'string') ? (x as Offer) : null;
const onOffer = (_e: unknown, line: unknown) => void offer(asLine(line));

onMounted(async () => {
  ipc?.on('party-notice', onOffer);
  document.addEventListener('visibilitychange', count);
  void offer(asLine(await ipc?.invoke('party-notice:get').catch(() => null)));
});
onUnmounted(() => {
  ipc?.off?.('party-notice', onOffer);
  document.removeEventListener('visibilitychange', count);
  clearTimeout(timer);
});

async function close(openSharing: boolean) {
  await tell();
  show.value = null;
  clock.set(false);
  await ipc?.invoke('party-notice:close', openSharing).catch(() => false);
}
async function decline() {
  clearTimeout(timer);
  declined = true;
  busy.value = true;
  failed.value = trying.value = false;
  const line = show.value;
  const slow = setTimeout(() => (trying.value = true), 4000);
  // a copy: the object behind the ref cannot be sent
  const saved = await ipc?.invoke('party-notice:decline', line && JSON.parse(JSON.stringify(line))).catch(() => null);
  clearTimeout(slow);
  busy.value = trying.value = false;
  // another line has come up meanwhile: this answer is not its answer
  if (!line || !show.value || offerText(show.value) !== offerText(line)) return;
  if (typeof saved === 'string') done.value = saved;
  // a "no" that did not arrive stays a "no": the line is never counted as seen after it
  else failed.value = true;
}
</script>

<template>
  <div v-if="show" class="pn" role="region" aria-label="Sharing" data-test="party-notice">
    <p role="status">
      {{ done || offerText(show) }}
      <span v-if="trying" class="failed">Not saved yet, trying again.</span>
      <span v-else-if="failed" class="failed">Not saved. Try again.</span>
    </p>
    <div class="acts">
      <button type="button" class="primary" data-test="party-notice-sharing" @click="close(true)">Settings</button>
      <button v-if="!done" type="button" :disabled="busy" data-test="party-notice-decline" @click="decline">Don't share</button>
      <button type="button" data-test="party-notice-ok" @click="close(false)">OK</button>
    </div>
  </div>
</template>

<style scoped>
.pn { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 14px; border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.12)); background: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 12%, transparent); font-size: 13px; }
.pn p { flex: 1 1 260px; margin: 0; }
.failed { color: #fca5a5; }
.acts { display: flex; gap: 8px; }
.acts button { padding: 4px 12px; border-radius: 4px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.2)); font-weight: 600; }
.acts button.primary { background: var(--th-acc, rgb(99, 102, 241)); border-color: transparent; color: var(--th-on-acc, white); }
.acts button:hover { filter: brightness(1.15); }
</style>
