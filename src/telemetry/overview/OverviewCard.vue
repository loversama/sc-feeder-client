<script setup lang="ts">
/**
 * One card of the overview: a ship with its crew, or a person on foot. A shared camera comes first (Auto), else the
 * ship's ring or the figure; with a camera the ring stands in its corner and a click swaps the two on this card.
 */
import VitalMark from '../parts/VitalMark.vue';
import { vitalList } from '../../../shared/telemetry/vitals';
import { computed, ref, watch } from 'vue';
import CamsBar from '../cams/CamsBar.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import FigureStill from '../figure/FigureStill.vue';
import LastShipMini from '../parts/LastShipMini.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import { newestText, type Note } from '../cams/rules/note';
import OverviewGuns from './OverviewGuns.vue';
import { gunsOf } from './rules';
import { textWidth } from './text-width';
import { etaText, type Doing, type Trip } from '../cams/rules/ship-trip';
import type { Item } from './rules';
import { agoText, lvlHull, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

const props = withDefaults(defineProps<{ item: Item; cams: Map<string, Cam>; notes: Map<string, Note>; picture: 'auto' | 'camera' | 'ship'; now: number; doing?: Doing; trip?: Trip | null; /** how wide the card is, when known */ wide?: number }>(), { doing: () => CALM, trip: null, wide: 0 });
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();
/** A live view while the card is pointed at or has the focus, of the camera on it. */
const point = (on: boolean) => emit('point', on && camera.value && filmed.value ? filmed.value.row.id : null);
const ship = computed(() => props.item.tile.ship);
const mates = computed(() => props.item.tile.mates);
const lead = computed(() => mates.value[0]);
const lost = computed(() => props.item.tile.state === 'lost');
/** The pilot's camera, else the first one somebody aboard shares. */
const filmed = computed(() => mates.value.find((m) => props.cams.has(m.row.id)));
const swapped = ref(false);
/** There is a true picture of them in the gear they share; without one the readings take its place. */
const drawn = ref(false);
const left = computed(() => (ship.value ? undefined : lead.value.extra));
watch(() => props.picture, () => (swapped.value = false));
const camera = computed(() => (props.picture === 'camera' ? !swapped.value : props.picture === 'ship' ? swapped.value : !!filmed.value !== swapped.value));
const note = computed(() => props.notes.get(lead.value.row.id));
const place = computed(() => (props.trip ? `To ${props.trip.to}${props.trip.eta !== null ? `, ${etaText(props.trip.eta)}` : ''}` : (note.value?.place ?? '')));
const speed = computed(() => ship.value?.readouts.find((r) => r.label === 'Speed'));
const flight = computed(() => (lost.value || !ship.value ? '' : ship.value.landed ? 'Landed' : speed.value ? `${speed.value.value} ${speed.value.unit}` : ''));
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (lost.value || !ship.value ? [] : (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value!.faces[i], why: props.doing.faces[i] }))));
/** A zero is never a white number: shot down, or else off. */
const off = computed(() => (props.doing.shields === 'down' ? 'Down' : 'Off'));
const vitals = computed(() => {
  const r = lead.value.row;
  if (lost.value) return [];
  return vitalList(r).filter((v) => v.pct !== null);
});
/** In a ship, the newest thing that happened to anybody aboard. */
const last = computed(() => newestText(mates.value.map((m) => m.row.id), props.notes, props.now));
const armed = computed(() => !ship.value && gunsOf(lead.value.extra?.gear).length > 0);
/** Nothing to read beside the camera (only that is shared, or there is no signal): the picture takes the room. */
const bare = computed(() => camera.value && !ship.value && !vitals.value.length && (lost.value || (!lead.value.person.bpm && !armed.value)));
/** Without a signal the header says how old what is shown is. */
const tag = computed(() => {
  if (lost.value) return `No signal ${agoText(props.now, lead.value.row.live?.receivedAt ?? '')}`.trim();
  // the fault is never cut: where it doesn't fit beside the ship's name it goes without the person's. 67 = the header's
  // padding, marker and gaps
  const tight = ship.value && props.wide && textWidth(props.item.title, 11.5, 800, 0.2) + textWidth(props.item.tag, 10, 700, 0.16) + 67 > props.wide;
  return (tight && props.item.short) || props.item.tag;
});
</script>

