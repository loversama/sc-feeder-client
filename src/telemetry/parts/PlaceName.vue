<script setup lang="ts">
/** A place from your own telemetry. A link to the map when the map knows it, plain text when not. */
import { computed } from 'vue';
import { resolvePlace } from '../../../shared/places';

const props = defineProps<{ id?: string; name: string }>();
const hit = computed(() => resolvePlace(props.id));
const title = computed(() => (hit.value?.match === 'area' ? `Show on the map, near ${hit.value.place.name}` : 'Show on the map'));
const open = () => void (window as any).voidlogTelemetry?.openPlace(props.id);
</script>

<template>
  <button v-if="hit" type="button" class="pn" :title="title" @click="open">{{ name }}</button>
  <template v-else>{{ name }}</template>
</template>

<style scoped>
.pn { all: unset; cursor: pointer; }
.pn:hover { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
.pn:focus-visible { outline: 2px solid var(--tl-acc); outline-offset: 2px; }
</style>
