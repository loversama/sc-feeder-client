<script setup lang="ts">
/**
 * One card of the overview: a ship with its crew, or a person on foot. A shared camera comes first (Auto), else the
 * ship's ring or the figure; with a camera the ring stands in its corner and a click swaps the two on this card.
 */
import { computed, ref, watch } from 'vue';
import CamsBar from '../cams/CamsBar.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import FigureStill from '../figure/FigureStill.vue';
import LastShipMini from '../parts/LastShipMini.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import { HEART } from '../cams/rules/icons';
import { lastText, type Note } from '../cams/rules/note';
import { etaText, type Doing, type Trip } from '../cams/rules/ship-trip';
import type { Item } from './rules';
import { lvlHull, lvlNeed, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

const props = withDefaults(defineProps<{ item: Item; cams: Map<string, Cam>; notes: Map<string, Note>; picture: 'auto' | 'camera' | 'ship'; now: number; doing?: Doing; trip?: Trip | null }>(), { doing: () => CALM, trip: null });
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
const off = computed(() => (props.doing.shields === 'down' ? 'Down' : props.doing.shields === 'off' ? 'Off' : ''));
const vitals = computed(() => {
  const r = lead.value.row;
  if (lost.value) return [];
  return ([['Health', r.health, lvlVital], ['Oxygen', r.oxygen, lvlVital], ['Water', r.thirst, lvlNeed], ['Food', r.hunger, lvlNeed]] as const).filter((v) => v[1] !== null).map(([label, pct, level]) => ({ label, pct: pct as number, level: level(pct as number) }));
});
const last = computed(() => (note.value?.events?.[0] ? lastText(note.value.events[0], props.now) : ''));
</script>

<template>
  <div class="card" :data-test="ship ? 'ov-ship' : 'ov-person'" @pointerenter="point(true)" @pointerleave="point(false)" @focusin="point(true)" @focusout="point(false)">
    <CamsPanel :title="item.title" :tag="item.tag" :tone="item.tone" flush>
      <div class="box">
        <div class="in" :class="{ cam: camera, vessel: ship }">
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
            <div class="read">
              <template v-if="ship">
                <template v-if="!lost">
                  <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
                  <CamsBar v-if="ship.shields !== null" label="Shields" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : off" />
                </template>
                <div v-if="faces.length" class="faces"><CamsBar v-for="f in faces" :key="f.label" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'off' ? 'Off' : 'Down'" /></div>
                <div class="two"><p class="kv"><small>Place</small><b>{{ place || '—' }}</b></p><p v-if="flight" class="kv"><small>Flight</small><b>{{ flight }}</b></p></div>
              </template>
              <template v-else>
                <p v-if="lead.person.bpm && !lost" class="heart" :class="lead.person.heart"><small>Heart rate</small><b><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ lead.person.bpm }}</b></p>
                <div class="vit"><CamsBar v-for="v in vitals" :key="v.label" :label="v.label" :pct="v.pct" :level="v.level" /></div>
              </template>
            </div>
          </div>
          <div v-if="ship" class="crew">
            <button v-for="m in mates.slice(0, 4)" :key="m.row.id" type="button" class="mate" data-test="ov-crew" @click.stop="emit('open', m.row.id)">
              <small>{{ m.row.role || m.row.seat || 'Crew' }}</small><b>{{ m.row.name }}</b>
              <span class="hr" :class="m.person.heart"><template v-if="m.person.bpm && m.person.state !== 'lost'"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ m.person.bpm }}</template></span>
              <span :class="m.row.health === null ? '' : lvlVital(m.row.health)">{{ m.row.health === null || m.person.state === 'lost' ? '' : `${m.row.health}%` }}</span>
              <span class="o2">{{ m.row.oxygen === null || m.person.state === 'lost' ? '' : `O2 ${m.row.oxygen}%` }}</span>
            </button>
            <p v-if="mates.length > 4" class="more">+{{ mates.length - 4 }}</p>
          </div>
          <LastShipMini v-if="!ship && left?.lastShip" class="left-ship" :ship="left.lastShip" :live="left.live" :now="now" />
          <div v-if="!ship" class="foot"><p class="kv"><small>Place</small><b>{{ place || '—' }}</b></p><p v-if="last" class="kv last"><small>Last</small><b>{{ last }}</b></p></div>
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="`Open ${item.title}`" data-test="ov-open" @click="emit('open', lead.row.id)" />
  </div>
