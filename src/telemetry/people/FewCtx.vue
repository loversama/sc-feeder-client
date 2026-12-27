<script setup lang="ts">
/**
 * The Pilot page's panels for somebody else: gives them what they read, from what that person shares and nothing
 * of the viewer's own.
 */
import { computed, inject, provide, ref, type ComputedRef } from 'vue';
import { KEY, type Aboard, type TelemetryCtx } from '../useTelemetry';
import type { Mate, Tile } from '../cams/rules/tiles';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import { flightTrip } from './flight-of';
import type { BoardEvent } from '../../../shared/telemetry/live-model';
import type { TrendSample } from '../../../shared/telemetry/page-types';

const props = defineProps<{ mate: Mate; tile: Tile; doing: Doing; trip?: Trip | null; trend?: TrendSample[]; events?: BoardEvent[]; place?: string; now: number }>();
const hovered = ref<string | null>(null);
const of = <T,>(get: () => T): ComputedRef<T> => computed(get);
// the page's own for what isn't about a person: models, names, links
const page = inject(KEY, null);
provide(KEY, {
  ...page,
  kit: of(() => null),
  wornAt: of(() => null),
  locked: of(() => false),
  row: of(() => props.mate.row),
  ship: of(() => props.tile.ship),
  // not known for them: their values come seconds apart
  highestG: of(() => null),
  trip: of(() => flightTrip(props.trip)),
  trend: of(() => props.trend ?? []),
  heard: of(() => ({ at: 0, silent: 0 })),
  events: of(() => props.events ?? []),
  situation: of(() => (props.tile.ship ? props.doing : null)),
  aboard: of((): Aboard[] => (props.tile.ship ? props.tile.mates.map((m) => ({ id: m.row.id, name: m.row.name, seat: m.row.seatId, self: false, level: m.row.condition === 'ok' ? '' : 'bad' })) : [])),
  personPlace: of(() => (props.place ? { id: '', name: props.place } : null)),
  local: of(() => null),
  own: of(() => false),
  now: of(() => props.now),
  hovered,
  watchCrew: () => () => {},
} as unknown as TelemetryCtx);
</script>

<template><slot /></template>
