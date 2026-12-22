<script setup lang="ts">
/**
 * Who is in this ship: you, then everybody aboard who shares with you, each with their body cam, seat and vitals.
 * A click opens one of them over the page. During a quantum jump the trip stands above them.
 * Readable from 220 x 90; more people than fit scroll.
 */
import { computed, onBeforeUnmount } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import CamShot from '../parts/CamShot.vue';
import CrewVitals from '../parts/CrewVitals.vue';
import TripLine from '../parts/TripLine.vue';
import { useCrewMates } from '../crew-mates';
import { useTelemetry } from '../useTelemetry';

const { opened, hovered, own, looking, local, now, watchCrew, watchCams } = useTelemetry();
const jump = computed(() => (['travelling', 'arrived', 'interrupted'].includes(local.value?.trip?.stage ?? '') ? local.value!.trip! : null));
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
const mates = useCrewMates();
const n = computed(() => mates.value.length);
</script>

<template>
  <TlPanel title="Crew" :tag="n > 1 ? `${n} aboard` : ''">
    <div v-if="n" class="crew">
      <TripLine v-if="jump" class="trip" :trip="jump" :now="now" :spool="local?.quantum?.spool ?? 0" :calibration="local?.quantum?.calibration ?? 0" data-test="crew-trip" />
      <button v-for="m in mates" :key="m.id" type="button" class="mate" :class="[m.row.condition, { hot: hovered === m.id, self: m.self }]" :aria-label="`Open ${m.name}`" data-test="crew-mate" @click="opened = m.id" @mouseenter="hovered = m.id" @mouseleave="hovered = null">
        <span class="in">
          <CamShot v-if="!m.self" class="pic" :image="m.image" />
          <span class="who"><b>{{ m.name }}</b><small>{{ m.seat }}</small></span>
          <span class="vit"><CrewVitals :row="m.row" :running="looking" /></span>
        </span>
      </button>
      <p v-if="n === 1 && own" class="alone">Others aboard show here when they share with you.</p>
    </div>
    <p v-else class="tl-empty">The crew shows here in a ship.</p>
  </TlPanel>
</template>

<style scoped>
.crew { height: 100%; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 5px; }
.mate.self { flex: 0 0 76px; }
.mate { container: mate / size; flex: 1 1 0; min-height: 72px; max-height: 300px; padding: 0; text-align: left; font: inherit; color: inherit; background: color-mix(in srgb, var(--tl-raise) 62%, transparent); border: 0; box-shadow: inset 2px 0 0 transparent; --trace-bg: #18181e; cursor: pointer; }
.in { height: 100%; display: grid; grid-template: auto auto / clamp(78px, min(30cqw, 150cqh), 176px) minmax(0, 1fr); align-content: center; align-items: center; gap: 4px 10px; padding: 5px 8px 5px 6px; }
.mate.downed, .mate.dead { box-shadow: inset 2px 0 0 var(--tl-bad); }
.mate.hot { outline: 1px solid var(--tl-acc); outline-offset: -1px; }
.pic { grid-row: 1 / -1; aspect-ratio: 16 / 9; }
.who { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 8px; min-width: 0; line-height: 1.2; }
.who b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14.5px; color: var(--tl-strong); }
.who small { font-size: 12px; color: var(--tl-dim); white-space: nowrap; }
.vit { display: block; min-width: 0; height: 40px; }
/* your own card has no camera box */
.self .in { grid-template: auto 40px / minmax(0, 1fr); }
/* a tall card: the picture across it */
@container mate (min-height: 140px) {
  .in { grid-template: minmax(0, 1fr) auto 40px / minmax(0, 1fr); align-content: stretch; }
  .pic { grid-row: auto; aspect-ratio: auto; height: 100%; }
}
.trip { flex: none; padding: 2px 6px 6px; }
/* never a cut word: a long time or place takes a second line */
.trip :deep(.row) { flex-wrap: wrap; }
.trip :deep(.row span) { white-space: normal; overflow: visible; }
.alone { margin: 4px 0 0; font-size: 12.5px; color: var(--tl-faint); }
@container mate (max-width: 209px) { .pic { display: none; } .in { grid-template-columns: minmax(0, 1fr); } }
</style>
