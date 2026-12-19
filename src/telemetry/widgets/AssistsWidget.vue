<script setup lang="ts">
/** Flight-control assists (IFCS): active, armed (enabled but idle) or off. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import StatusList from './StatusList.vue';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const items = computed(() =>
  (ship.value?.ifcs ?? []).map((s) => ({ label: s.label, state: s.state, text: s.state === 'on' ? 'Active' : s.state === 'armed' ? 'Armed' : 'Off', title: s.state === 'armed' ? 'Enabled, not acting right now' : undefined })),
);
</script>

<template>
  <TlPanel title="Flight assists"><StatusList style="--min: 218px" :items="items" empty="Flight assists show here in a ship." /></TlPanel>
</template>
