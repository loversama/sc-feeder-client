<script setup lang="ts">
/**
 * The one line that must have been seen before VOIDLOG ever types /showlocation (electron/modules/location).
 * A banner in the feed or the big window, until answered. "Turn off" turns the automatic part off for good.
 */
import { onMounted, onUnmounted, ref } from 'vue';

const ipc = (window as any).ipcRenderer;
/** Which of the two lines are due; null = nothing to say. */
const show = ref<{ auto: boolean; sharing: boolean } | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;

/** Tells the app only when this window is really on screen; asks again until it was. */
async function look() {
  const state = await ipc?.invoke('location:auto').catch(() => null);
  show.value = state?.notice ?? null;
  if (show.value && document.visibilityState === 'visible' && (await ipc.invoke('location:notice-seen').catch(() => false))) stop();
}
const stop = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

onMounted(() => {
  void look();
  timer = setInterval(look, 3000);
});
onUnmounted(stop);

async function answer(a: 'ok' | 'off') {
  stop();
  show.value = null;
  await ipc?.invoke('location:notice-answer', a).catch(() => false);
}
</script>

<template>
  <div v-if="show" class="ln" role="region" aria-label="Automatic /showlocation">
    <p>
      <span v-if="show.auto">VOIDLOG types /showlocation in the game's chat for you; RSI's terms don't allow macro programs.</span>
      <span v-if="show.sharing"> The people who already see your location now see it exactly.</span>
    </p>
    <div class="acts">
      <button type="button" @click="answer('ok')">OK</button>
      <button v-if="show.auto" type="button" @click="answer('off')">Turn off</button>
    </div>
  </div>
</template>

<style scoped>
.ln { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 14px; border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.12)); background: rgba(234, 179, 8, 0.12); font-size: 13px; }
.ln p { flex: 1 1 280px; margin: 0; }
.acts { display: flex; gap: 8px; }
.acts button { padding: 4px 12px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.2); font-weight: 600; }
.acts button:hover { filter: brightness(1.15); }
</style>
