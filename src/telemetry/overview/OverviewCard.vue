<script setup lang="ts">
/**
 * One card of the overview: a ship with its crew, or a person on foot. A shared camera comes first (Auto), else the
 * ship's ring or the figure; with a camera the ring stands in its corner and a click swaps the two on this card.
 */
import { useFilmed } from '../cams/place';
import VitalMark from '../parts/VitalMark.vue';
import { vitalList } from '../../../shared/telemetry/vitals';
import { computed, ref, watch } from 'vue';
import CamsBar from '../cams/CamsBar.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import CamsShape from '../cams/CamsShape.vue';
import CardFoot from '../parts/CardFoot.vue';
import FigureStill from '../figure/FigureStill.vue';
import LastShipMini from '../parts/LastShipMini.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import { newestText, type Note } from '../cams/rules/note';
import OverviewGuns from './OverviewGuns.vue';
import { flightCell, gunsOf, inC, readingsOf } from './rules';
import { textWidth } from './text-width';
import { etaText, type Doing, type Trip } from '../cams/rules/ship-trip';
import type { Item } from './rules';
import { agoText, lvlHull, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

const props = withDefaults(defineProps<{ item: Item; cams: Map<string, Cam>; notes: Map<string, Note>; picture: 'auto' | 'camera' | 'ship'; now: number; doing?: Doing; trip?: Trip | null; /** how wide the card is, when known */ wide?: number; /** list lines and lines of readings, shared by the row */ lines?: number; reads?: number; tall?: boolean }>(), { doing: () => CALM, trip: null, wide: 0, lines: 3, reads: 3, tall: false });
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();
/** A live view while the card is pointed at or has the focus, of the camera on it. */
const point = (on: boolean) => emit('point', on && camera.value && filmed.value ? filmed.value.row.id : null);
const ship = computed(() => props.item.tile.ship);
const mates = computed(() => props.item.tile.mates);
const lead = computed(() => mates.value[0]);
const lost = computed(() => props.item.tile.state === 'lost');
/** The pilot's camera, else the first one somebody aboard shares. */
const inPicture = useFilmed(() => props.cams);
const filmed = computed(() => mates.value.find((m) => props.cams.has(m.row.id)) ?? mates.value.find((m) => inPicture(m.row.id)));
const swapped = ref(false);
const left = computed(() => (ship.value ? undefined : lead.value.extra));
/** null = still being drawn: no shape jumps to armour a moment later. */
const drawn = ref<boolean | null>(null);
watch(() => props.picture, () => (swapped.value = false));
const camera = computed(() => (props.picture === 'camera' ? !swapped.value : props.picture === 'ship' ? swapped.value : !!filmed.value !== swapped.value));
const note = computed(() => props.notes.get(lead.value.row.id));
// without a ship there is no Flight cell: a jump's speed stands with the way then
const place = computed(() => (props.trip ? [`To ${props.trip.to}${props.trip.eta !== null ? `, ${etaText(props.trip.eta)}` : ''}`, ship.value ? '' : inC(props.trip)].filter(Boolean).join(', ') : (note.value?.place ?? '')));
const flight = computed(() => (lost.value || !ship.value ? '' : flightCell(ship.value, props.trip)));
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (lost.value || !ship.value ? [] : (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value!.faces[i], why: props.doing.faces[i] }))));
/** A zero is never a white number: shot down, or else off. */
const off = computed(() => (props.doing.shields === 'down' ? 'Down' : 'Off'));
const vitals = computed(() => {
  const r = lead.value.row;
  const known = vitalList(r).filter((v) => v.pct !== null);
  // without a signal the rows stay and the numbers go
  return lost.value ? known.map((v) => ({ ...v, pct: null, level: 'na' as const })) : known;
});
/** In a ship, the newest thing that happened to anybody aboard. */
const last = computed(() => newestText(mates.value.map((m) => m.row.id), props.notes, props.now));
const armed = computed(() => !ship.value && gunsOf(lead.value.extra?.gear).length > 0);
/** Nothing to read beside the camera (only that is shared, or there is no signal): the picture takes the room. */
const bare = computed(() => camera.value && !ship.value && !left.value?.lastShip && !vitals.value.length && (lost.value || (!lead.value.person.bpm && !armed.value)));
/** The contract they share, with the pilot's before anybody else's. */
const job = computed(() => (lost.value ? undefined : mates.value.find((m) => m.extra?.contract)?.extra?.contract));
/** As many as the row has lines for: a high one lists everybody aboard, up to eight; a low one four. */
const crew = computed(() => mates.value.slice(0, props.tall ? Math.max(4, props.lines - (job.value ? 1 : 0)) : 4));
const dead = computed(() => !ship.value && lead.value.person.state === 'dead');
const three = computed(() => !ship.value && readingsOf(lead.value) === 3);
/** A contract stands directly under the last line of the list: so many lines down. */
const jobAt = computed(() => {
  if (ship.value) return crew.value.length;
  const guns = gunsOf(lead.value.extra?.gear).length;
  return Math.min(4, camera.value ? Math.ceil(guns / 2) : guns);
});
/** No readings at all: the picture takes both columns. */
const mute = computed(() => !ship.value && !lost.value && !lead.value.person.bpm && !vitals.value.length);
/** What stands at the foot of the list: a contract over a last ship. */
const under = computed(() => (job.value ? 28 : 0) + (!ship.value && left.value?.lastShip ? 56 : 0));
/** Without a signal the header says how old what is shown is. */
const tag = computed(() => {
  // the state is never cut: where it doesn't fit beside the name it is said shorter. 67 = the header's padding, marker and gaps
  const tight = (text: string) => !!props.wide && textWidth(props.item.title, 11.5, 800, 0.2) + textWidth(text, 10, 700, 0.16) + 67 > props.wide;
  if (lost.value) {
    const age = agoText(props.now, lead.value.row.live?.receivedAt ?? '').replace(/ ago$/, '');
    const long = `Last seen ${age}`.trim();
    return age && tight(long) ? `${age} ago` : long;
  }
  return (ship.value && tight(props.item.tag) && props.item.short) || props.item.tag;
});
</script>

