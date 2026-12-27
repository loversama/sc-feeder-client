<script setup lang="ts">
/** Segmented bar. null = no reading: an empty track. Moves with a transform, so it never triggers layout. */
defineProps<{ pct: number | null; tone?: string; color?: string }>();
</script>

<template>
  <div class="tl-bar th-bar" :class="tone" :style="color ? { '--bar': color } : undefined">
    <i :style="{ transform: `scaleX(${Math.max(0, Math.min(100, pct ?? 0)) / 100})` }" />
  </div>
</template>
