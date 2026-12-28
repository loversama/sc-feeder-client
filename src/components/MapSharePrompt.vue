<script setup lang="ts">
/**
 * The one-time question about the VOIDLOG map, offered by the main process (electron/modules/map-share-prompt.ts).
 * A banner in this window, never a dialog over the game. It changes no setting: "Choose…" opens Settings > Sharing.
 */
import { onMounted, onUnmounted, ref } from 'vue';

const ipc = (window as any).ipcRenderer;
const show = ref(false);
const onOffer = (_e: unknown, on: boolean) => (show.value = on === true);

onMounted(async () => {
  ipc?.on('map-share-prompt', onOffer);
  show.value = (await ipc?.invoke('map-share-prompt:get').catch(() => false)) === true;
});
onUnmounted(() => ipc?.off?.('map-share-prompt', onOffer));

async function answer(a: 'choose' | 'later') {
  show.value = false;
  await ipc?.invoke('map-share-prompt:answer', a).catch(() => false);
}
</script>

<template>
  <div v-if="show" class="msp" role="region" aria-label="Show yourself on the VOIDLOG map">
    <p>Show your location and quantum jumps to your org mates on the VOIDLOG map? You choose which orgs.</p>
    <div class="acts">
      <button type="button" class="primary" @click="answer('choose')">Choose…</button>
      <button type="button" @click="answer('later')">Not now</button>
    </div>
  </div>
</template>

<style scoped>
.msp { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 14px; border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.12)); background: color-mix(in srgb, var(--th-acc, rgb(99, 102, 241)) 12%, transparent); font-size: 13px; }
.msp p { flex: 1 1 280px; margin: 0; }
.acts { display: flex; gap: 8px; }
.acts button { padding: 4px 12px; border-radius: 4px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.2)); font-weight: 600; }
.acts button.primary { background: var(--th-acc, rgb(99, 102, 241)); border-color: transparent; color: var(--th-on-acc, white); }
.acts button:hover { filter: brightness(1.15); }
</style>
