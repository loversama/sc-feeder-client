<script setup lang="ts">
/**
 * Another player in the gear they share, as one still picture: for cards, where many stand together. `gear` is the
 * board's field as sent. `drawn(false)`: there is no true picture of them, so give the place to something else.
 * Readable from 60 px of height.
 */
import { useTelemetry } from '../useTelemetry';
import { useStill } from './still';
import { local3d } from './built';
import { bodyOf } from '../../../shared/telemetry/live-gear';

const props = defineProps<{ gear?: unknown }>();
const emit = defineEmits<{ (e: 'drawn', yes: boolean): void }>();

const { gearSource, realColours } = useTelemetry();
const src = useStill(() => [(local3d.value.on && props.gear) || null, bodyOf(props.gear), realColours.value], gearSource, (yes) => emit('drawn', yes));
</script>

<template>
  <img v-if="src" class="still" :src="src" alt="Their character in the gear they wear" />
</template>

<style scoped>
.still { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; object-position: var(--fig-at, 50% 50%); }
</style>
