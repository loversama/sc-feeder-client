<script setup lang="ts">
/** One click from the feed to your own telemetry. The dot is lit while the game is sending. */
import { onBeforeUnmount, onMounted, ref } from 'vue';

const live = ref(false);
let off: (() => void) | undefined;
onMounted(async () => {
  off = window.voidlogTelemetry?.onLive((v) => (live.value = v));
  live.value = (await window.voidlogTelemetry?.live().catch(() => false)) ?? false;
});
onBeforeUnmount(() => off?.());
const open = () => window.voidlogTelemetry?.open(null);
</script>

<template>
  <button type="button" class="tb" :class="{ live }" :title="live ? 'Your telemetry is live: open it' : 'Open your telemetry'" @click="open">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12h4l2.5-6 4 12 2.5-6h6" /></svg>Telemetry<i aria-hidden="true" />
  </button>
</template>

<style scoped>
.tb { margin: 0 0 5px auto; display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px; font-size: 12px; font-weight: 700; color: var(--th-acc-hi, #c9c9ff); background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 14%, transparent); border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 45%, transparent); cursor: pointer; white-space: nowrap; }
.tb:hover { background: var(--th-acc, #8484fc); border-color: var(--th-acc, #8484fc); color: var(--th-on-acc, #0b0b0e); }
.tb:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
i { width: 6px; height: 6px; border-radius: 50%; background: #5d5d6b; }
.live i { background: #4ade80; }
</style>
