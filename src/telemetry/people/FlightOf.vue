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
/* a section of the panel, not a panel in a panel: no frame and no bar, a plain head with its slashes over a thin line */
.fl { min-width: 0; min-height: 0; height: 100%; container: fl / size; }
.fl :deep(.tl-panel) { padding: 0; background: none; clip-path: none; }
.fl :deep(.tl-panel > .in) { clip-path: none; background: none; }
.fl :deep(.tl-panel > .in > header) { height: 24px; gap: 8px; background: none; border-bottom: 1px solid var(--tl-line-soft); }
.fl :deep(.tl-panel > .in > header > .mk) { display: none; }
.fl :deep(.tl-panel > .in > header > h3) { font-size: 11px; letter-spacing: 0.1em; }
.fl :deep(.tl-panel > .in > .body) { padding: 8px 14px 6px; overflow: hidden; }
.fl :deep(.w), .fl :deep(.fw) { overflow: hidden; }
/* the cells stand in one row, or two by two: never three and one */
.fl :deep(.fw .cells) { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: minmax(0, 1fr); }
@container fl (max-width: 275px) { .fl :deep(.fw .cells) { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } .fl :deep(.hero .tl-k) { letter-spacing: 0.02em; } .fl :deep(.hero .tl-k svg) { display: none; } }
@container fl (max-width: 200px) { .fl :deep(.jump .hero) { padding-inline: 2px; } .fl :deep(.jump .hero .tl-v) { font-size: 17px; } .fl :deep(.jump .hero small) { font-size: 10px; margin-left: 1px; } }
/* too low for all of it: whole rows are left out, the least needed first */
@container fl (max-height: 164px) { .fl :deep(.fw .cells) { display: none; } }
@container fl (max-height: 234px) and (max-width: 275px) { .fl :deep(.fw .cells) { display: none; } }
@container fl (max-height: 149px) { .fl :deep(.fw .bars), .fl :deep(.fw.jump .course) { display: none; } }
@container fl (max-height: 114px) { .fl :deep(.fw .modes) { display: none; } }
</style>
