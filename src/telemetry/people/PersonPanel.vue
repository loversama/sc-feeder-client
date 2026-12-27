<script setup lang="ts">
/**
 * One person (alone in a ship, or on foot), laid out by its own box: the subject on top, then the heart,
 * the vitals, then what fits them: Flight in a ship, guns and last ship on foot; place and last at the foot.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import CamsBar from '../cams/CamsBar.vue';
import CamsFigure from '../cams/CamsFigure.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import CamsTrace from '../cams/CamsTrace.vue';
import CardFoot from '../parts/CardFoot.vue';
import LastShipMini from '../parts/LastShipMini.vue';
import ShipScope from '../parts/ShipScope.vue';
import VitalMark from '../parts/VitalMark.vue';
import OverviewGuns from '../overview/OverviewGuns.vue';
import FlightOf from './FlightOf.vue';
import type { Speeds } from './flight-of';
import { gunsOf } from '../overview/rules';
import { useFilmed } from '../cams/place';
import type { Cam } from '../cams/rules/cams';
import { jumpSpeed } from '../cams/rules/ship-trip';
import { CALM } from '../cams/rules/doing';
import { lastText, type Note } from '../cams/rules/note';
import { lastSeen, spoken, WORD } from '../cams/rules/room';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Tile } from '../cams/rules/tiles';
import { vitalList } from '../../../shared/telemetry/vitals';
import { agoText, lvlHull, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';
const props = withDefaults(defineProps<{ tile: Tile; cams: Map<string, Cam>; note?: Note | null; doing?: Doing; trip?: Trip | null; /** by tile */ speeds?: Map<string, Speeds>; picture?: 'auto' | 'camera' | 'ship'; /** the helmet cam look */ effect?: boolean; /** the Cams page: without a camera the strip says NO SIGNAL */ strip?: boolean; now: number }>(), { note: null, doing: () => CALM, trip: null, speeds: undefined, picture: 'auto', effect: false });
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();
const m = computed(() => props.tile.mates[0]);
const row = computed(() => m.value.row);
const p = computed(() => m.value.person);
const ship = computed(() => props.tile.ship);
const lost = computed(() => p.value.state === 'lost');
const filmed = useFilmed(() => props.cams);
/** A click on the ring in the corner swaps it with the camera, on this panel. */
const swapped = ref(false);
watch(() => props.picture, () => (swapped.value = false));
const camera = computed(() => filmed(row.value.id) && (props.picture === 'ship') === swapped.value);
const swappable = computed(() => !!ship.value && filmed(row.value.id));
const low = computed(() => !lost.value && row.value.health !== null && lvlVital(row.value.health) !== 'ok');
const problem = computed(() => (lost.value ? undefined : props.doing.problems[0]));
const tag = computed(() => (lost.value ? lastSeen(agoText(props.now, row.value.live?.receivedAt ?? '').replace(/ ago$/, '')) : WORD[p.value.state] || (low.value ? 'Health low' : problem.value?.title) || (ship.value ? (props.trip ? 'In quantum' : ship.value.landed ? 'Landed' : 'In ship') : row.value.status === 'Unknown' ? '' : row.value.status)));
/** The ship's name stands on the picture, always in the same place: the header is for the state. */
const type = computed(() => (ship.value ? [ship.value.name, row.value.role].filter(Boolean) : []));
const tone = computed(() => (lost.value ? 'neutral' : p.value.state === 'down' || p.value.state === 'dead' || problem.value?.level === 'bad' ? 'bad' : low.value || problem.value || p.value.state === 'hurt' ? 'warn' : 'acc'));
const vit = computed(() => vitalList(row.value).filter((v) => v.pct !== null).map((v) => (lost.value ? { ...v, pct: null, level: 'na' as const } : v)));
const guns = computed(() => (ship.value ? 0 : gunsOf(m.value.extra?.gear).length));
/** On foot with nothing but the readings: they have the whole panel. */
const bare = computed(() => !ship.value && !m.value.extra?.gear && !m.value.extra?.lastShip && !m.value.extra?.contract && !props.note?.events?.length);
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (lost.value || !ship.value ? [] : (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value!.faces[i], why: props.doing.faces[i] }))));
const air = computed(() => ['Outside', 'Atmosphere'].map((l) => row.value.env.find((e) => e.label === l)?.value).filter(Boolean).join(' · ') || null);
const events = computed(() => props.note?.events ?? []);

