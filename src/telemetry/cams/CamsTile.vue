<script setup lang="ts">
/**
 * One person on the wall, in the grid of the Org and Party cards: picture left, readings right, a foot under both.
 * The picture is their camera; without one the NO SIGNAL strip with the ship's ring or their figure under it.
 */
import { jumpSpeed } from './rules/ship-trip';
import { useFilmed } from './place';
import VitalMark from '../parts/VitalMark.vue';
import { vitalList } from '../../../shared/telemetry/vitals';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import CamsBar from './CamsBar.vue';
import CamsFigure from './CamsFigure.vue';
import CardFoot from '../parts/CardFoot.vue';
import LastShipMini from '../parts/LastShipMini.vue';
import CamsPanel from './CamsPanel.vue';
import CamsPicture from './CamsPicture.vue';
import CamsTrace from './CamsTrace.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from './rules/cams';
import { useWallClock } from './rules/clock';
import { CALM } from './rules/doing';

import { lastText, type Note } from './rules/note';
import { lastSeen, spoken, WORD } from './rules/room';
import { etaText, type Doing, type Trip } from './rules/ship-trip';
import type { Tile } from './rules/tiles';
import { agoText, lvlHull, lvlNeed, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

const props = withDefaults(defineProps<{ tile: Tile; cams: Map<string, Cam>; note?: Note | null; state?: Doing; trip?: Trip | null; effect?: boolean }>(), { note: null, state: () => CALM, trip: null, effect: false });
const emit = defineEmits<{ pick: [id: string] }>();
const who = computed(() => props.tile.mates[0]);
const row = computed(() => who.value.row);
const person = computed(() => who.value.person);
const ship = computed(() => props.tile.ship);
const lost = computed(() => person.value.state === 'lost');
const low = computed(() => !lost.value && row.value.health !== null && lvlVital(row.value.health) !== 'ok');
const problem = computed(() => (lost.value ? undefined : props.state.problems[0]));
/** Ages: once every few seconds is enough. */
const now = ref(Date.now());
const clock = useWallClock();
let leave: (() => void) | undefined;
onMounted(() => (leave = clock.look((t) => t - now.value > 4900 && (now.value = t))));
onBeforeUnmount(() => leave?.());
const age = computed(() => agoText(now.value, row.value.live?.receivedAt ?? '').replace(/ ago$/, ''));
const tag = computed(() => (lost.value ? lastSeen(age.value) : WORD[person.value.state] || (low.value ? 'Health low' : problem.value?.title) || ship.value?.name || (row.value.status === 'Unknown' ? '' : row.value.status)));
const tone = computed(() => (lost.value ? 'neutral' : person.value.state === 'down' || person.value.state === 'dead' || problem.value?.level === 'bad' ? 'bad' : low.value || problem.value || person.value.state === 'hurt' ? 'warn' : 'acc'));
/** Without a connection the rows stay and the numbers go. */
const vitals = computed(() => {
  const known = vitalList(row.value).filter((v) => v.pct !== null);
  return lost.value ? known.map((v) => ({ ...v, pct: null, level: 'na' as const })) : known;
});
/** As `CamsPicture` sees it. */
const filmed = useFilmed(() => props.cams);
const camera = computed(() => filmed(row.value.id));
/** Stand for the words where two bars in a row leave no room for them. */
const HULL = 'M12 2l9 5v10l-9 5-9-5V7z';
const SHIELD = 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z';
const gear = computed(() => props.tile.mates[0].extra?.gear);
/** The ship somebody on foot got out of. */
const left = computed(() => (ship.value ? undefined : props.tile.mates[0].extra));
/** Nothing to read beside the camera: it takes the whole tile down to the foot. */
const bare = computed(() => camera.value && !ship.value && !vitals.value.length && !person.value.bpm);
const env = (label: string) => (lost.value ? '' : (row.value.env.find((e) => e.label === label)?.value ?? ''));
const speed = computed(() => {
  const r = ship.value?.readouts.find((x) => x.label === 'Speed');
  if (lost.value || !r) return '';
  // In a jump the game reports no speed: unknown, not standing still.
  return props.trip && !Number(r.value) ? (jumpSpeed(props.trip) ? `${jumpSpeed(props.trip)} c` : '') : `${r.value} ${r.unit}`;
});
const place = computed(() => (props.trip && !lost.value ? `To ${props.trip.to}${props.trip.eta !== null ? `, ${etaText(props.trip.eta)}` : ''}` : (props.note?.place ?? '')));
/** The middle of the foot: the speed of a ship, or what it is like outside. */
const middle = computed(() => (ship.value ? ['Speed', speed.value] : ['Outside', [env('Outside'), env('Atmosphere')].filter(Boolean).join(' · ')]));
const last = computed(() => (props.note?.events?.[0] ? lastText(props.note.events[0], now.value) : ''));
const icon = ref<SVGElement | null>(null);
</script>

<template>
  <div class="ctile" :class="{ typed: ship && tag === ship.name }">
    <CamsPanel :title="row.name" :tag="tag" :tone="tone" flush>
      <template #title><span :title="row.name">{{ row.name }}</span></template>
      <div class="box">
        <div class="in" :class="{ cam: camera, vessel: ship, lost, dead: !ship && person.state === 'dead', bare }">
          <div class="side">
            <div class="pic">
              <CamsPicture :id="row.id" :key="row.id" :cams="cams" :state="person.state" :effect="effect" strip />
              <span v-if="camera && ship" class="corner"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></span>
            </div>
            <div v-if="!camera || (!ship && !bare)" class="art">
              <div v-if="ship" class="rbox"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></div>
              <CamsFigure v-else :person="person" :gear="gear" />
            </div>
          </div>
          <div class="read">
            <template v-if="ship">
              <CamsBar v-if="ship.hull !== null" label="Hull" :icon="HULL" :pct="lost ? null : ship.hull" :level="lost ? '' : lvlHull(ship.hull)" />
              <CamsBar v-if="ship.shields !== null" label="Shields" :icon="SHIELD" :level="lost || ship.shields || state.shields !== 'down' ? '' : 'bad'" :pct="lost ? null : ship.shields" :color="!lost && ship.shields ? shieldFaceColor(ship.shields) : ''" :word="lost || ship.shields ? '' : state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : ''" />
            </template>
            <div v-if="person.bpm || lost" class="pulse" :class="person.heart">
              <VitalMark kind="heart" shape="row" :value="lost ? null : person.bpm" :level="lost ? 'na' : person.heart" />
              <div v-if="!ship && !lost && person.bpm" class="trace"><svg ref="icon" class="beat" viewBox="0 0 24 24" aria-hidden="true" /><CamsTrace :bpm="person.bpm" :icon="icon" large /></div>
            </div>
            <div v-if="vitals.length" class="vit"><VitalMark v-for="v in vitals" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" /></div>
          </div>
          <div v-if="note?.events?.length" class="events">
            <p v-for="e in note.events" :key="e.key" :class="e.severity"><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></p>
          </div>
          <LastShipMini v-if="left?.lastShip" class="left-ship" :ship="left.lastShip" :live="left.live" :now="now" />
          <CardFoot :place="place" :flight="middle[1] ? middle[1] : null" :flight-label="middle[0]" :last="last" />
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="spoken(person)" @click="emit('pick', row.id)" />
  </div>
</template>

<style scoped>
.ctile { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.ctile > :first-child { min-height: 0; } .ctile :deep(.void-panel-in), .ctile :deep(.void-panel-b) { min-height: 0; }
/* the state is never cut: the name gives way */
.ctile :deep(.void-panel-h .ttl) { flex: 0 1 auto; } .ctile :deep(.void-panel-h .tag) { flex: none; max-width: 75%; }
.hit { position: absolute; inset: 0; z-index: 3; border: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
.box { flex: 1; min-width: 0; min-height: 0; container: tile / size; display: flex; flex-direction: column; }
/* One grid, as on the Org and Party cards: picture | readings, then what happened where there is room, then the foot. */
.in { --cols: minmax(0, 48fr) minmax(0, 52fr); flex: 1; min-height: 0; display: grid; grid-template: 'side read' minmax(0, 1fr) 'events events' auto 'foot foot' 46px / var(--cols); column-gap: 14px; padding: 0 14px; }
.side { grid-area: side; display: flex; flex-direction: column; gap: 6px; margin: 10px 0; min-width: 0; min-height: 0; }
.pic { position: relative; flex: none; display: grid; height: 26px; }
.cam .pic { height: auto; aspect-ratio: 16 / 9; width: 100%; max-height: 100%; }
.corner { position: absolute; z-index: 2; right: 4px; bottom: 4px; aspect-ratio: 1; height: clamp(48px, 13cqw, 96px); max-height: calc(100% - 34px); padding: 2px; background: rgba(11, 11, 14, 0.82); border: 1px solid var(--tl-line); }
.pic :deep(.stamp) { top: 8px; bottom: auto; }
.corner :deep(.arm), .corner :deep(.labels), .corner :deep(.hdg) { display: none; }
.art { flex: 1; min-height: 0; display: grid; }
.rbox { min-height: 0; container: ring / size; display: grid; place-items: center; } .rbox > * { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); }
.art :deep(*), .corner :deep(*) { transition: none !important; }
@container ring (max-height: 109px) or (max-width: 109px) { .rbox :deep(.arm), .rbox :deep(.labels), .rbox :deep(.hdg) { display: none; } }
.lost .rbox, .lost .corner { filter: grayscale(1) brightness(0.62); }
/* readings from the top, sharing the height, at most 44 each */
.read { grid-area: read; margin: 6px 0; min-width: 0; min-height: 0; overflow: hidden; container: read / size; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(0, 44px); align-content: start; align-items: start; gap: 0 12px; --vm-size: 14px; --vm-font: 13px; }
.vit { display: contents; }
.pulse, .vit > :deep(.vm) { grid-column: 1 / -1; min-width: 0; }
.vessel .vit > :deep([data-vital='water']), .vessel .vit > :deep([data-vital='food']) { grid-column: auto; }
/* narrow: health and oxygen share a row too; narrower than that, everything has its own */
@container read (min-width: 130px) and (max-width: 169px) { .vit > :deep([data-vital='health']), .vit > :deep([data-vital='oxygen']) { grid-column: auto; } }
@container read (max-width: 129px) { .in:not(.vessel) .vit > :deep(.vm) { grid-column: 1 / -1; } }
/* a ship has more to say: health and oxygen always share a row, water and food too; where the words don't fit, the signs say it */
.vessel .vit > :deep(.vm) { grid-column: auto; }
@container read (max-width: 199px) { .vessel .vit :deep(.w) { display: none; } }
.ctile :deep(.vm.heart.ok) { --vm-col: var(--tl-acc); }
.trace { display: none; } .beat { display: none; }
/* on foot the moving line stands in the heart's row, between the word and the number; one colour with the heart */
.in:not(.vessel) .pulse { grid-column: 1 / -1 !important; position: relative; }
.in:not(.vessel) .trace { display: block; position: absolute; left: 80px; right: 68px; top: 50%; height: 22px; margin-top: -11px; color: var(--tl-acc); contain: strict; --trace-bg: var(--tl-panel); }
.pulse.warn .trace { color: var(--tl-warn); } .pulse.bad .trace { color: var(--tl-bad); }
@container read (max-width: 219px) { .in:not(.vessel) .pulse :deep(.w) { visibility: hidden; } .in:not(.vessel) .trace { left: 28px; } }
@container read (max-width: 159px) { .in:not(.vessel) .trace { display: none; } }
/* on foot with height to spare, the heart has its trace under it */
@container read (min-height: 330px) { .in:not(.vessel) .read { grid-auto-rows: minmax(0, 52px); } .in:not(.vessel) .pulse { grid-row: span 2; align-self: stretch; display: flex; flex-direction: column; justify-content: center; } .in:not(.vessel) .pulse :deep(.w) { visibility: visible; } .in:not(.vessel) .trace { display: block; position: relative; left: 0; right: 0; top: 0; margin: 0; height: 40px; } }
/* whole lines only: the ones that don't fit wrap out of sight */
.events { grid-area: events; display: none; height: 87px; overflow: hidden; flex-flow: column wrap; border-top: 1px solid var(--tl-line-soft); } .events p { margin: 0; width: 100%; display: flex; justify-content: space-between; gap: 10px; height: 29px; align-items: center; font-size: 12.5px; } .events span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .events .warn span { color: var(--tl-warn); } .events .alert span { color: var(--tl-bad); } .events time { color: var(--tl-faint); }
@container tile (min-height: 420px) { .events { display: flex; } }
.foot { grid-area: foot; }
.left-ship { display: none; grid-area: left; border-top: 1px solid var(--tl-line-soft); padding-top: 6px; height: 50px; }
/* not wide enough for three cells: what it is like outside goes first, the opened view has it */
@container tile (max-width: 520px) { .in:not(.vessel) .foot :deep(.rest .kv:not(.last)) { display: none; } }
/* only a camera: over both columns down to the foot */
.in.bare .side { grid-column: 1 / -1; justify-content: center; } .in.bare .read { display: none; }
/* a ship tile this narrow gives its readings more of the width: they are two to a row */
@container tile (max-width: 269px) { .in.vessel { --cols: minmax(0, 34fr) minmax(0, 66fr); column-gap: 8px; padding: 0 8px; } }
/* high: the picture over the whole width; under it the readings at the left and what happened at the right */
@container tile (max-aspect-ratio: 1 / 1) {
  .in { grid-template: 'side side' minmax(0, 1fr) 'read events' auto 'left left' auto 'foot foot' 46px / var(--cols); }
  .in:not(:has(.events)) { grid-template: 'side side' minmax(0, 1fr) 'read read' auto 'left left' auto 'foot foot' 46px / var(--cols); }
  .cam .side { justify-content: center; }
  /* as high as its rows: a container by size would have none */
  .read { container-type: inline-size; grid-auto-rows: 38px; margin-top: 0; }
  .events { display: flex; height: auto; min-height: 0; margin: 0 0 6px; border-top: 0; flex-flow: column nowrap; }
  .pulse { grid-column: 1 / -1 !important; }
  .in:not(.vessel) .pulse { display: flex; flex-direction: column; }
  .in:not(.vessel) .pulse :deep(.w) { visibility: visible; } .in:not(.vessel) .trace { display: block; position: relative; left: 0; right: 0; top: 0; margin: 0; height: 34px; } .in:not(.vessel) .pulse { grid-row: span 2; }
  .in:has(.events) .read > :deep(.bar), .in:has(.events) .vit > :deep(.vm) { grid-column: 1 / -1; }
  .in.bare .side { grid-column: 1 / -1; }
  .left-ship { display: flex; }
}
/* not high enough for the trace and the list */
@container tile (max-aspect-ratio: 1 / 1) and (max-height: 439px) { .in:not(.vessel) .pulse { display: block; grid-row: auto !important; } .in:not(.vessel) .trace { position: absolute; left: 80px; right: 68px; top: 50%; margin-top: -11px; height: 22px; } .in .read { grid-auto-rows: 30px; } .in .read > :deep(.bar), .in .vit > :deep(.vm) { grid-column: auto !important; } .in .events { display: none; } .left-ship { display: none; } }
/* wide but high: beside each other the picture would leave a band under it, so it goes on top, as large as the rest allows */
@container tile (min-aspect-ratio: 1 / 1) and (max-aspect-ratio: 3 / 2) and (min-height: 440px) {
  .in.cam { grid-template: 'side' minmax(0, 1fr) 'read' auto 'events' auto 'foot' 46px / minmax(0, 1fr); }
  .in.cam .side { container: shot / size; align-items: center; justify-content: center; }
  .in.cam .pic { width: min(100cqw, 100cqh * 16 / 9); height: auto; }
  .in.cam .read { container-type: inline-size; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: 36px; margin-top: 0; }
  .in.cam .read > :deep(.bar), .in.cam .vit > :deep(.vm), .in.cam.vessel .pulse { grid-column: auto; }
}
/* a ship's type is not a state: the name stays whole and the type gives way */
.ctile.typed :deep(.void-panel-h .ttl) { flex: none; max-width: 75%; } .ctile.typed :deep(.void-panel-h .tag) { flex: 0 1 auto; min-width: 0; max-width: none; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
/* either every reading has its word or none has */
@container read (max-width: 199px) { .vessel .pulse :deep(.w) { display: none; } }
/*
 * The figure of somebody on foot stands with the camera: the picture leads and the figure takes the room that is empty,
 * under the picture or between picture and readings. It never costs a reading; where it doesn't fit, the picture wins.
 */
.cam:not(.vessel) .art { container: art / size; flex: 1; }
.cam:not(.vessel) .art > * { min-height: 0; }
@container art (max-height: 75px) { .fig { display: none; } }
/* picture on top: figure and readings are neighbours under it, what happened comes last */
@container tile (max-aspect-ratio: 1 / 1) and (min-width: 272px) and (min-height: 440px) {
  .in.cam:not(.vessel):not(.bare) { grid-template: 'pic pic' auto 'fg read' minmax(190px, 360px) 'events events' minmax(0, 1fr) 'left left' auto 'foot foot' 46px / minmax(100px, min(40%, 200px)) minmax(0, 1fr); }
  .in.cam:not(.vessel):not(.bare):not(:has(.events)) { grid-template-rows: auto minmax(190px, 1fr) 0 auto 46px; }
  .in.cam:not(.vessel):not(.bare) .side { display: contents; }
  .in.cam:not(.vessel):not(.bare) .pic { grid-area: pic; margin: 10px 0 8px; }
  .in.cam:not(.vessel):not(.bare) .art { grid-area: fg; display: grid; margin-bottom: 6px; }
  .in.cam:not(.vessel):not(.bare) .read { grid-area: read; align-content: space-between; }
  .in.cam:not(.vessel) .read > :deep(.bar), .in.cam:not(.vessel) .vit > :deep(.vm), .in.cam:not(.vessel) .pulse { grid-column: 1 / -1 !important; }
  .in.cam:not(.vessel) .events { grid-area: events; flex-flow: column wrap; overflow: hidden; }
}
/* wide but high */
@container tile (min-aspect-ratio: 1 / 1) and (max-aspect-ratio: 3 / 2) and (min-height: 440px) {
  .in.cam:not(.vessel):not(.bare) { grid-template: 'pic pic' minmax(0, 1fr) 'fg read' 190px 'events events' auto 'foot foot' 46px / 150px minmax(0, 1fr); }
  .in.cam:not(.vessel):not(.bare) .side { display: contents; }
  .in.cam:not(.vessel):not(.bare) .pic { grid-area: pic; align-self: center; justify-self: center; margin: 8px 0; height: calc(100% - 16px); width: auto; max-width: 100%; aspect-ratio: 16 / 9; min-height: 0; }
  .in.cam:not(.vessel):not(.bare) .art { grid-area: fg; display: grid; }
  .in.cam:not(.vessel):not(.bare) .read { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 38px; }
}
@container tile (min-aspect-ratio: 1 / 1) and (max-aspect-ratio: 3 / 2) and (min-height: 440px) and (max-height: 559px) { .in.cam:not(.vessel) .events { display: none; } }
/* wider than one and a half times its height: picture at the left with what happened under it, then the figure over the whole height, then the readings one under another */
@container tile (min-aspect-ratio: 3 / 2) and (min-width: 430px) {
  .in.cam:not(.vessel):not(.bare) { grid-template: 'pic fg read' auto 'events fg read' minmax(0, 1fr) 'foot foot foot' 46px / minmax(0, 36fr) minmax(70px, 22fr) minmax(170px, 42fr); }
  .in.cam:not(.vessel):not(.bare) .side { display: contents; }
  .in.cam:not(.vessel):not(.bare) .pic { grid-area: pic; align-self: start; margin: 10px 0 6px; width: min(100%, (100cqh - 62px) * 16 / 9); }
  .in.cam:not(.vessel):not(.bare) .art { grid-area: fg; display: grid; margin: 6px 0; min-height: 0; }
  .in.cam:not(.vessel):not(.bare) .read { grid-area: read; align-content: space-between; }
  .in.cam:not(.vessel) .read > :deep(.bar), .in.cam:not(.vessel) .vit > :deep(.vm), .in.cam:not(.vessel) .pulse { grid-column: 1 / -1; }
  .in.cam:not(.vessel) .events { display: flex; grid-area: events; height: auto; min-height: 0; margin: 0 0 4px; flex-flow: column wrap; }
}
/* wide enough, the picture leads again */
@container tile (min-aspect-ratio: 3 / 2) and (min-width: 800px) { .in.cam:not(.vessel):not(.bare) { grid-template-columns: minmax(0, 2fr) clamp(70px, 18cqw, 180px) minmax(170px, 1fr); } }
/* very low: picture and readings side by side; the foot goes before a reading does */
@container tile (max-height: 199px) { .in { grid-template: 'side read' minmax(0, 1fr) / var(--cols); } .foot, .events { display: none; } .side, .read { margin: 6px 0; } .read { grid-auto-rows: minmax(0, 30px); } .vit > :deep(.vm), .pulse { grid-column: auto; } .in.in .trace { display: none; } }
</style>
