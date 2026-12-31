<script setup lang="ts">
/** L, M or H beside an armour piece, by its class name. Nothing for what the game gives no weight class. */
import { computed } from 'vue';
import { armourWeight, WEIGHT_WORDS } from '../../shared/telemetry/armour-weight';

const props = defineProps<{ cls?: string | null }>();
const weight = computed(() => armourWeight(props.cls));
</script>

<template>
  <span v-if="weight" class="wt" :class="`wt-${weight}`" role="img" :aria-label="WEIGHT_WORDS[weight]" :title="WEIGHT_WORDS[weight]">{{ weight }}</span>
</template>

<style scoped>
/* one size for all three letters, so that what stands beside it stays in line */
.wt { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border: 1px solid; border-radius: 2px; font-size: 9.5px; font-weight: 800; line-height: 1; letter-spacing: 0; vertical-align: -2px; }
/* Default: three calm colours from light to strong, none of them one that means danger here */
.wt-L { color: #93dbe8; border-color: rgba(147, 219, 232, 0.6); }
.wt-M { color: #d3e0ff; border-color: #6f97ee; background: rgba(111, 151, 238, 0.34); }
.wt-H { color: #150f22; border-color: #bf9dfa; background: #bf9dfa; }
/* a maker's theme: its own colour, outlined, half filled, filled (tells them apart without colour as well) */
:global(:root[data-theme] .wt-L) { color: var(--th-acc-hi); border-color: var(--th-acc); background: transparent; }
:global(:root[data-theme] .wt-M) { color: var(--th-strong); border-color: var(--th-acc); background: color-mix(in srgb, var(--th-acc) 45%, var(--th-panel)); }
:global(:root[data-theme] .wt-H) { color: var(--th-on-acc); border-color: var(--th-acc-hi); background: var(--th-acc-hi); }
</style>
