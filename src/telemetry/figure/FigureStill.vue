<script setup lang="ts">
/**
 * Another player in the gear they share, as one still picture: for cards, where many stand together. `gear` is the
 * board's field as sent. `drawn(false)`: there is no true picture of them, so give the place to something else.
 * Readable from 60 px of height.
 */
import { computed, ref, watch } from 'vue';
import { useTelemetry } from '../useTelemetry';
import { stillOf } from './still';

const props = defineProps<{ gear?: unknown }>();
const emit = defineEmits<{ (e: 'drawn', yes: boolean): void }>();

const { gearSource, body, realColours } = useTelemetry();
const src = ref<string | null>(null);
// the board is read again and again: draw only when something in it differs
const wanted = computed(() => JSON.stringify([props.gear ?? null, body.value, realColours.value]));
let latest = 0;

watch(
  wanted,
  async () => {
    const run = ++latest;
    const still = props.gear ? await stillOf(props.gear, gearSource, body.value, realColours.value) : null;
    if (run !== latest) return;
    src.value = still;
    emit('drawn', !!still);
  },
  { immediate: true },
);
</script>

<template>
  <img v-if="src" class="still" :src="src" alt="Their character in the gear they wear" />
</template>

<style scoped>
.still { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; }
</style>
