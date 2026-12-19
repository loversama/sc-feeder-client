<script setup lang="ts">
/** Your place aboard: seat, role, doors, lights, when you boarded. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import FactsList from './FactsList.vue';
import { agoText, clockTime, enumShort, titleCase } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { row, ship, now } = useTelemetry();
const items = computed(() => {
  const s = ship.value;
  if (!s) return [];
  const v = row.value.live.snapshot?.vehicle?.state ?? {};
  const r = row.value;
  return [
    { label: 'Role', value: r.role || '—' },
    ...(r.seat && r.seat !== r.role ? [{ label: 'Seat', value: r.seat }] : []),
    ...(r.boardedAt ? [{ label: 'Aboard since', value: `${clockTime(r.boardedAt)} (${agoText(now.value, r.boardedAt)})` }] : []),
    { label: 'Doors', value: [titleCase(enumShort(v.doors?.open_state)), enumShort(v.doors?.lock_state)].filter(Boolean).join(', ') || '—' },
    { label: 'Lights', value: v.lights_enabled === true ? 'On' : 'Off' },
  ];
});
</script>

<template>
  <TlPanel title="Aboard" :tag="ship?.maker ?? ''"><FactsList :items="items" empty="Seat, doors and lights show here aboard a ship." /></TlPanel>
</template>
