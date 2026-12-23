<script setup lang="ts">
/** A person on foot in the gear they share, as a still picture; with no gear or no model of it, the grey shape. */
import { ref } from 'vue';
import FigureStill from '../figure/FigureStill.vue';
import CamsShape from './CamsShape.vue';
import type { Person } from './rules/room';

defineProps<{ person: Person; gear?: unknown }>();
/** null = still being drawn: the place stays empty, so that no shape jumps to armour a moment later. */
const drawn = ref<boolean | null>(null);
</script>

<template>
  <span class="fig" :class="person.state">
    <FigureStill v-if="gear" :gear="gear" @drawn="drawn = $event" />
    <CamsShape v-if="!gear || drawn === false" />
  </span>
</template>

<style scoped>
.fig { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 4% 4% 3%; background: radial-gradient(ellipse 70% 52% at 50% 52%, color-mix(in srgb, var(--c) 24%, transparent), transparent); }
/* small, on the wall: the grey shape lighter than in the opened view, and no glow behind it */
.fig:has(> .shape) { background: none; } .fig > .shape { filter: brightness(1.7); }
.fig > * { flex: 1; min-height: 0; width: 100%; }
.dead > * { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); }
.lost > * { filter: grayscale(1) brightness(0.62); } .lost > .shape { filter: grayscale(1) brightness(1.2); }
</style>
