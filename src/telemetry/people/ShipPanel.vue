<script setup lang="ts">
/** A ship with its crew: compass and shields, the Flight panel, and everybody aboard with a small cam and their vitals. */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import CamsBar from '../cams/CamsBar.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CardFoot from '../parts/CardFoot.vue';
import ShipScope from '../parts/ShipScope.vue';
import CrewRow from './CrewRow.vue';
import FlightOf from './FlightOf.vue';
import type { Speeds } from './flight-of';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import { newestText, type Note } from '../cams/rules/note';
import { WORD } from '../cams/rules/room';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Tile } from '../cams/rules/tiles';
import { lvlHull, shieldFaceColor } from '../../../shared/telemetry/live-model';
const props = withDefaults(defineProps<{ tile: Tile; cams: Map<string, Cam>; notes: Map<string, Note>; doing?: Doing; trip?: Trip | null; /** by tile */ speeds?: Map<string, Speeds>; picture?: 'auto' | 'camera' | 'ship'; effect?: boolean; now: number }>(), { doing: () => CALM, trip: null, speeds: undefined, picture: 'auto', effect: false });
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();
const ship = computed(() => props.tile.ship!);
const mates = computed(() => props.tile.mates);
const n = computed(() => mates.value.length);
const hurt = computed(() => mates.value.find((m) => m.person.state === 'down' || m.person.state === 'dead') ?? mates.value.find((m) => m.person.state === 'hurt'));
const problem = computed(() => props.doing.problems[0]);
const tag = computed(() => [hurt.value ? `${hurt.value.row.name} ${WORD[hurt.value.person.state]}` : problem.value?.title, `${n.value} aboard`].filter(Boolean).join(' · '));
const tone = computed(() => (hurt.value?.person.state === 'down' || problem.value?.level === 'bad' ? 'bad' : hurt.value || problem.value ? 'warn' : 'acc'));
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value.faces[i], why: props.doing.faces[i] })));
const guns = computed(() => { const w = ship.value.weapons; return [w.reduce((a, x) => a + (x.state === 'ready' ? x.count : 0), 0), w.reduce((a, x) => a + x.count, 0)]; });
const last = computed(() => newestText(mates.value.map((m) => m.row.id), props.notes, props.now));
const contract = computed(() => mates.value.find((m) => m.extra?.contract)?.extra?.contract);
/** Rows of crew the box holds, each at least this high; what does not fit is counted in the last row. */
const ROW = 52, GAP = 8, PAD = 20;
const crewBox = ref<HTMLElement | null>(null);
const size = ref({ h: 0, cols: 1 });
let watcher: ResizeObserver | undefined;
watch(crewBox, (el) => {
  watcher?.disconnect();
  if (!el || typeof ResizeObserver !== 'function') return;
  (watcher = new ResizeObserver(() => (size.value = { h: el.clientHeight - PAD, cols: getComputedStyle(el).gridTemplateColumns.split(' ').length }))).observe(el);
});
onBeforeUnmount(() => watcher?.disconnect());
const fit = computed(() => (size.value.h > 0 ? Math.max(1, Math.floor((size.value.h + GAP) / (ROW + GAP))) * size.value.cols : mates.value.length));
const shown = computed(() => (mates.value.length > fit.value ? mates.value.slice(0, Math.max(0, fit.value - 1)) : mates.value));
</script>
<template>
  <div class="sp" @click="emit('open', mates[0].row.id)" @pointerleave="emit('point', null)">
    <CamsPanel :title="ship.name" :tag="tag" :tone="tone" flush>
      <div class="box">
        <div class="in" :class="`n${Math.min(9, n)}`" :style="{ '--n': n }">
          <div class="compass"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" /></div>
          <div class="hs">
            <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
            <CamsBar v-if="ship.shields !== null" label="Shields" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : doing.shields === 'down' ? 'Down' : 'Off'" :level="ship.shields || doing.shields !== 'down' ? '' : 'bad'" />
            <CamsBar v-for="f in faces" :key="f.label" class="face" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'down' ? 'Down' : 'Off'" :level="f.pct ? '' : f.why === 'down' ? 'bad' : ''" />
          </div>
          <FlightOf class="flight" :ship="ship" :trip="trip" :speeds="speeds?.get(tile.id)" />
          <dl class="more">
            <div v-if="guns[1]"><dt>Guns ready</dt><dd>{{ guns[0] }}<u>/ {{ guns[1] }}</u></dd></div>
            <div v-for="c in ship.cms" :key="c.label"><dt>{{ c.label }}</dt><dd>{{ c.amount }}</dd></div>
            <div v-if="ship.h2 !== null"><dt>Hydrogen</dt><dd>{{ ship.h2 }}<u>%</u></dd></div>
            <div v-if="ship.qt !== null"><dt>Quantum</dt><dd>{{ ship.qt }}<u>%</u></dd></div>
          </dl>
          <div ref="crewBox" class="crew">
            <CrewRow v-for="m in shown" :key="m.row.id" :m="m" :cams="cams" :effect="effect" @open="emit('open', m.row.id)" @point="(on: boolean) => emit('point', on ? m.row.id : null)" />
            <button v-if="shown.length < n" type="button" class="more-crew" @click.stop="emit('open', mates[0].row.id)">+{{ n - shown.length }} more</button>
          </div>
          <p v-if="contract" class="job"><small>Contract</small><b :title="contract.name">{{ contract.name }}</b></p>
          <CardFoot class="ft" :place="trip ? `To ${trip.to}` : (notes.get(mates[0].row.id)?.place ?? '')" :last="last" />
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="`Open ${ship.name}`" />
  </div>