<template>
  <div class="card" :data-test="ship ? 'ov-ship' : 'ov-person'" @pointerenter="point(true)" @pointerleave="point(false)" @focusin="point(true)" @focusout="point(false)">
    <CamsPanel :title="item.title" :tag="tag" :tone="item.tone" flush>
      <template #title><span :title="item.title">{{ item.title }}</span></template>
      <div class="box">
        <div class="in" :class="{ tall, low: !tall, cam: camera, vessel: ship, lost, dead, bare, mute, armed, under, three }" :style="{ '--lines': lines, '--reads': reads, '--under': `${under}px` }">
          <div v-if="camera" class="pic">
            <CamsPicture :id="(filmed ?? lead).row.id" :key="(filmed ?? lead).row.id" :cams="cams" :name="ship ? (filmed ?? lead).row.name : ''" :state="(filmed ?? lead).person.state" />
            <button v-if="ship" type="button" class="corner" title="Show the ship" aria-label="Show the ship" @click.stop="swapped = !swapped"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" /></button>
          </div>
          <div v-else class="art">
            <ShipScope v-if="ship" :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" />
            <!-- no gear or no model of it: the grey shape -->
            <template v-else>
              <FigureStill v-if="lead.extra?.gear" :gear="lead.extra.gear" @drawn="drawn = $event" />
              <CamsShape v-if="!lead.extra?.gear || drawn === false" />
            </template>
            <button v-if="filmed" type="button" class="corner cambtn" title="Show the camera" aria-label="Show the camera" @click.stop="swapped = !swapped">Camera</button>
          </div>
          <div class="read">
            <template v-if="ship">
              <CamsBar v-if="ship.hull !== null" label="Hull" :pct="lost ? null : ship.hull" :level="lost ? '' : lvlHull(ship.hull)" />
              <CamsBar v-if="ship.shields !== null" label="Shields" :pct="lost ? null : ship.shields" :color="!lost && ship.shields ? shieldFaceColor(ship.shields) : ''" :word="lost || ship.shields ? '' : off" :level="lost || ship.shields ? '' : off === 'Down' ? 'bad' : 'off'" />
              <div v-if="faces.length" class="faces"><CamsBar v-for="f in faces" :key="f.label" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'down' ? 'Down' : 'Off'" :level="f.pct ? '' : f.why === 'down' ? 'bad' : 'off'" /></div>
            </template>
            <template v-else>
              <VitalMark v-if="lead.person.bpm || lost" class="pulse" kind="heart" shape="row" :value="lost ? null : lead.person.bpm" :level="lost ? 'na' : lead.person.heart" />
              <div v-if="vitals.length" class="vit"><VitalMark v-for="v in vitals" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" /></div>
            </template>
          </div>
          <OverviewGuns v-if="armed" class="guns-list" :gear="lead.extra?.gear" :columns="camera ? 2 : 1" />
          <div v-if="ship" class="crew">
            <button v-for="(m, n) in crew" :key="m.row.id" type="button" class="mate" data-test="ov-crew" @click.stop="emit('open', m.row.id)">
              <small :title="m.row.role || m.row.seat || 'Crew'">{{ m.row.role || m.row.seat || 'Crew' }}</small><span class="who"><b :title="m.row.name">{{ m.row.name }}</b><i v-if="n === crew.length - 1 && mates.length > crew.length" class="more">+{{ mates.length - crew.length }} more</i></span>
              <span class="hr" :class="m.person.heart"><template v-if="m.person.bpm && m.person.state !== 'lost'"><VitalMark kind="heart" shape="icon" :value="m.person.bpm" :level="m.person.heart" />{{ m.person.bpm }}</template></span>
              <span :class="m.row.health === null ? '' : lvlVital(m.row.health)">{{ m.row.health === null || m.person.state === 'lost' ? '' : `${m.row.health}%` }}</span>
              <span class="o2" :class="m.row.oxygen === null ? '' : lvlVital(m.row.oxygen)">{{ m.row.oxygen === null || m.person.state === 'lost' ? '' : `O2 ${m.row.oxygen}%` }}</span>
            </button>
          </div>
          <p v-if="job" class="job" :style="{ '--at': jobAt }" :title="[job.name, job.objective, job.organization].filter(Boolean).join(' · ')"><small>Contract</small><b>{{ job.name }}</b></p>
          <LastShipMini v-if="!ship && left?.lastShip" class="left-ship" :ship="left.lastShip" :live="left.live" :now="now" />
          <CardFoot :place="place" :flight="ship ? flight : null" :last="last" />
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
.box { flex: 1; min-width: 0; min-height: 0; container: card / size; display: flex; flex-direction: column; }
/* One grid: picture | readings, then the list, then the foot. A list line is 28 high; a row of cards shares --lines, so
   the list and the foot start at one height in all of them. */