<template>
  <div class="card" :data-test="ship ? 'ov-ship' : 'ov-person'" @pointerenter="point(true)" @pointerleave="point(false)" @focusin="point(true)" @focusout="point(false)">
    <CamsPanel :title="item.title" :tag="tag" :tone="item.tone" flush>
      <div class="box">
        <div class="in" :class="{ cam: camera, vessel: ship, lost, bare }">
          <div v-if="camera" class="pic">
            <CamsPicture :id="(filmed ?? lead).row.id" :key="(filmed ?? lead).row.id" :cams="cams" :name="ship ? (filmed ?? lead).row.name : ''" :state="(filmed ?? lead).person.state" />
            <button v-if="ship" type="button" class="corner" title="Show the ship" aria-label="Show the ship" @click.stop="swapped = !swapped"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" /></button>
          </div>
          <div class="body">
            <div v-if="!camera" v-show="ship || drawn || filmed" class="art">
              <ShipScope v-if="ship" :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" />
              <FigureStill v-else :gear="lead.extra?.gear" @drawn="drawn = $event" />
              <button v-if="filmed" type="button" class="corner cambtn" title="Show the camera" aria-label="Show the camera" @click.stop="swapped = !swapped">Camera</button>
            </div>
            <div class="read" :class="{ armed }">
              <template v-if="ship">
                <CamsBar v-if="ship.hull !== null" label="Hull" :pct="lost ? null : ship.hull" :level="lost ? '' : lvlHull(ship.hull)" />
                <CamsBar v-if="ship.shields !== null" label="Shields" :pct="lost ? null : ship.shields" :color="!lost && ship.shields ? shieldFaceColor(ship.shields) : ''" :word="lost || ship.shields ? '' : off" :level="lost || ship.shields ? '' : off === 'Down' ? 'bad' : 'off'" />
                <div v-if="faces.length" class="faces"><CamsBar v-for="f in faces" :key="f.label" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'down' ? 'Down' : 'Off'" :level="f.pct ? '' : f.why === 'down' ? 'bad' : 'off'" /></div>
              </template>
              <template v-else>
                <VitalMark v-if="lead.person.bpm && !lost" class="pulse" kind="heart" :value="lead.person.bpm" :level="lead.person.heart" />
                <div v-if="vitals.length" class="vit"><VitalMark v-for="v in vitals" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" /></div>
                <OverviewGuns v-if="armed" :gear="lead.extra?.gear" :columns="!camera && !drawn ? 2 : 1" />
              </template>
            </div>
          </div>
          <div v-if="ship" class="crew">
            <button v-for="m in mates.slice(0, 4)" :key="m.row.id" type="button" class="mate" data-test="ov-crew" @click.stop="emit('open', m.row.id)">
              <small>{{ m.row.role || m.row.seat || 'Crew' }}</small><b>{{ m.row.name }}</b>
              <span class="hr" :class="m.person.heart"><template v-if="m.person.bpm && m.person.state !== 'lost'"><VitalMark kind="heart" shape="icon" :value="m.person.bpm" :level="m.person.heart" />{{ m.person.bpm }}</template></span>
              <span :class="m.row.health === null ? '' : lvlVital(m.row.health)">{{ m.row.health === null || m.person.state === 'lost' ? '' : `${m.row.health}%` }}</span>
              <span class="o2" :class="m.row.oxygen === null ? '' : lvlVital(m.row.oxygen)">{{ m.row.oxygen === null || m.person.state === 'lost' ? '' : `O2 ${m.row.oxygen}%` }}</span>
            </button>
            <p v-if="mates.length > 4" class="more">+{{ mates.length - 4 }}</p>
          </div>
          <LastShipMini v-if="!ship && left?.lastShip" class="left-ship" :ship="left.lastShip" :live="left.live" :now="now" />
          <div class="foot">
            <p class="kv"><small>Place</small><b :title="place">{{ place || '—' }}</b></p>
            <p v-if="ship" class="kv"><small>Flight</small><b>{{ flight || '—' }}</b></p>
            <p class="kv last"><small>Last</small><b :title="last">{{ last || '—' }}</b></p>
          </div>
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="`Open ${item.title}`" data-test="ov-open" @click="emit('open', lead.row.id)" />
  </div>
</template>

