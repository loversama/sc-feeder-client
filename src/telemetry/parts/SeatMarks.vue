<script setup lang="ts">
/**
 * The seats of a ship on its dial (same box as ShipScope): one circle each, filled where somebody we know of sits.
 * The names are only the hover text here; the crew list says them in full.
 */
import { computed } from 'vue';
import { seatId, type Seat } from '../../../shared/telemetry/seats';
import { dialOf } from '../../../shared/themes/dials';
import { themeId } from './theme-id';
import type { Aboard } from '../useTelemetry';

const props = defineProps<{ seats: Seat[]; people: Aboard[]; hot?: string | null }>();
const emit = defineEmits<{ hover: [id: string | null] }>();
// a maker's dial may draw the ship smaller: its seats move with it
const size = computed(() => dialOf(themeId.value)?.ship ?? 1);
const onShip = (n: number) => 100 + (n - 100) * size.value;
const marks = computed(() => props.seats.map((s) => ({ ...s, x: onShip(s.x), y: onShip(s.y), who: props.people.find((p) => seatId(p.seat) === s.id) })));
</script>

<template>
  <svg class="sm" viewBox="-17 -17 234 234" role="group" aria-label="Seats">
    <circle
      v-for="m in marks" :key="m.id" :cx="m.x" :cy="m.y" :class="[m.who?.level, { on: m.who, you: m.who?.self, hot: m.who && hot === m.who.id }]"
      @mouseenter="m.who && emit('hover', m.who.id)" @mouseleave="m.who && emit('hover', null)"
    ><title>{{ m.who ? `${m.name}: ${m.who.name}` : m.name }}</title></circle>
  </svg>
</template>

<style scoped>
.sm { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
/* small rings in the look's colour, not two bright eyes on the nose; white is only the one pointed at */
circle { --c: var(--tl-acc); r: 2px; pointer-events: all; fill: color-mix(in srgb, var(--tl-bg) 55%, transparent); stroke: var(--c); stroke-width: 0.8; }
.on { r: 2.6px; fill: var(--c); stroke: var(--tl-bg); stroke-width: 0.9; }
.you { --c: var(--tl-acc-hi); }
.warn { --c: var(--tl-warn); }
.bad { --c: var(--tl-bad); }
.hot { stroke: #fff; stroke-width: 1.6; }
</style>
