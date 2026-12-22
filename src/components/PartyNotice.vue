<script setup lang="ts">
/**
 * Shown once, when the player is first in a party in the game (electron/modules/party-watch.ts). The server
 * starts sharing with the party only after it hears that this line was seen.
 */
import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import { PARTY_NOTICE_TEXT } from '../../shared/party-default';

const ipc = (window as any).ipcRenderer;
const show = ref(false);
const failed = ref(false);
/** How long the line has to be on screen before it counts as seen. A click on it counts too. */
const SEEN_MS = 5000;
let told = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function tell() {
  clearTimeout(timer);
  if (told || !show.value) return;
  told = true;
  if ((await ipc?.invoke('party-notice:shown').catch(() => false)) !== true) told = false;
}
/** Counts only while the window can be seen; hiding it starts the count again. */
function count() {
  clearTimeout(timer);
  if (!told && show.value && document.visibilityState === 'visible') timer = setTimeout(tell, SEEN_MS);
}
async function offer(on: boolean) {
  // Once it counted, it stays until the player closes it.
  if (!on && told) return;
  show.value = on;
  await nextTick();
  count();
}
const onOffer = (_e: unknown, on: boolean) => void offer(on === true);

onMounted(async () => {
  ipc?.on('party-notice', onOffer);
  document.addEventListener('visibilitychange', count);
  void offer((await ipc?.invoke('party-notice:get').catch(() => false)) === true);
});
onUnmounted(() => {
  ipc?.off?.('party-notice', onOffer);
  document.removeEventListener('visibilitychange', count);
  clearTimeout(timer);
});

async function close(openSharing: boolean) {
  await tell();
  show.value = false;
  await ipc?.invoke('party-notice:close', openSharing).catch(() => false);
}
async function decline() {
  clearTimeout(timer);
  failed.value = false;
  if ((await ipc?.invoke('party-notice:decline').catch(() => false)) !== true) {
    failed.value = true;
    return;
  }
  show.value = false;
}
</script>

<template>
  <div v-if="show" class="pn" role="region" aria-label="Party sharing" data-test="party-notice">
    <p>{{ PARTY_NOTICE_TEXT }}<span v-if="failed" class="failed"> Not saved. Try again.</span></p>
    <div class="acts">
      <button type="button" class="primary" data-test="party-notice-sharing" @click="close(true)">Sharing</button>
      <button type="button" data-test="party-notice-decline" @click="decline">Don't share</button>
      <button type="button" data-test="party-notice-ok" @click="close(false)">OK</button>
    </div>
  </div>
</template>

<style scoped>
.pn { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 14px; border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.12)); background: rgba(99, 102, 241, 0.12); font-size: 13px; }
.pn p { flex: 1 1 260px; margin: 0; }
.acts { display: flex; gap: 8px; }
.failed { color: #fca5a5; }
.acts button { padding: 4px 12px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.2); font-weight: 600; }
.acts button.primary { background: rgb(99, 102, 241); border-color: transparent; color: white; }
.acts button:hover { filter: brightness(1.15); }
</style>
