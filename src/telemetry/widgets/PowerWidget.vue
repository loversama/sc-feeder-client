<script setup lang="ts">
/** On / off per system. The game sends no power levels, so there are no pips to show. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import StatusList from './StatusList.vue';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const items = computed(() => (ship.value?.power ?? []).map((p) => ({ label: p.label, state: p.on ? 'on' : 'off', text: p.on ? 'On' : 'Off' })));
const off = computed(() => items.value.filter((i) => i.state === 'off').length);
</script>

<template>
  <TlPanel title="Power" :tag="!items.length ? '' : off ? `${off} off` : 'All on'"><StatusList :items="items" empty="Power per system shows here in a ship." /></TlPanel>
</template>
