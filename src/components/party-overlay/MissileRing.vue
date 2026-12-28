<script setup lang="ts">
/** A missile is coming: a small missile in a red ring, flashing twice a second; steady where nothing may move. */
import { ICON } from '../../../shared/telemetry/systems';

defineProps<{ calm?: boolean }>();
</script>

<template>
  <span class="missile" :class="{ calm }" role="img" aria-label="Missile incoming" data-test="missile">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.8" /><path :d="ICON.missile" transform="translate(3.6 3.6) scale(0.7)" /></svg>
  </span>
</template>

<style scoped>
.missile { display: block; width: 14px; height: 14px; animation: missile-flash 0.5s steps(1) infinite; }
.missile.calm { animation: none; }
svg { display: block; width: 100%; height: 100%; fill: none; stroke: #ff4d4d; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
circle { fill: rgba(239, 68, 68, 0.28); }
@keyframes missile-flash { 50% { opacity: 0.15; } }
@media (prefers-reduced-motion: reduce) { .missile { animation: none; } }
</style>