</template>

<style scoped>
.card { position: relative; flex: none; min-width: 0; font-variant-numeric: tabular-nums; }
.hit { position: absolute; inset: 0; z-index: 1; border: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
/* As high as what it shows; the width decides how it stands. */
.box { min-width: 0; container: card / inline-size; }
.in { display: flex; flex-direction: column; }
.pic { position: relative; display: grid; aspect-ratio: 16 / 9; width: 100%; }
.corner { position: absolute; z-index: 2; right: 6px; bottom: 6px; border: 1px solid var(--tl-line); background: rgba(11, 11, 14, 0.82); color: #fff; cursor: pointer; }
.pic .corner { width: clamp(64px, 18cqw, 96px); height: clamp(64px, 18cqw, 96px); padding: 2px; }
.corner :deep(.arm), .corner :deep(.labels), .corner :deep(.hdg) { display: none; }
.cambtn { padding: 4px 8px; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
.body { display: flex; align-items: center; gap: 14px; padding: 12px 14px; }
.art { position: relative; flex: 0 0 44%; height: 300px; container-type: size; display: grid; place-items: center; }
.art > :first-child { width: min(100cqw, 100cqh); height: min(100cqw, 100cqh); } .art > img:first-child { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.left-ship { margin: 0 14px; border-top: 1px solid var(--tl-line-soft); }
.read { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.faces { display: grid; gap: 5px; } .two { display: flex; flex-wrap: wrap; gap: 8px 20px; }
p { margin: 0; } small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.kv { display: flex; flex-direction: column; min-width: 0; max-width: 100%; } .kv b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.heart { display: flex; justify-content: space-between; align-items: center; color: var(--tl-acc); } .heart b { display: flex; align-items: center; gap: 8px; font-size: 21px; color: #fff; } .heart svg { width: 16px; fill: currentColor; }
.warn { color: var(--tl-warn); } .bad { color: var(--tl-bad); } .heart.warn { color: var(--tl-warn); } .heart.bad { color: var(--tl-bad); }
.vit { display: flex; flex-direction: column; gap: 14px; }
/* under or beside a camera the vitals stand two by two */
.cam .vit { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
.crew { margin: 0 14px; padding-bottom: 6px; border-top: 1px solid var(--tl-line-soft); }
.mate { position: relative; z-index: 2; width: 100%; display: grid; grid-template-columns: 76px minmax(0, 1fr) 52px 40px 56px; gap: 8px; align-items: center; min-height: 28px; padding: 0; border: 0; border-bottom: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.mate:last-of-type { border-bottom: 0; } .mate:hover { background: var(--tl-raise); } .mate:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.mate small, .mate b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mate b { color: #fff; } .mate span { text-align: right; white-space: nowrap; font-weight: 700; } .o2 { color: var(--tl-dim); }
.hr { display: flex; justify-content: flex-end; align-items: center; gap: 4px; color: var(--tl-acc); } .hr.warn { color: var(--tl-warn); } .hr.bad { color: var(--tl-bad); } .hr svg { width: 11px; fill: currentColor; }
.more { text-align: right; font-size: 11px; color: var(--tl-dim); }
.foot { display: flex; justify-content: space-between; gap: 12px; margin: 0 14px; padding: 8px 0 10px; border-top: 1px solid var(--tl-line-soft); } .foot .last { margin-left: auto; text-align: right; min-width: 0; }
.cam .faces { display: none; }
/* A wide card: the camera at the left, the large ring or the readings beside it. */
@container card (min-width: 700px) {
  .in.cam { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); align-items: center; }
  .cam .pic { grid-area: 1 / 1; } .cam .body { grid-area: 1 / 2; } .cam > .crew, .cam > .foot { grid-column: 1 / -1; }
  .cam.vessel .faces { display: grid; } .cam .vit { grid-template-columns: 1fr; gap: 14px; }
}
@container card (max-width: 380px) { .mate { grid-template-columns: 60px minmax(0, 1fr) 48px 38px; } .o2 { display: none; } .art { flex-basis: 40%; height: 250px; } .body { gap: 10px; padding-inline: 10px; } }
</style>
