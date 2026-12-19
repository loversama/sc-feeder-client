<script setup lang="ts">
/** Empty state of the widgets whose data stays on the player's own PC. */
import { useTelemetry } from '../useTelemetry';
defineProps<{ text: string }>();
const { own, row } = useTelemetry();
</script>

<template><div class="no"><p class="tl-empty">{{ own ? text : `Only ${row.name} sees this: it stays on their PC.` }}</p></div></template>

<style scoped>.no { height: 100%; display: grid; }</style>
