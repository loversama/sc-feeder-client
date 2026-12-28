<script setup lang="ts">
/** A missile is coming: a small missile in a red ring, flashing twice a second; steady where nothing may move. */
defineProps<{ calm?: boolean }>();
</script>

<template>
  <span class="missile" :class="{ calm }" role="img" aria-label="Missile incoming" data-test="missile">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.8" />
      <path d="M12 4.2c1.8 1.5 2.3 3.2 2.3 5V15l2.5 2.6v2.8l-2.9-1.6h-3.8l-2.9 1.6v-2.8L9.7 15V9.2c0-1.8.5-3.5 2.3-5z" transform="rotate(45 12 12)" />
    </svg>
  </span>
</template>

<style scoped>
.missile { display: block; width: 16px; height: 16px; animation: missile-flash 0.5s steps(1) infinite; }
.missile.calm { animation: none; }
svg { display: block; width: 100%; height: 100%; overflow: visible; }
circle { fill: rgba(239, 68, 68, 0.3); stroke: #ff4d4d; stroke-width: 2.2; }
path { fill: #fff; }
@keyframes missile-flash { 50% { opacity: 0.15; } }
@media (prefers-reduced-motion: reduce) { .missile { animation: none; } }
</style>
