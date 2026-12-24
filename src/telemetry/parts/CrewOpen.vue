<script setup lang="ts">
/**
 * One person aboard in full, over the page: the same view as on the body cam wall (CamsOpen), with their cam large,
 * the crew beside it to switch, their vitals, and the ship's own Flight panel. Back returns to the same page. Live where
 * their cam allows it.
 */
import { computed, onBeforeUnmount, watch } from 'vue';
import CamsOpen from '../cams/CamsOpen.vue';
import FlightWidget from '../widgets/FlightWidget.vue';
import { provideWallClock } from '../cams/rules/clock';
import type { Tile } from '../cams/rules/tiles';
import { useCrewMates } from '../crew-mates';
import { useCrewCams, wallMate } from './crew-wall';
import { useTelemetry } from '../useTelemetry';
import type { BoardEvent } from '../../../shared/telemetry/live-model';

const { opened, openPerson, camLive, ship, events, situation, watchCrew, watchCams, watchCamLive } = useTelemetry();
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
provideWallClock();
const mates = useCrewMates();
const m = computed(() => mates.value.find((x) => x.id === opened.value) ?? null);
const live = computed(() => (camLive.value?.status === 'live' && camLive.value.userId === m.value?.id ? camLive.value.image : null));

// watched only while this view is open
watch(() => (m.value?.canLive ? m.value.id : null), (id) => watchCamLive(id), { immediate: true });
onBeforeUnmount(() => watchCamLive(null));
// they left the ship: back to the page
watch(m, (now, before) => before && !now && (opened.value = null));

// the wall's parts know people by their row's id
const all = computed(() => mates.value.map(wallMate));
const who = computed(() => all.value.find((x) => x.row.id === m.value?.id) ?? null);
const tile = computed<Tile | null>(() => (who.value ? { id: 'crew', state: who.value.person.state, mates: all.value, ship: ship.value } : null));
const happened = computed<BoardEvent[]>(() => {
  if (!m.value) return [];
  if (m.value.self) return events.value;
  return m.value.events.map((e, i) => ({ id: `${i}-${e.at}`, type: 'log_crew', data: { tag: e.tag ?? '' }, at: e.at, severity: 'info', summary: e.text }) as unknown as BoardEvent);
});

const cams = useCrewCams(() => mates.value, () => (m.value && live.value ? { id: m.value.id, image: live.value } : null));
</script>

<template>
  <section v-if="m && who && tile" class="co" data-test="crew-open">
    <!-- the box the body cam wall puts round this view: all its layout rules ask for it -->
    <div class="focus">
      <CamsOpen :who="who" :tile="tile" :cams="cams" :events="happened" :state="situation ?? undefined" full :self="m.self" :more="m.person ? 'Open full telemetry' : ''" back="Back" @close="opened = null" @mate="opened = $event" @more="m.person && openPerson(m.person)">
        <template #lead><FlightWidget /></template>
      </CamsOpen>
    </div>
  </section>
</template>

<style scoped>
/* it scrolls inside its room and never runs under the line below */
.co { flex: 1; min-width: 0; min-height: 0; height: 100%; display: flex; flex-direction: column; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
.focus { flex: 1; min-height: 0; display: flex; flex-direction: column; container: focus / inline-size; }
@media (min-width: 768px) { .focus { container-type: size; } }
</style>
