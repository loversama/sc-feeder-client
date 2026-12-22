<script setup lang="ts">
/** A body cam picture, or the dark grey rectangle that reads NO SIGNAL, in the same box. It never says why. */
defineProps<{ image?: string | null }>();
</script>

<template>
  <span class="shot"><img v-if="image" :src="image" alt="" /><span v-else>NO SIGNAL</span></span>
</template>

<style scoped>
.shot { container-type: inline-size; display: grid; place-items: center; min-width: 0; min-height: 0; overflow: hidden; background: #26262d; }
img { width: 100%; height: 100%; object-fit: cover; }
span span { font-size: clamp(9.5px, 9cqw, 22px); font-weight: 700; letter-spacing: 0.06em; color: var(--tl-dim); white-space: nowrap; }
</style>
