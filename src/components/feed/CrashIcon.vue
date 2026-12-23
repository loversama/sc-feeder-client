<script setup lang="ts">
/** A ship coming down on the ground (the drawing's own icon). */
defineProps<{ size?: number }>();
</script>

<template>
  <svg :width="size ?? 15" :height="size ?? 15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18" /><path d="M5 4l9 9" /><path d="M15 7v7H8" /><path d="M17 17l3-2M7 17l-3-2" /></svg>
</template>