</template>
<style scoped>
.sp { position: relative; grid-template-columns: minmax(0, 1fr); display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.sp > :first-child { min-height: 0; } .sp :deep(.void-panel-in), .sp :deep(.void-panel-b) { min-height: 0; }
.sp { cursor: pointer; }
/* for the keyboard: a click anywhere lands on the panel itself */
.hit { position: absolute; inset: 0; z-index: 1; border: 0; padding: 0; background: none; pointer-events: none; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
.more-crew { min-height: 0; border: 1px solid var(--tl-line-soft); background: none; font: inherit; font-weight: 700; color: var(--tl-dim); cursor: pointer; }
.job { grid-area: job; margin: 0 14px; display: flex; align-items: center; gap: 10px; height: 30px; min-width: 0; border-top: 1px solid var(--tl-line-soft); } .job small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); } .job b { min-width: 0; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.box { flex: 1; min-width: 0; min-height: 0; container: ship / size; }
/* upright or square: ship on top (compass | Flight), crew under it */
.in { height: 100%; min-height: 0; display: grid; grid-template: 'compass fl' minmax(0, 1fr) 'hs fl' auto 'more more' auto 'crew crew' minmax(0, 1.15fr) 'job job' auto 'ft ft' 44px / minmax(0, 44fr) minmax(0, 56fr); }
.compass { grid-area: compass; min-height: 0; margin: 12px 0 8px 14px; container-type: size; display: grid; place-items: center; } .compass > * { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); } .compass :deep(*) { transition: none !important; }
.hs { grid-area: hs; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 18px; padding: 0 0 12px 14px; }
.flight { grid-area: fl; margin-left: 14px; border-left: 1px solid var(--tl-line-soft); }
.more { grid-area: more; margin: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border-block: 1px solid var(--tl-line-soft); }
.more div { min-width: 0; padding: 6px 14px; background: var(--tl-panel); } .more dt { font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .more dd { margin: 0; font-size: 16px; font-weight: 700; color: #fff; } .more u { text-decoration: none; margin-left: 3px; font-size: 11px; font-weight: 600; color: var(--tl-dim); }
.crew { grid-area: crew; min-height: 0; padding: 10px 12px; display: grid; gap: 8px; grid-auto-rows: minmax(0, 190px); align-content: center; grid-template-columns: minmax(0, 1fr); }
.ft { grid-area: ft; margin: 0 14px; }
@container ship (min-width: 560px) { .in:not(.n1, .n2, .n3) .crew { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container ship (min-width: 760px) { .crew { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container ship (max-width: 520px) { .more div { padding-inline: 6px; } .more dt { letter-spacing: 0; font-size: 9px; } }
@container ship (max-height: 600px) { .face { display: none; } }
/* too narrow for the ring beside Flight: hull and shields say it */
@container ship (max-width: 360px) { .in { grid-template: 'hs' auto 'fl' minmax(0, 1fr) 'crew' minmax(0, 1.15fr) 'job' auto 'ft' 44px / minmax(0, 1fr); } .compass, .more { display: none; } .flight { margin: 0; border: 0; } .hs { padding: 10px 14px; } }
@container ship (max-height: 600px) and (max-aspect-ratio: 7 / 5) { .more { display: none; } }
/* flat but not that wide: Flight beside the crew, the ring is left out */
@container ship (min-aspect-ratio: 7 / 5) and (max-width: 859px) { .in { grid-template: 'hs crew' auto 'fl crew' minmax(0, 1fr) 'job job' auto 'ft ft' 44px / minmax(0, 44fr) minmax(0, 56fr); } .compass, .more { display: none; } .flight { margin: 0; border: 0; } .hs { padding: 10px 14px; } .crew { border-left: 1px solid var(--tl-line-soft); grid-template-columns: minmax(0, 1fr) !important; } }
/* wide: compass | Flight | crew, all as high as the panel */
@container ship (min-aspect-ratio: 7 / 5) and (min-width: 860px) {
  .in { grid-template: 'compass fl crew' minmax(0, 1fr) 'hs fl crew' auto 'more more crew' auto 'job job job' auto 'ft ft ft' 44px / minmax(0, 25fr) minmax(0, 27fr) minmax(0, 48fr); }
  .crew { border-left: 1px solid var(--tl-line-soft); grid-template-columns: minmax(0, 1fr) !important; grid-auto-rows: minmax(0, 260px); }
  .in:is(.n5, .n6, .n7, .n8, .n9) .crew { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
    .in.n1 .crew { grid-auto-rows: minmax(0, 1fr); }
  .face { display: grid; } .more { border-bottom: 0; } .more div { padding-inline: 10px; } .more dt { letter-spacing: 0.04em; }
}
</style>
