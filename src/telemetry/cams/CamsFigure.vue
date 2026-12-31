<script setup lang="ts">
/** A person on foot in the gear they share, as a still picture; in 2D, with no gear or no model of it, the drawn person. */
import { computed, ref } from 'vue';
import FigureStill from '../figure/FigureStill.vue';
import CamsShape from './CamsShape.vue';
import { local3d } from '../figure/built';
import { kitFromGear } from '../../../shared/telemetry/live-gear';
import { useBodyOf } from './self-body';
import type { Person } from './rules/room';

const props = defineProps<{ person: Person; gear?: unknown }>();
const body = useBodyOf(() => ({ id: props.person.id, gear: props.gear }));
/** The hurt limbs they share: in 2D too. */
const injuries = computed(() => kitFromGear(props.gear, () => '')?.injuries);
/** null = still being drawn: the place stays empty, so that no shape jumps to armour a moment later. */
const drawn = ref<boolean | null>(null);
</script>

<template>
  <span class="fig" :class="person.state">
    <FigureStill v-if="gear && local3d.on" :gear="gear" @drawn="drawn = $event" />
    <CamsShape v-if="!gear || !local3d.on || drawn === false" :body="body" :injuries="injuries" :known="!!gear" />
  </span>
</template>

<style scoped>
.fig { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 0 4% 3%; background: radial-gradient(ellipse 70% 52% at 50% 52%, color-mix(in srgb, var(--c) 24%, transparent), transparent); }
/* the drawn person has no glow behind it */
.fig:has(> .shape) { background: none; }
.fig > * { flex: 1; min-height: 0; width: 100%; }
.dead > * { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); }
.lost > * { filter: grayscale(1) brightness(0.62); } .lost > .shape { filter: grayscale(1); }
</style>