.in { --u: 28px; --cols: minmax(0, 48fr) minmax(0, 52fr); flex: 1; min-height: 0; display: grid; grid-template: "pic read" minmax(0, 1fr) "list list" calc(var(--lines) * var(--u) + 1px) "foot foot" 46px / var(--cols); column-gap: 14px; padding: 0 14px; }
.pic, .art { grid-area: pic; position: relative; margin: 10px 0; min-width: 0; min-height: 0; }
.pic { container: camp / inline-size; display: grid; align-self: start; width: 100%; aspect-ratio: 16 / 9; max-height: calc(100% - 20px); }
.art { container-type: size; display: grid; place-items: center; }
.art > :first-child { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); } .art > img:first-child, .art > img.shape { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
/* a person stands down to the foot, or to their last ship */
.in:not(.vessel) .art { grid-row: 1 / 3; }
.in.under:not(.vessel) .art { margin-bottom: calc(var(--under) + 6px); }
.corner { position: absolute; z-index: 2; right: 4px; bottom: 4px; border: 1px solid var(--tl-line); background: rgba(11, 11, 14, 0.82); color: #fff; cursor: pointer; }
.pic .corner { width: clamp(48px, 13cqw, 96px); height: clamp(48px, 13cqw, 96px); padding: 2px; }
.pic :deep(.stamp) { top: 8px; bottom: auto; }
@container camp (max-width: 259px) { .pic :deep(.name), .pic :deep(.stamp) { font-size: 12.5px; } .pic :deep(.name) { max-width: calc(100% - 96px); } }
.corner :deep(.arm), .corner :deep(.labels), .corner :deep(.hdg) { display: none; }
.cambtn { padding: 4px 8px; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
/* dead is red and a lost connection grey, the same as on the Cams page */
.lost .art, .lost .corner { filter: grayscale(1) brightness(0.62); }
.dead .art { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); }
/* the state is never cut: the name gives way */
.card :deep(.void-panel-h .ttl) { flex: 0 1 auto; } .card :deep(.void-panel-h .tag) { flex: none; max-width: 75%; }
p { margin: 0; } small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
/* readings from the top line, in one step for all: five rows that share the height, at most 44 each */
.read { grid-area: read; margin: 6px 0; min-width: 0; min-height: 0; overflow: hidden; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(5, minmax(0, 44px)); grid-auto-rows: minmax(0, 44px); gap: 0 14px; align-content: start; align-items: center; --vm-size: 14px; --vm-font: 13px; }
.vit, .faces { display: contents; }
.read > :deep(.bar), .pulse, .vit > :deep(.vm) { grid-column: 1 / -1; min-width: 0; }
/* the heart's word on the line of the bars' words */
.pulse { padding-bottom: 10px; }
.read :deep(.bar.off b) { color: var(--tl-faint); }
/* hearts are purple like everywhere; amber and red say something */
.card :deep(.vm.heart.ok) { --vm-col: var(--tl-acc); }
.warn { color: var(--tl-warn); } .bad { color: var(--tl-bad); }
/* the list: crew, or guns, or the last ship; always from the same line */
.crew { grid-area: list; border-top: 1px solid var(--tl-line-soft); }
.guns-list { grid-area: list; border-top: 1px solid transparent; }
.in:not(.cam) .guns-list { grid-column: 2; } .in.cam .guns-list { border-top-color: var(--tl-line-soft); }
.in.under .guns-list { margin-bottom: var(--under); }
.job { grid-area: list; align-self: start; margin: calc(var(--at) * var(--u) + 1px) 0 0; display: grid; grid-template-columns: 22% minmax(0, 1fr); align-items: center; height: var(--u); border-top: 1px solid var(--tl-line-soft); font-size: 12.5px; position: relative; z-index: 2; }
.job small { letter-spacing: 0.1em; } .job b { color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* beside guns that stand from the top, it waits at the foot */
.in.mute.armed .job { align-self: end; margin: 0 0 calc(var(--under) - var(--u)); }
.mate { position: relative; z-index: 2; width: 100%; display: grid; grid-template-columns: 22% minmax(0, 1fr) 46px 48px 66px; align-items: center; height: var(--u); padding: 0; border: 0; border-bottom: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.mate:last-of-type { border-bottom: 0; } .mate:hover { background: var(--tl-raise); } .mate:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.mate small { letter-spacing: 0.1em; padding-right: 8px; } .mate small, .mate b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mate b { min-width: 0; color: #fff; }
.who { display: flex; align-items: baseline; gap: 8px; min-width: 0; } .more { flex: none; font-style: normal; font-size: 11px; color: var(--tl-dim); }
.mate > span:not(.who) { text-align: right; white-space: nowrap; font-weight: 700; } .o2 { color: var(--tl-dim); } .o2.warn { color: var(--tl-warn); } .o2.bad { color: var(--tl-bad); }
.mate > .hr { --vm-size: 11px; display: flex; justify-content: flex-end; align-items: center; gap: 4px; color: #fff; } .mate > .hr.warn { color: var(--tl-warn); } .mate > .hr.bad { color: var(--tl-bad); }
.in .left-ship { grid-area: list; align-self: end; height: 56px; border-top: 1px solid var(--tl-line-soft); }
.foot { grid-area: foot; }
/* high: the picture over the whole width, the readings under it two to a line */
.in.tall { grid-template: "pic pic" minmax(0, 1fr) "read read" calc(var(--reads) * 30px + 4px) "list list" calc(var(--lines) * var(--u) + 1px) "foot foot" 46px / var(--cols); }
.in.tall:not(.vessel) .art { grid-row: 1; margin-bottom: 10px; }
.in.tall:not(.cam) .guns-list { grid-column: 1 / -1; border-top-color: var(--tl-line-soft); }
/* the whole width; where the list leaves it less than 16:9, the picture is cut a little, never by more than a quarter */
.tall .pic { align-self: center; justify-self: center; aspect-ratio: auto; height: calc(100% - 20px); max-height: calc((100cqw - 28px) * 9 / 16); max-width: calc((100cqh - var(--reads) * 30px - var(--lines) * var(--u) - 71px) * 2.37); }
.tall .read { margin: 0; grid-template-rows: none; grid-auto-rows: 30px; align-items: start; }
.tall .read > :deep(.bar), .tall .pulse, .tall .vit > :deep(.vm) { grid-column: auto; }
.tall .faces > :deep(.bar) { min-width: 0; }
.tall .pulse { padding: 0; }
.in.tall.three .read { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.in.tall.cam.bare .pic { grid-row: 1 / 4; }
@container card (min-width: 700px) { .in { --cols: minmax(0, 58fr) minmax(0, 42fr); } .read { --vm-size: 16px; --vm-font: 15px; } }
@container card (max-width: 380px) { .mate { grid-template-columns: 24% minmax(0, 1fr) 44px 46px; } .o2 { display: none; } }
/* only a camera: over both columns down to the foot, never cut by more than a quarter */
.in.cam.bare .pic { grid-area: 1 / 1 / 3 / 3; align-self: center; justify-self: center; aspect-ratio: auto; height: calc(100% - 20px); max-height: calc((100cqw - 28px) * 0.75); max-width: calc((100cqh - 66px) * 2.37); }
.in.bare .read { display: none; }
/* nobody shares vitals: no reading rows; the picture takes both columns, guns keep the right one */
.in.mute .read { display: none; }
.in.mute:not(.armed) .art, .in.mute .pic { grid-column: 1 / -1; }
.in.mute.armed:not(.cam) .guns-list { grid-column: 2; grid-row: 1 / 3; margin-top: 10px; }
</style>
