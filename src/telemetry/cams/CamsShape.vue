<script setup lang="ts">
/** A person, gear not known: the grey shape. Without the models there is nothing, never somebody else's armour. */
import { ref, watch } from 'vue';
import { shapeOf } from '../figure/still';
import { bodyWaits, gearBuilt } from '../figure/built';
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
  <!-- this PC has not built the body yet: our own drawn shape holds its place -->
  <svg v-else-if="bodyWaits(body)" class="shape drawn" viewBox="0 0 100 240" aria-label="A person; the figure is not built yet">
    <circle cx="50" cy="24" r="15" />
    <path d="M38 42h24l14 8 8 62-9 2-9-46-2 40 5 46-4 78H55l-3-68h-4l-3 68H33l-4-78 5-46-2-40-9 46-9-2 8-62z" />
  </svg>
</template>

<style scoped>
.shape { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; object-position: var(--fig-at, 50% 50%); animation: in 0.25s ease-out; }
@keyframes in { from { opacity: 0; } }
.drawn { fill: #2c2b3a; stroke: #4b4966; stroke-width: 1.5; }
</style>