/** For the foot of a panel too low for Flight. */
const speed = computed(() => {
  const r = ship.value?.readouts.find((x) => x.label === 'Speed');
  if (lost.value || !r) return null;
  // In a jump the game reports no speed: unknown, not standing still.
  if (props.trip && !Number(r.value)) return jumpSpeed(props.trip) ? `${jumpSpeed(props.trip)} c` : null;
  return `${r.value} ${r.unit}`;
});
/** Not room for all of it: the contract goes first, then the last ship. Never a part of one. */
const inner = ref<HTMLElement | null>(null);
function fit() {
  const el = inner.value;
  if (!el) return;
  delete el.dataset.drop;
  for (let n = 1; n < 4 && el.scrollHeight > el.clientHeight + 1; n++) el.dataset.drop = String(n);
}
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (typeof ResizeObserver !== 'function' || !inner.value) return;
  (sized = new ResizeObserver(fit)).observe(inner.value);
});
// what stands inside is drawn by the frame around it, so this component hears of no update of its own
watch(() => [camera.value, lost.value, !!ship.value, guns.value, p.value.state === 'dead', !!p.value.bpm, vit.value.length, !!m.value.extra?.lastShip, !!m.value.extra?.contract, events.value.length].join(), fit, { flush: 'post' });
onBeforeUnmount(() => sized?.disconnect());
</script>
<template>
  <div class="pp" @click="emit('open', row.id)" @pointerenter="emit('point', row.id)" @pointerleave="emit('point', null)" @focusin="emit('point', row.id)" @focusout="emit('point', null)">
    <CamsPanel :title="row.name" :tag="tag" :tone="tone" flush>
      <template #title><span :title="row.name">{{ row.name }}</span></template>
      <div class="box">
        <div ref="inner" class="in" :class="{ cam: camera, vessel: ship, walk: !ship, lost, bare, nofig: !ship && !m.extra?.gear, armed: guns, dead: !ship && p.state === 'dead' }" :style="{ '--guns': guns }">
          <div v-if="camera" class="pic">
            <CamsPicture :id="row.id" :key="row.id" :cams="cams" :state="p.state" quiet :effect="effect" />
            <span v-if="ship" class="type"><b>{{ type[0] }}</b><i>{{ type[1] }}</i></span>
            <button v-if="ship" type="button" class="corner" title="Show the ship" aria-label="Show the ship" @click.stop="swapped = !swapped"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" /></button>
          </div>
          <div v-else-if="strip" class="nosig"><CamsPicture :id="row.id" :cams="cams" :state="p.state" strip quiet :effect="effect" /></div>
          <div v-if="ship" class="art compass"><button v-if="swappable && !camera" type="button" class="back" @click.stop="swapped = !swapped">Camera</button><span class="type"><b>{{ type[0] }}</b><i>{{ type[1] }}</i></span><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" /></div>
          <div v-else class="art"><CamsFigure :person="p" :gear="m.extra?.gear" /></div>
          <div v-if="ship" class="hs">
            <CamsBar v-if="ship.hull !== null" label="Hull" :pct="lost ? null : ship.hull" :level="lost ? '' : lvlHull(ship.hull)" />
            <CamsBar v-if="ship.shields !== null" label="Shields" :pct="lost ? null : ship.shields" :color="!lost && ship.shields ? shieldFaceColor(ship.shields) : ''" :word="lost || ship.shields ? '' : doing.shields === 'down' ? 'Down' : 'Off'" :level="lost || ship.shields || doing.shields !== 'down' ? '' : 'bad'" />
            <template v-if="faces.length"><CamsBar v-for="f in faces" :key="f.label" class="face" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'down' ? 'Down' : 'Off'" :level="f.pct ? '' : f.why === 'down' ? 'bad' : ''" /></template>
          </div>
          <div class="body">
            <div v-if="p.bpm || lost" class="pulse" :class="p.heart">
              <VitalMark kind="heart" shape="row" :value="lost ? null : p.bpm" :level="lost ? 'na' : p.heart" />
              <div v-if="!lost && p.bpm" class="trace"><CamsTrace :bpm="p.bpm" large /></div>
            </div>
            <div v-if="vit.length" class="vit"><VitalMark v-for="v in vit" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" /></div>
          </div>
          <FlightOf v-if="ship && !lost" class="flight" :class="{ said: !!trip }" :ship="ship" :trip="trip" :speeds="speeds?.get(tile.id)" />
          <div v-if="guns" class="arms" :style="{ '--guns': guns }"><OverviewGuns :gear="m.extra?.gear" /></div>
          <div v-if="!ship && events.length" class="events"><p v-for="e in events" :key="e.key" :class="e.severity"><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></p></div>
          <LastShipMini v-if="!ship && m.extra?.lastShip" class="left" :ship="m.extra.lastShip" :live="m.extra.live" :now="now" />
          <p v-if="m.extra?.contract" class="job"><small>Contract</small><b>{{ m.extra.contract.name }}</b></p>
          <CardFoot class="ft" :class="{ air: !ship }" :flight="lost ? null : ship ? speed : air" :flight-label="ship ? 'Speed' : 'Outside'" :place="trip && !lost ? `To ${trip.to}` : (note?.place ?? '')" :last="events[0] ? lastText(events[0], now) : ''" />
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="spoken(p)" />
  </div>
