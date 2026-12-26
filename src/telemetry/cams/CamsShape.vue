<script setup lang="ts">
/** A person, gear not known: the grey shape. Without the models there is nothing, never somebody else's armour. */
import { ref, watch } from 'vue';
import { shapeOf } from '../figure/still';
import { gearBuilt } from '../figure/built';
import { useTelemetry } from '../useTelemetry';

const { gearSource, body } = useTelemetry();
const src = ref<string | null>(null);
watch([body, gearBuilt], async ([b], [was]) => {
  const shape = await shapeOf(gearSource, b);
  if (b === body.value) src.value = shape ?? (b === was ? src.value : null);
}, { immediate: true });
</script>

<template>
  <img v-if="src" class="shape" :src="src" alt="A person whose gear is not known" />
</template>

<style scoped>
.shape { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; object-position: var(--fig-at, 50% 50%); animation: in 0.25s ease-out; }
@keyframes in { from { opacity: 0; } }
</style>