<style scoped>
.card { position: relative; display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.card > :first-child { min-height: 0; } .card :deep(.void-panel-in), .card :deep(.void-panel-b) { min-height: 0; }
.hit { position: absolute; inset: 0; z-index: 1; border: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
/* All cards of a row are as high as each other; what a card holds takes the room, the ring and the figure first. */
.box { flex: 1; min-width: 0; min-height: 0; container: card / size; display: flex; flex-direction: column; }
.in { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.pic { grid-area: pic; position: relative; flex: none; display: grid; height: min(56.25cqw, 45cqh); }
.corner { position: absolute; z-index: 2; right: 6px; bottom: 6px; border: 1px solid var(--tl-line); background: rgba(11, 11, 14, 0.82); color: #fff; cursor: pointer; }
.pic .corner { width: clamp(56px, 18cqw, 96px); height: clamp(56px, 18cqw, 96px); padding: 2px; }
.pic :deep(.stamp) { top: 8px; bottom: auto; }
.corner :deep(.arm), .corner :deep(.labels), .corner :deep(.hdg) { display: none; }
.cambtn { padding: 4px 8px; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
.body { grid-area: body; flex: 1; min-height: 0; display: flex; align-items: stretch; gap: 14px; padding: 8px 14px; overflow: hidden; }
.vessel .art { flex-basis: 52%; }
.art { position: relative; flex: 0 0 40%; min-height: 0; container-type: size; display: grid; place-items: center; }
.art > :first-child { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); } .art > img:first-child { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.lost .art, .lost .corner { filter: grayscale(1) brightness(0.8); }
/* one group of readings, close together and in the middle; with guns it starts at the top */
.read { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: clamp(6px, 4cqh, 22px); }
.read > :deep(.bar), .read > .pulse, .read > .vit, .faces { flex: none; } .read.armed { justify-content: flex-start; gap: 8px; }
.read :deep(.bar.off b) { color: var(--tl-faint); }
.faces { display: none; gap: 4px; }
p { margin: 0; } small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.pulse { --vm-size: 18px; --vm-font: 21px; } .vit { --vm-size: 14px; --vm-font: 13px; display: flex; flex-direction: column; gap: clamp(5px, 2cqh, 9px); }
/* hearts are purple like everywhere; amber and red say something */
.card :deep(.vm.heart.ok) { --vm-col: var(--tl-acc); }
.warn { color: var(--tl-warn); } .bad { color: var(--tl-bad); }
.cam .vit { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(5px, 2cqh, 9px) 16px; }
.crew { grid-area: crew; flex: none; margin: 0 14px; border-top: 1px solid var(--tl-line-soft); }
.mate { position: relative; z-index: 2; width: 100%; display: grid; grid-template-columns: fit-content(30%) minmax(0, 1fr) auto auto auto; gap: 10px; align-items: center; min-height: 27px; padding: 0; border: 0; border-bottom: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.mate:last-of-type { border-bottom: 0; } .mate:hover { background: var(--tl-raise); } .mate:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.mate small, .mate b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mate b { color: #fff; } .mate span { min-width: 34px; text-align: right; white-space: nowrap; font-weight: 700; } .o2 { color: var(--tl-dim); } .o2.warn { color: var(--tl-warn); } .o2.bad { color: var(--tl-bad); }
.hr { --vm-size: 11px; display: flex; justify-content: flex-end; align-items: center; gap: 4px; color: #fff; } .hr.warn { color: var(--tl-warn); } .hr.bad { color: var(--tl-bad); }
.more { text-align: right; font-size: 11px; color: var(--tl-dim); }
.left-ship { grid-area: left; flex: none; margin: 0 14px; border-top: 1px solid var(--tl-line-soft); }
.foot { grid-area: foot; flex: none; display: flex; align-items: flex-end; gap: 14px; margin: 0 14px; padding: 6px 0 8px; border-top: 1px solid var(--tl-line-soft); }
.kv { display: flex; flex-direction: column; min-width: 0; flex: 0 1 auto; } .kv b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .foot .last { margin-left: auto; text-align: right; }
/* room inside: the four sides beside the ring */
@container card (min-height: 365px) { .faces { display: grid; } .cam .faces { display: none; } }
/* a low card: the camera at the left, the readings beside it */
@container card (max-height: 419px) {
  .in.cam { display: grid; grid-template: "pic body" minmax(0, 1fr) "crew crew" auto "left left" auto "foot foot" auto / minmax(0, 45%) minmax(0, 1fr); }
  .cam .pic { height: auto; align-self: center; aspect-ratio: 16 / 9; } .cam .vit { display: flex; }
  .pic .corner { width: 56px; height: 56px; right: 3px; bottom: 3px; } .pulse { --vm-size: 14px; --vm-font: 15px; }
}
/* a low card: the readings a little closer, so that one gun still fits */
@container card (max-height: 359px) { .read.armed, .read.armed .vit { gap: 6px; } .body:has(.armed) { padding-block: 4px; } }
@container card (max-width: 380px) { .mate { gap: 6px; } .o2 { display: none; } .art { flex-basis: 40%; } .body { gap: 10px; padding-inline: 10px; } }
/* wide: the camera and the large ring side by side */
@container card (min-width: 700px) and (min-height: 420px) {
  .in.cam { display: grid; grid-template: "pic body" minmax(0, 1fr) "crew crew" auto "left left" auto "foot foot" auto / minmax(0, 1.5fr) minmax(0, 1fr); }
  .cam .pic { height: auto; align-self: center; aspect-ratio: 16 / 9; } .cam.vessel .faces { display: grid; } .cam .vit { display: flex; }
}
/* only a camera: no empty half below it */
.in.cam.bare { display: flex; } .in.bare .pic { flex: 1; height: auto; min-height: 0; aspect-ratio: auto; align-self: stretch; } .in.bare .body { display: none; }
</style>