</template>
<style scoped>
.pp { position: relative; grid-template-columns: minmax(0, 1fr); display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.pp > :first-child { min-height: 0; } .pp :deep(.void-panel-in), .pp :deep(.void-panel-b) { min-height: 0; }
.pp :deep(.void-panel) { container: head / inline-size; } .pp :deep(.void-panel-h .ttl) { flex: 0 1 auto; } .pp :deep(.void-panel-h .tag) { flex: none; max-width: 70%; }
@container head (max-width: 320px) { .pp :deep(.void-panel-h) { gap: 6px; padding: 0 9px 0 12px; } .pp :deep(.void-panel-h .ttl) { letter-spacing: 0.06em; } .pp :deep(.void-panel-h .tag) { letter-spacing: 0.02em; } }
.pp { cursor: pointer; }
/* for the keyboard: a click anywhere lands on the panel itself */
.hit { position: absolute; inset: 0; z-index: 3; border: 0; padding: 0; background: none; pointer-events: none; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
button.corner, .back { z-index: 4; cursor: pointer; font: inherit; color: inherit; }
.back { position: absolute; right: 0; top: 0; padding: 3px 8px; font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-dim); background: var(--tl-raise); border: 1px solid var(--tl-line); }
.box { flex: 1; min-width: 0; min-height: 0; container: person / size; }
/* ---- long: one column, top to bottom ---- */
.in { --pad: 14px; --cols: minmax(0, 1fr) minmax(0, 1fr); height: 100%; min-height: 0; display: flex; flex-direction: column; }
.pic { flex: none; position: relative; width: 100%; aspect-ratio: 16 / 9; display: grid; }
.pic :deep(.stamp) { top: 8px; bottom: auto; }
.corner { position: absolute; right: 6px; bottom: 6px; width: clamp(56px, 24cqw, 96px); aspect-ratio: 1; padding: 2px; background: rgba(11, 11, 14, 0.82); border: 1px solid var(--tl-line); box-sizing: border-box; }
.corner :deep(.arm), .corner :deep(.labels), .corner :deep(.hdg) { display: none; }
.art { min-height: 0; min-width: 0; display: grid; }
.compass { container-type: size; place-items: center; } .compass > :last-child { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); }
.type { position: absolute; left: 0; top: 0; z-index: 2; display: flex; gap: 8px; align-items: baseline; font-size: 12.5px; white-space: nowrap; } .type b { color: #fff; } .type i { font-style: normal; font-size: 9.5px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-acc-hi); }
.art { position: relative; --fig-at: 50% 0; } .pic .type { left: 0; bottom: 0; top: auto; padding: 4px 10px; background: rgba(11, 11, 14, 0.78); } .pic :deep(.time), .pic :deep(time) { display: none; }
.art :deep(*), .corner :deep(*) { transition: none !important; }
.lost .compass, .lost .corner { filter: grayscale(1) brightness(0.62); }
.body { min-width: 0; min-height: 0; padding: 0 var(--pad); }
.pulse { position: relative; height: 44px; display: grid; align-items: center; --vm-size: 18px; --vm-font: 22px; color: var(--tl-heart); }
.pulse.warn { color: var(--tl-warn); } .pulse.bad { color: var(--tl-bad); }
/* too little room between the word and the number for a line one can read: the word goes first, then the line */
.pulse { container: beat / inline-size; }
@container beat (max-width: 224px) { .trace.trace { left: 28px; right: 72px; } .pp .pulse.pulse :deep(.w) { visibility: hidden; } }
@container beat (max-width: 157px) { .trace.trace { display: none; } }
.trace { position: absolute; left: 84px; right: 82px; top: 50%; height: 30px; margin-top: -15px; contain: strict; --trace-bg: var(--tl-panel); }
.vit { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 22px; --vm-size: 15px; --vm-font: 15px; }
.hs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 22px; padding: 0 var(--pad); }
.flight { flex: 1 1 0; min-height: 0; margin-top: 12px; }
.in > .flight { margin-left: var(--pad); }
.arms { flex: 0 1 calc(var(--guns) * 28px + 9px); min-height: 0; display: flex; flex-direction: column; margin: 0 var(--pad); padding-top: 6px; border-top: 1px solid var(--tl-line-soft); overflow: hidden; }
.left, .job { flex: none; margin: 0 var(--pad); border-top: 1px solid var(--tl-line-soft); }
.left { height: 50px; } .job { display: flex; align-items: center; gap: 10px; height: 30px; min-width: 0; } .job b { min-width: 0; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); }
.ft { flex: none; height: 46px; margin: auto var(--pad) 0; --cols: minmax(0, 40fr) minmax(0, 60fr); }
.events { display: none; margin: 0 var(--pad); padding: 4px 0; border-top: 1px solid var(--tl-line-soft); overflow: hidden; flex-flow: column wrap; }
.events p { margin: 0; width: 100%; display: flex; justify-content: space-between; gap: 10px; height: 27px; align-items: center; font-size: 12.5px; } .events span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .events .warn span { color: var(--tl-warn); } .events .alert span { color: var(--tl-bad); } .events time { color: var(--tl-faint); white-space: nowrap; }
.vessel .events { display: none; }
.in.in[data-drop] .events.events.events { display: none !important; } .in[data-drop] .job.job { display: none; } .in[data-drop='2'] .left.left, .in[data-drop='3'] .left.left, .in.in.in[data-drop='3'] > .arms { display: none !important; }
/* on foot: figure and vitals side by side under the camera, the heart over both. The figure's row takes what the figure can use, the rest is the events' */
.walk.cam { --figcol: calc(clamp(124px, 44cqw, 250px) + 14px + var(--pad)); --artmin: 150px; --foot: 46px; display: grid; grid-template: 'pic pic' auto 'pulse pulse' auto 'art vit' minmax(min-content, min(536px, calc((100cqw - var(--figcol) - var(--pad)) * 2 + 16px))) 'guns guns' auto 'left left' auto 'job job' auto 'ev ev' 1fr 'ft ft' var(--foot) / minmax(0, 1fr) var(--figcol); }
.walk.cam > .pic { grid-area: pic; } .walk.cam > .body { display: contents; } .walk.cam .pulse { grid-area: pulse; height: 34px; margin: 0 var(--pad); border-bottom: 1px solid var(--tl-line-soft); }
.walk.cam .art { grid-area: art; margin: 8px 0 8px var(--pad); contain: size; min-height: var(--artmin); } .walk.cam .vit { grid-area: vit; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; margin: 8px var(--pad) 8px 14px; }
.walk .arms { grid-area: guns; height: calc(var(--guns) * 28px + 7px); } .walk .left { grid-area: left; } .walk .job { grid-area: job; } .walk .ft { grid-area: ft; } .walk .events { grid-area: ev; align-self: start; }
/* on foot without a camera: the figure is the picture */
.walk:not(.cam) .art { flex: 1 1 0; margin: 10px var(--pad) 0; --fig-at: 50% 0; }
.walk:not(.cam) .body, .vessel .body { flex: none; padding-bottom: 12px; }
.walk:not(.cam) .pulse, .vessel .pulse { margin-bottom: 4px; }
/* in a ship */
.vessel .hs { flex: none; padding-top: 10px; }
.vessel .pulse { margin-top: 5px; }
.compass { padding-top: 20px; box-sizing: border-box; } .vessel:not(.cam) .compass { flex: 1 1 0; margin: 10px var(--pad) 0; } .vessel:not(.cam) .flight { flex: 0 0 212px; } @container person (min-height: 760px) { .vessel:not(.cam) .flight { flex: 0.9 1 212px; } }
.vessel.cam > .compass { display: none; }
.vessel .face { display: none; }
@container person (min-height: 640px) {
  .vessel .face { display: grid; }
}
@container person (min-height: 700px) { .events { display: flex; height: 89px; } .walk.cam .events { height: 89px; } }
@container person (min-height: 900px) { .events, .walk.cam .events { height: 170px; } }
/* camera and room for the ring too: it stands beside hull and shields */
@container person (min-height: 780px) and (max-aspect-ratio: 7 / 10) {
  .vessel.cam { display: grid; grid-template: 'pic pic' auto 'compass hs' minmax(150px, 0.8fr) 'body body' auto 'fl fl' minmax(210px, 1fr) 'job job' auto 'ft ft' 46px / minmax(0, 46%) minmax(0, 1fr); }
  .vessel.cam .pic { grid-area: pic; } .vessel.cam .corner { display: none; } .vessel.cam > .compass { display: grid; grid-area: compass; margin: 10px 0 0 var(--pad); }
  .vessel.cam .hs { grid-area: hs; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; } .vessel.cam .body { grid-area: body; } .vessel.cam .flight { grid-area: fl; } .vessel.cam .ft { grid-area: ft; } .vessel.cam .job { grid-area: job; }
}
/* narrow: a vital is one line, word, bar and number, so the word stays */
@container person (max-width: 320px) {
  .left { display: grid !important; grid-template: 20px 20px / 40px auto auto minmax(0, 1fr); column-gap: 8px; align-content: center; } .left :deep(.scope-box) { grid-row: 1 / 3; } .left > :deep(b:first-of-type) { grid-column: 2 / -1; } .left :deep(em) { text-align: right; }
  .vessel .vit, .walk:not(.cam) .vit { grid-template-columns: minmax(0, 1fr); gap: 5px; } .vit :deep(.w) { visibility: visible !important; letter-spacing: 0.06em; }
  .vessel .pulse.pulse.pulse, .walk:not(.cam) .pulse.pulse.pulse { flex: 0 0 auto; height: 22px; margin-bottom: 2px; --vm-font: 18px; --vm-size: 16px; }
  .vessel .trace.trace, .walk:not(.cam) .trace.trace { height: 22px; margin-top: -11px; } .vessel .hs { flex: none; padding-bottom: 3px; }
  .vessel .vit :deep(.vm-row), .walk:not(.cam) .vit :deep(.vm-row) { grid-template-columns: 15px 58px minmax(0, 1fr) 44px; } .vessel .vit :deep(.vm-row .bar), .walk:not(.cam) .vit :deep(.vm-row .bar) { grid-column: 3; grid-row: 1; } .vessel .vit :deep(.vm-row .n), .walk:not(.cam) .vit :deep(.vm-row .n) { grid-column: 4; text-align: right; }
  .walk.cam .vit { --vm-size: 13px; --vm-font: 14px; margin-left: 8px; gap: 10px; } .walk.cam .vit :deep(.vm-row) { gap: 3px 5px; } .walk.cam .vit :deep(.w) { font-size: 9.5px; letter-spacing: 0.02em; }
  .pic :deep(.stamp) { font-size: 11px; top: 6px; right: 6px; padding: 2px 6px; }
  .pp :deep(.ttl), .in { letter-spacing: normal; }
  .walk.cam { --artmin: 130px; } .ft { height: 46px; } .ft :deep(.foot), .ft { display: flex; flex-direction: column; justify-content: center; gap: 2px; align-items: stretch; } .ft :deep(.kv) { flex-direction: row; align-items: baseline; justify-content: space-between; gap: 10px; } .ft :deep(.rest .last) { margin: 0; flex: 1; text-align: right; }
}
/* a ship with a camera, not high enough for both: the vitals stand in one row (word, number, bar), Flight keeps its room */
@container person (min-width: 262px) and (max-height: 700px) and (max-aspect-ratio: 7 / 10) {
  .vessel.cam .vit.vit { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 12px; --vm-font: 14px; }
  .vessel.cam .vit.vit :deep(.vm-row) { grid-template-columns: minmax(0, 1fr); gap: 1px; } .vessel.cam .vit.vit :deep(.ic) { display: none; } .vessel.cam .vit.vit :deep(.w) { visibility: visible; font-size: 9.5px; letter-spacing: 0.04em; } .vessel.cam .vit.vit :deep(.n) { grid-column: 1; grid-row: 2; text-align: left; } .vessel.cam .vit.vit :deep(.bar) { grid-column: 1; grid-row: 3; }
  .vessel.cam .body { padding-bottom: 6px; } .vessel.cam .pulse { height: 40px; margin: 0; } .vessel.cam .flight { margin-top: 4px; }
}
@container person (max-width: 270px) {
  .in { --pad: 10px; } .trace { left: 28px; right: 74px; } .pulse :deep(.w) { visibility: hidden; } .vit { gap: 10px 14px; } .hs { gap: 6px 14px; }
}
/* low and long: tighter, nothing goes */
@container person (max-height: 540px) { .pulse { height: 36px; --vm-font: 18px; --vm-size: 16px; } .vit { gap: 8px 18px; } .flight { margin-top: 8px; } .walk.cam { --artmin: 128px; --foot: 40px; } .ft { height: 40px; } }
/* ---- wide: two columns. Pictures left, readings right ---- */
@container person (((min-aspect-ratio: 7 / 10) and (min-width: 400px)) or ((min-aspect-ratio: 1 / 1) and (min-width: 300px) and (max-height: 400px))) {
  .in, .walk.cam, .vessel.cam { display: grid; grid-template: 'pic body' auto 'art body' minmax(0, 1fr) 'art guns' auto 'art left' auto 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .pic { grid-area: pic; margin: 12px 0 0 12px; width: auto; } .art, .walk.cam .art, .vessel.cam > .compass { grid-area: art; display: grid; margin: 8px 0 8px 12px; }
  .vessel.cam .corner, .vessel.cam > .compass .type { display: none; }
  .walk.cam > .body, .body { display: flex; flex-direction: column; grid-area: body; padding: 8px 14px 8px 18px; }
  .walk.cam .pulse, .pulse { flex: 0 1 60px; margin: 0; border: 0; }
  .walk.cam .vit, .vit { flex: 1 1 0; margin: 0; padding: 0; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; }
  .arms { margin: 0 14px 6px 18px; } .left { margin: 0 14px 0 18px; }
  /* a camera: the picture over both, so that figure and vitals start on one line under it */
  .walk.cam { grid-template: 'pic pic' auto 'art body' minmax(min-content, 1fr) 'art guns' auto 'art left' auto 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .walk.cam > .pic { margin-right: 12px; } .walk.cam .art { min-height: 0; }
  .walk:not(.cam) { grid-template-rows: 0 minmax(0, 1fr) auto auto auto 44px; grid-template-columns: minmax(0, 1.5fr) minmax(170px, 1fr); } .walk:not(.cam) .art { grid-row: 1 / 5; --fig-at: 50% 0; margin-top: 8px; contain: size; min-height: 0; }
  /* the heart's line as high as a vital's, so the gap under it is the others' */
  .walk.walk .pulse.pulse.pulse { align-items: start; flex: 0 0 auto; height: 24px; margin-bottom: 8px; }
  .walk:not(.cam) .nosig { grid-area: pic; margin: 8px 0 0 12px; }
  .walk:not(.cam):has(.nosig) { grid-template-rows: auto minmax(0, 1fr) auto auto auto 44px; } .walk:not(.cam):has(.nosig) .art { grid-row: 2 / 5; } .walk:not(.cam) .nosig { grid-column: 1 / -1; } .walk:not(.cam):has(.nosig) > .body { grid-row: 2; }
  .vessel, .vessel.cam { grid-template: 'pic body' auto 'art fl' minmax(0, 1fr) 'hs fl' auto 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .vessel:not(.cam) { grid-template: 'art body' auto 'art fl' auto 'hs fl' auto '. fl' minmax(0, 1fr) 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .vessel.vessel:not(.cam) > .compass { align-self: start; height: min(43cqw - 12px, 100cqh - 190px); margin-bottom: 0; padding-top: 0; }
  @container person (min-width: 700px) { .vessel.vessel:not(.cam) > .compass { height: min(43cqw + 8px, 100cqh - 190px); padding-top: 20px; } }
  .vessel:not(.cam) .nosig { display: none; }
  .vessel .vit { grid-template-columns: minmax(0, 1fr); gap: 5px; flex: 0 1 auto; } .vessel .body { padding-bottom: 10px; justify-content: center; } .vessel .pulse.pulse.pulse { flex: 0 0 auto; height: 22px; margin-bottom: 2px; --vm-font: 18px; --vm-size: 16px; }
  .vessel .vit :deep(.vm-row) { grid-template-columns: 15px 62px minmax(0, 1fr) 46px; } .vessel .vit :deep(.vm-row .bar) { grid-column: 3; grid-row: 1; } .vessel .vit :deep(.vm-row .n) { grid-column: 4; text-align: right; }
  .vessel .hs, .vessel.cam .hs { grid-area: hs; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0 0 12px 12px; gap: 6px 16px; }
  .vessel .flight { grid-area: fl; margin: 12px 0 0 14px; }
  .vessel.cam { grid-template: 'pic body' auto 'hs fl' auto 'art fl' minmax(0, 1fr) 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .ft { grid-area: ft; height: 44px; --cols: minmax(0, 43fr) minmax(0, 57fr); } .job { grid-area: job; }
  .events { display: none !important; }
  /* the picture never pushes the foot out: it is cropped instead */
  .in:not(#_) .pic { aspect-ratio: auto; height: min(43cqw * 9 / 16, 100cqh - 90px - var(--guns, 0) * 28px); }
  .walk.cam.in:not(#_) > .pic { aspect-ratio: 16 / 9; height: auto; justify-self: center; margin-inline: 12px; width: min(100cqw - 24px, max(150px, (100cqh - 290px - var(--guns, 0) * 28px) * 16 / 9)); } .walk.cam > .pic :deep(img) { object-fit: cover; }
}
@container person (((min-aspect-ratio: 7 / 10) and (min-width: 400px)) or ((min-aspect-ratio: 1 / 1) and (min-width: 300px) and (max-height: 400px))) and (max-height: 439px) { .vessel .face { display: none; } .arms { flex-shrink: 1; } }
/*
 * Somebody on foot with a camera in a wide, low panel: the picture stays a picture (16:9, never under 150 px) and stands
 * beside the vitals, as a pilot's does. The figure gives way first, then the guns.
 */
@container person (((min-aspect-ratio: 7 / 10) and (min-width: 400px)) or ((min-aspect-ratio: 1 / 1) and (min-width: 300px) and (max-height: 400px))) and (max-height: 439px) {
  .walk.walk.cam { grid-template: 'pic body' auto 'art body' minmax(0, 1fr) 'guns body' minmax(0, auto) 'left body' auto 'job job' auto 'ft ft' 44px / minmax(150px, 43fr) minmax(0, 57fr); }
  .walk.walk.cam.in:not(#_) > .pic { aspect-ratio: 16 / 9; width: auto; height: auto; justify-self: stretch; align-self: start; margin: 8px 0 0 12px; }
  .walk.walk.cam .arms { margin: 0 0 6px 12px; min-height: 0; } .walk.walk.cam .left { margin: 0 0 0 12px; }
}
/* wide and high: what happened stands under the vitals */
@container person (min-aspect-ratio: 7 / 10) and (min-width: 400px) and (min-height: 660px) {
  .walk.cam, .walk:not(.cam) { grid-template: 'pic pic' auto 'art body' auto 'art guns' auto 'art left' auto 'art ev' minmax(0, 1fr) 'job job' auto 'ft ft' 44px / minmax(0, 43fr) minmax(0, 57fr); }
  .walk:not(.cam) { grid-template-rows: 0 auto auto auto minmax(0, 1fr) auto 44px; grid-template-columns: minmax(0, 1.5fr) minmax(170px, 1fr); }
  .walk.walk.walk:not(.cam) > .art { grid-row-end: 6; }
  .walk.walk .vit.vit { flex: none; } .walk.walk .events.events { display: flex !important; height: auto; align-self: stretch; min-height: 35px; margin: 0 14px 6px 18px; }
  .walk.walk.cam.in:not(#_) > .pic { height: auto; width: min(100cqw - 24px, max(150px, (100cqh - 360px - var(--guns, 0) * 28px) * 16 / 9)); }
}
/* ---- flat: three columns (the Cams page's own grid). Picture | figure | readings, or picture | vitals | Flight ---- */
.nosig { flex: none; height: 26px; margin: 10px var(--pad) 0; display: grid; }
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) {
  .walk.walk.walk { display: grid; grid-template: 'pic art body' auto 'guns art body' auto 'ev art body' 1fr 'left art body' auto 'job art body' auto 'ft ft ft' 42px / minmax(0, 1fr) minmax(0, 26cqw) minmax(150px, min(320px, 37cqw)); }
  .walk.walk .pic, .walk .nosig { grid-area: pic; margin: 10px 0 6px 12px; width: auto; } .walk.walk.walk > .art { grid-area: art; margin: 8px 0 8px 10px; --fig-at: 50% 0; }
  .walk.walk .body.body { grid-area: body; padding: 8px 14px 6px 16px; display: flex; flex-direction: column; } .walk.walk .pulse.pulse { flex: 0 1 52px; } .walk.walk .vit.vit { flex: 1 1 0; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; }
  .walk .arms.arms { margin: 0 0 0 12px; border-top: 0; padding: 0; height: calc(var(--guns) * 28px); } .walk .left.left, .walk .job.job { margin: 0 0 0 12px; } .walk .events.events { display: flex !important; height: auto; align-self: stretch; min-height: 35px; margin: 0 0 4px 12px; }
  .corner.corner { width: 10cqw; }
  .walk.walk.walk .nosig { grid-area: pic; } .walk.walk.walk > .body.body { grid-area: body; }
  .vessel.vessel.vessel { display: grid; grid-template: 'pic body fl' auto 'hs body fl' auto 'art body fl' minmax(0, 1fr) 'job body fl' auto 'ft ft ft' 42px / minmax(0, 1fr) minmax(0, min(320px, 26cqw)) minmax(0, 37cqw); }
  .vessel.vessel .pic, .vessel .nosig { grid-area: pic; margin: 10px 0 6px 12px; width: auto; } .vessel.vessel.vessel > .compass { display: grid; grid-area: art; margin: 6px 0 4px 12px; } .vessel.vessel.cam .corner { display: block; } .vessel.vessel.vessel.cam > .compass { display: none; }
  .vessel.vessel .pulse.pulse.pulse { flex: 0 0 auto; height: 27px; margin-bottom: 8px; }
  .vessel.vessel .hs.hs { grid-area: hs; padding: 2px 0 10px 12px; align-self: start; } .vessel.vessel .body.body { grid-area: body; padding: 6px 4px 8px 16px; display: flex; flex-direction: column; justify-content: flex-start; } .vessel.vessel .vit.vit { flex: 1 1 0; align-content: start; gap: 8px; }
  .vessel.vessel .vit.vit :deep(.vm-row) { grid-template-columns: auto minmax(0, 1fr) auto; } .vessel.vessel .vit.vit :deep(.vm-row .bar) { grid-column: 1 / -1; grid-row: 2; } .vessel.vessel .vit.vit :deep(.vm-row .n) { grid-column: 3; } .vessel .vit.vit :deep(.w) { visibility: visible; }
  .vessel.vessel .flight.flight { grid-area: fl; margin: 10px 0 0 12px; }
  .ft.ft { height: 42px; --cols: minmax(0, 37fr) minmax(0, 63fr); }
  .vessel .face.face { display: none; }
  /* on foot: the picture's column is as wide as a whole 16:9 picture needs, the figure has what is left */
  .walk.walk.walk.cam { --camw: max(150px, min(37cqw, (100cqh - 62px - var(--guns, 0) * 28px) * 16 / 9)); grid-template-columns: calc(var(--camw) + 12px) minmax(0, 1fr) minmax(150px, min(320px, 37cqw)); }
  .walk.walk.walk.cam.in:not(#_) > .pic { aspect-ratio: 16 / 9; width: auto; height: auto; justify-self: stretch; align-self: start; margin-inline: 12px 0; }
  .walk.walk.walk:not(.cam).in:not(#_) > .pic { height: auto; }
  .vessel.vessel .pic.pic.pic { aspect-ratio: auto; height: min(37cqw * 9 / 16, 100cqh - 96px); }
}
/* low and no camera: the readings have the room, in two columns so that they never reach the foot */
@container person (((min-aspect-ratio: 1 / 1) and (min-width: 300px) and (max-height: 400px)) or ((min-aspect-ratio: 3 / 2) and (min-width: 480px))) {
  .walk.walk.walk.nofig:not(.cam) { grid-template: 'pic body' auto 'art body' minmax(0, 1fr) 'guns body' auto 'ev body' auto 'left body' auto 'job body' auto 'ft ft' auto / minmax(150px, 40fr) minmax(0, 60fr); }
  .walk.walk.walk.nofig:not(.cam) .vit.vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
}
/* a low one with a figure: two columns of bars too */
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) and (max-height: 300px) { .walk.walk.walk:not(.cam) .vit.vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; } }
/* nothing but the readings: they have the whole width, in every wide panel */
@container person (((min-aspect-ratio: 7 / 10) and (min-width: 400px)) or ((min-aspect-ratio: 1 / 1) and (min-width: 300px) and (max-height: 400px))) {
  .walk.walk.walk.bare:not(.cam) { grid-template: 'pic' auto 'body' minmax(0, 1fr) 'ft' auto / minmax(0, 1fr); }
  .walk.walk.walk.bare:not(.cam) > .art { display: none; }
  .walk.walk.walk.bare:not(.cam) .vit.vit { flex: none; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
}
/* low and narrow as well: the readings take the whole width, or their names would have to go */
@container person (max-width: 559px) and (min-width: 400px) and (max-height: 300px) and (min-aspect-ratio: 3 / 2) {
  .walk.walk.walk:not(.cam) { grid-template: 'pic' auto 'body' minmax(0, 1fr) 'ft' auto / minmax(0, 1fr); }
  .walk.walk.walk:not(.cam) > .art, .walk.walk.walk:not(.cam) > .arms, .walk.walk.walk:not(.cam) > .left, .walk.walk.walk:not(.cam) > .job, .walk.walk.walk:not(.cam) > .events.events { display: none !important; }
  .walk.walk.walk:not(.cam) .nosig { margin: 6px 12px 0; }
  .walk.walk.walk:not(.cam) .vit.vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; }
}
/* low: the guns stand under the picture, where their names have room; a low figure's box is asked about its own height */
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) and (max-height: 359px) {
  .walk.walk.walk.cam .art { container-type: size; }
  .walk.walk.walk.cam .events.events { display: none !important; }
}
/* a figure that would be tiny is left out altogether */
@container (max-height: 119px) { .walk.cam .art > * { display: none; } }
/* so low that the figure has left: the vitals have its room */
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) and (max-height: 250px) { .walk.walk.walk.cam { grid-template: 'pic body' minmax(0, 1fr) 'ft ft' 42px / calc(var(--camw) + 12px) minmax(0, 1fr); } }
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) and (max-width: 600px) { .vessel.vessel .body.body { padding-left: 10px; } .vessel.vessel .vit.vit :deep(.w) { letter-spacing: 0; font-size: 9.5px; } }
@container person (min-aspect-ratio: 3 / 2) and (min-width: 480px) and (max-width: 700px) { .vessel .pulse :deep(.w) { visibility: hidden; } .vessel .pulse .trace { left: 26px; right: 66px; } .vessel .pulse { --vm-font: 18px; } }
/* room for the ring under the camera */
@container person (min-aspect-ratio: 3 / 2) and (min-width: 760px) and (min-height: 440px) { .vessel.vessel.vessel.cam > .compass { display: grid; } .vessel.vessel.cam .corner { display: none; } }
/* the ship's name once: with a camera it stands on the picture */
.vessel.cam > .compass .type { display: none; } .vessel.cam > .compass { padding-top: 0; }
/* narrow and high: figure over the vitals, or it stays tiny beside them */
@container person (min-height: 760px) and (max-width: 330px) {
  .walk.walk.cam { grid-template: 'pic' auto 'art' minmax(0, 1fr) 'pulse' auto 'vit' auto 'guns' auto 'ev' auto 'left' auto 'job' auto 'ft' 46px / minmax(0, 1fr); }
  .walk.walk.cam .pulse { border: 0; height: 22px; } .walk.walk.cam .trace.trace { height: 22px; margin-top: -11px; } .walk.walk.cam .art { margin: 10px var(--pad) 0; --fig-at: 50% 0; min-height: 0; } .walk.walk.cam .vit { gap: 6px; margin: 4px var(--pad) 14px; --vm-size: 15px; --vm-font: 15px; }
  .walk.walk.cam .vit :deep(.vm-row) { grid-template-columns: 15px 58px minmax(0, 1fr) 44px; gap: 3px 8px; } .walk.walk.cam .vit :deep(.bar) { grid-column: 3; grid-row: 1; } .walk.walk.cam .vit :deep(.n) { grid-column: 4; text-align: right; } .walk.walk.cam .vit :deep(.w) { font-size: 10.5px; }
}
/* a ring too small to be read is left out */
@container (max-width: 59px) or (max-height: 59px) { .compass > :last-child { display: none; } }
/* what it is like outside: from 560 wide on, else in the opened view */
@container person (max-width: 559px) { .ft.air :deep(.rest .kv:not(.last)) { display: none; } }
/* a very low panel holds the readings and the foot: what else there is stands in the opened view */
@container person (max-height: 250px) { .walk.walk.walk .arms, .walk.walk.walk .left, .walk.walk.walk .job, .walk.walk.walk .events.events { display: none !important; } }
@container person (max-height: 250px) { .walk.walk.walk > .art { margin-top: 2px; } .walk.walk.walk .body.body { padding-top: 2px; } .vessel.vessel.vessel .flight { display: none; } .trace.trace.trace { display: none; } .body.body.body { padding-block: 2px; } .vit.vit.vit.vit { gap: 6px; } .pulse.pulse.pulse.pulse { flex: 0 0 30px; height: 30px; } }
/* Flight says the speed; where it has no room the foot does */
.ft:not(.air) :deep(.rest .kv:not(.last)) { display: none; }
@container person (max-height: 250px) { .ft.ft:not(.air) :deep(.rest .kv:not(.last)) { display: flex; } .walk.walk.cam .art { display: none; } }
@container person (max-height: 280px) { .walk.walk.walk .events.events { display: none !important; } }
/* one column and not high (four in a row under a ship): the picture gives way, Flight's speed goes to the foot */
@container person (min-height: 251px) and (max-height: 420px) and (max-aspect-ratio: 1 / 1) and (max-width: 399px) {
  .in:not(#_) > .pic { aspect-ratio: auto; height: min(100cqw * 9 / 16, 26cqh); } .in > .pic :deep(img) { object-fit: cover; }
  .walk.walk:not(.cam) > .art { min-height: 110px; }
  .vessel.vessel.vessel > .flight { display: none; } .ft.ft:not(.air) :deep(.rest .kv:not(.last)) { display: flex; }
}
/* long but not high, no camera: the ring stays one that can be read, Flight gives way */
@container person (max-height: 700px) and (max-aspect-ratio: 7 / 10) {
  .vessel:not(.cam) .nosig { display: none; }
  .vessel.vessel:not(.cam) > .compass { flex: 1 0 108px; margin-top: 4px; padding-top: 16px; }
  .vessel.vessel:not(.cam) > .flight { flex: 0 1 160px; margin-top: 4px; }
}
/* a wide camera in a low panel must not push the end out */
@container person (min-width: 320px) and (max-height: 620px) and (max-aspect-ratio: 7 / 10) { .walk.cam > .pic { aspect-ratio: auto; height: 172px; } .walk.cam > .pic :deep(img) { object-fit: cover; } }
</style>
