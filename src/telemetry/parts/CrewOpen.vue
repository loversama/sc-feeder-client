<script setup lang="ts">
/**
 * One person aboard in full, over the page: the same view as on the body cam wall (CamsOpen), with their cam large,
 * the crew beside it to switch, their vitals, and the ship's own Flight panel. Back returns to the same page. Live where
 * their cam allows it.
 */
import { computed, onBeforeUnmount, shallowReactive, watch } from 'vue';
import CamsOpen from '../cams/CamsOpen.vue';
import FlightWidget from '../widgets/FlightWidget.vue';
import { provideWallClock } from '../cams/rules/clock';
import type { Cam } from '../cams/rules/cams';
import { fromRow } from '../cams/rules/room';
import type { Mate, Tile } from '../cams/rules/tiles';
import { useCrewMates, type Mate as CrewRow } from '../crew-mates';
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
const wall = (x: CrewRow): Mate => {
  // the seat as the Crew panel says it
  const row = { ...x.row, id: x.id, name: x.name, seat: x.seat, role: x.seat };
  return { row, person: fromRow(row, false) };
};
const all = computed(() => mates.value.map(wall));
const who = computed(() => all.value.find((x) => x.row.id === m.value?.id) ?? null);
const tile = computed<Tile | null>(() => (who.value ? { id: 'crew', state: who.value.person.state, mates: all.value, ship: ship.value } : null));
const happened = computed<BoardEvent[]>(() => {
  if (!m.value) return [];
  if (m.value.self) return events.value;
  return m.value.events.map((e, i) => ({ id: `${i}-${e.at}`, type: 'log_crew', data: { tag: e.tag ?? '' }, at: e.at, severity: 'info', summary: e.text }) as unknown as BoardEvent);
});

/** The cam pictures as the wall takes them. */
const cams = shallowReactive(new Map<string, Cam>());
const seen = new Map<string, string>();
let seq = 0;
function blobOf(url: string): Blob {
  const comma = url.indexOf(',');
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: url.slice(5, url.indexOf(';')) });
}
watch(() => mates.value.map((x) => [x.id, x.id === m.value?.id ? (live.value ?? x.image) : x.image, x.at] as const), (list) => {
  for (const [id, url, at] of list) {
    if (!url) {
      cams.delete(id);
      seen.delete(id);
    } else if (seen.get(id) !== url) {
      seen.set(id, url);
      try {
        cams.set(id, { kind: id === m.value?.id && live.value ? 'live' : 'still', at: id === m.value?.id && live.value ? Date.now() : (at ?? Date.now()), blob: blobOf(url), seq: ++seq });
      } catch {
        /* not a picture we can read */
      }
    }
  }
}, { immediate: true });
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
