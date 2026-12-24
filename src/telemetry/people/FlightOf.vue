<script setup lang="ts">
/** The Pilot page's Flight panel for somebody else's ship. It gets what `flightSource` gives, never the page's own data. */
import { computed, provide, ref } from 'vue';
import FlightWidget from '../widgets/FlightWidget.vue';
import { KEY, type TelemetryCtx } from '../useTelemetry';
import { useWallClock } from '../cams/rules/clock';
import type { Ship } from '../../../shared/telemetry/live-model';
import type { Trip } from '../cams/rules/ship-trip';
import { flightSource, type Speeds } from './flight-of';
import { onBeforeUnmount } from 'vue';

const props = defineProps<{ ship: Ship; trip?: Trip | null; speeds?: Speeds }>();
const source = computed(() => flightSource(props.ship, props.trip, props.speeds));
/** For the arrival time. */
const now = ref(Date.now());
onBeforeUnmount(useWallClock().look((t) => t - now.value > 900 && (now.value = t)));
provide(KEY, {
  ship: computed(() => source.value.ship),
  trip: computed(() => source.value.trip),
  trend: computed(() => source.value.trend),
  local: computed(() => source.value.local),
  own: computed(() => source.value.own),
  now,
} as unknown as TelemetryCtx);
</script>

<template><div class="fl"><FlightWidget brief /></div></template>

<style scoped>
/* a section of the panel, not a panel in a panel: the frame goes, the head stays as a divider */
.fl { min-width: 0; min-height: 0; height: 100%; }
.fl :deep(.tl-panel) { padding: 0; background: none; clip-path: none; }
.fl :deep(.tl-panel > .in) { clip-path: none; background: none; }
.fl :deep(.tl-panel > .in > header) { height: 26px; border-top: 1px solid color-mix(in srgb, var(--p) 32%, transparent); }
.fl :deep(.tl-panel > .in > .body) { padding: 10px 14px 10px; }
/* the cells stand in one row, or two by two: never three and one */
.fl :deep(.fw .cells) { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: minmax(0, 1fr); }
@container (max-width: 275px) { .fl :deep(.fw .cells) { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.fl { container-type: inline-size; }
</style>
