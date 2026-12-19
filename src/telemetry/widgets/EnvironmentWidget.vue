<script setup lang="ts">
/** What the suit's sensors read outside. */
import TlPanel from '../parts/TlPanel.vue';
import FactsList from './FactsList.vue';
import { useTelemetry } from '../useTelemetry';

const { row } = useTelemetry();
</script>

<template>
  <TlPanel title="Surroundings"><FactsList :items="row.env" empty="No suit readings yet." /></TlPanel>
</template>
