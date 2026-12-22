<script setup lang="ts">
/** A person on foot: a neutral suit, our own drawing. */
import suit from './suit.webp';
import type { Person } from './rules/room';

defineProps<{ person: Person }>();
</script>

<template>
  <span class="fig" :class="person.state"><img class="suit" :src="suit" alt="" draggable="false" /></span>
</template>

<style scoped>
.fig { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 4% 4% 3%; background: radial-gradient(ellipse 70% 52% at 50% 52%, color-mix(in srgb, var(--c) 24%, transparent), transparent); }
.suit { flex: 1; min-height: 0; width: 100%; object-fit: contain; }
.dead .suit { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); }
.lost .suit { filter: grayscale(1) brightness(0.62); }
</style>
