<script setup lang="ts">
/**
 * Shown once, when the player is first in a party in the game (electron/modules/party-watch.ts). The server
 * starts sharing with the party only after it hears that this line was on screen.
 */
import { nextTick, onMounted, onUnmounted, ref } from 'vue';
import { PARTY_NOTICE_TEXT } from '../../shared/party-default';

const ipc = (window as any).ipcRenderer;
const show = ref(false);
let told = false;

async function tell() {
  if (told || !show.value || document.visibilityState !== 'visible') return;
  told = true;
  if ((await ipc?.invoke('party-notice:shown').catch(() => false)) !== true) told = false;
}
async function offer(on: boolean) {
  // Once on screen it stays until the player closes it.
  if (!on && told) return;
  show.value = on;
  await nextTick();
  void tell();
}
const onOffer = (_e: unknown, on: boolean) => void offer(on === true);

onMounted(async () => {
  ipc?.on('party-notice', onOffer);
  document.addEventListener('visibilitychange', tell);
  void offer((await ipc?.invoke('party-notice:get').catch(() => false)) === true);
});
onUnmounted(() => {
  ipc?.off?.('party-notice', onOffer);
  document.removeEventListener('visibilitychange', tell);
});

async function close(openSharing: boolean) {
  show.value = false;
  await ipc?.invoke('party-notice:close', openSharing).catch(() => false);
}
</script>

<template>
  <div v-if="show" class="pn" role="region" aria-label="Party sharing" data-test="party-notice">
    <p>{{ PARTY_NOTICE_TEXT }}</p>
    <div class="acts">
      <button type="button" class="primary" data-test="party-notice-sharing" @click="close(true)">Sharing</button>
      <button type="button" data-test="party-notice-ok" @click="close(false)">OK</button>
    </div>
  </div>
</template>

<style scoped>
.pn { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 14px; border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.12)); background: rgba(99, 102, 241, 0.12); font-size: 13px; }
.pn p { flex: 1 1 260px; margin: 0; }
.acts { display: flex; gap: 8px; }
.acts button { padding: 4px 12px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.2); font-weight: 600; }
.acts button.primary { background: rgb(99, 102, 241); border-color: transparent; color: white; }
.acts button:hover { filter: brightness(1.15); }
</style>
