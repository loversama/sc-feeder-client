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

/** `panel`: the Pilot page's panel itself, with its own header; without it a part of somebody's panel. */
const props = defineProps<{ ship: Ship; trip?: Trip | null; speeds?: Speeds; panel?: boolean }>();
const source = computed(() => flightSource(props.ship, props.trip, props.speeds));
/** For the arrival time. */
const now = ref(Date.now());
onBeforeUnmount(useWallClock().look((t) => t - now.value > 900 && (now.value = t)));
provide(KEY, {
  ship: computed(() => source.value.ship),
  // not known for them: their values come seconds apart
  highestG: computed(() => null),
  trip: computed(() => source.value.trip),
  trend: computed(() => source.value.trend),
  local: computed(() => source.value.local),
  own: computed(() => source.value.own),
  heard: computed(() => ({ at: 0, silent: 0 })),
  now,
} as unknown as TelemetryCtx);
</script>

<template>
  <div v-if="panel" class="fp"><FlightWidget /></div>
  <div v-else class="fl"><FlightWidget brief /></div>
</template>

<style scoped>
.fp { min-width: 0; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); container: fp / size; }
/* a low box: everything closer together, so that nothing has to scroll */
@container fp (max-height: 300px) {
  .fp :deep(.sec > .void-panel-b), .fp :deep(.sec > .in > .body) { padding-block: 6px; }
  .fp :deep(.fw) { gap: 3px; }
  .fp :deep(.fw:not(.jump) .hero) { padding-top: 0; justify-content: center; }
  .fp :deep(.fw:not(.jump) .hero .tl-v) { font-size: 24px; }
  .fp :deep(.fw .modes > *) { padding-block: 2px; }
  .fp :deep(.fw .bars) { padding-block: 2px 0; gap: 1px 10px; }
  .fp :deep(.fw .cells > div) { padding-block: 1px; }
  .fp :deep(.fw .cells dd) { margin-top: 0; font-size: 14px; }
}
.fl { min-width: 0; min-height: 0; container: fl / size; }
.fl :deep(.sec) { padding: 0 14px 6px 0; box-sizing: border-box; }
.fl :deep(.w), .fl :deep(.fw) { overflow: hidden; }
/* no box inside the panel */
.fl :deep(.fw .cells) { background: none; border: 0; border-top: 1px solid var(--tl-line-soft); }
.fl :deep(.fw .cells > div) { background: none; padding-inline: 0 6px; }
/* the panel's own header says it already */
.fl.said :deep(.sec > header .tag) { display: none; }
/* the cells stand in one row, or two by two: never three and one */
.fl :deep(.fw .cells) { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: minmax(0, 1fr); }
@container fl (max-width: 275px) { .fl :deep(.fw .cells) { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } .fl :deep(.hero .tl-k) { letter-spacing: 0.02em; } .fl :deep(.hero .tl-k svg) { display: none; } }
@container fl (max-width: 200px) { .fl :deep(.jump .hero) { padding-inline: 2px; } .fl :deep(.jump .hero .tl-v) { font-size: 17px; } .fl :deep(.jump .hero small) { font-size: 10px; margin-left: 1px; } }
/* too low for all of it: whole rows are left out, the least needed first */
@container fl (max-height: 169px) { .fl :deep(.fw .cells) { display: none; } }
@container fl (max-height: 234px) and (max-width: 275px) { .fl :deep(.fw .cells) { display: none; } }
@container fl (max-height: 149px) { .fl :deep(.fw .bars), .fl :deep(.fw.jump .course) { display: none; } }
@container fl (max-height: 114px) { .fl :deep(.fw .modes) { display: none; } }
@container fl (max-height: 80px) { .fl :deep(.fw:not(.jump) .hero) { padding-top: 0; } .fl :deep(.fw:not(.jump) .hero .tl-v) { font-size: 22px; } }
@container fl (max-height: 62px) { .fl :deep(.sec) { display: none; } }
</style>
