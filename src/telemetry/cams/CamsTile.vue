<script setup lang="ts">
/**
 * One person on the wall: their camera whole at 16:9, their readings beside it, a line under it. Alone in a ship the
 * ship's ring stands with the readings. No figure here: it belongs to the opened view.
 */
import VitalMark from '../parts/VitalMark.vue';
import { vitalList } from '../../../shared/telemetry/vitals';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import CamsBar from './CamsBar.vue';
import CamsPanel from './CamsPanel.vue';
import CamsPicture from './CamsPicture.vue';
import CamsTrace from './CamsTrace.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from './rules/cams';
import { useWallClock } from './rules/clock';
import { CALM } from './rules/doing';
import { HEART } from './rules/icons';

import { lastText, type Note } from './rules/note';
import { spoken, WORD } from './rules/room';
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
const tag = computed(() => WORD[person.value.state] || (low.value ? 'Health low' : problem.value?.title) || ship.value?.name || (row.value.status === 'Unknown' ? '' : row.value.status));
const tone = computed(() => (lost.value ? 'neutral' : person.value.state === 'down' || person.value.state === 'dead' || problem.value?.level === 'bad' ? 'bad' : low.value || problem.value || person.value.state === 'hurt' ? 'warn' : 'acc'));
const vitals = computed(() => {
  if (lost.value) return [];
  const r = row.value;
  return vitalList(r).filter((v) => v.pct !== null);
});
const icon = ref<SVGElement | null>(null);
/** Ages in the line: once every few seconds is enough. */
const now = ref(Date.now());
const clock = useWallClock();
let leave: (() => void) | undefined;
onMounted(() => (leave = clock.look((t) => t - now.value > 4900 && (now.value = t))));
onBeforeUnmount(() => leave?.());
const env = (label: string) => (lost.value ? '' : (row.value.env.find((e) => e.label === label)?.value ?? ''));
const speed = computed(() => {
  const r = ship.value?.readouts.find((x) => x.label === 'Speed');
  // In a jump the game reports no speed: unknown, not standing still.
  return r && (props.trip && !Number(r.value) ? '—' : `${r.value} ${r.unit}`);
});
const line = computed(() => {
  const n = props.note;
  const last = n?.events?.[0] ? [['Last', lastText(n.events[0], now.value)]] : [];
  if (props.trip && !lost.value) return [['Jumping to', props.trip.to], ...(props.trip.eta !== null ? [['Arriving in', etaText(props.trip.eta)]] : []), ...(speed.value ? [['Speed', speed.value]] : []), ...last];
  const at = n?.place ? [['Place', n.place]] : [];
  if (ship.value) return [...at, ...(speed.value && !lost.value ? [['Speed', speed.value]] : []), ...last];
  return [...at, ...[['Outside', env('Outside')], ['Air', env('Atmosphere')]].filter((c) => c[1]), ...last];
});
</script>

<template>
  <div class="ctile">
    <CamsPanel :title="row.name" :tag="tag" :tone="tone" flush>
      <div class="box">
        <div class="t" :class="{ vessel: ship }">
          <div class="pic">
            <CamsPicture :id="row.id" :key="row.id" :cams="cams" :state="person.state" :effect="effect" />
            <span v-if="ship" class="corner"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></span>
          </div>
          <div class="ln"><span v-for="[k, v] in line" :key="k" :class="{ last: k === 'Last', air: k === 'Outside' || k === 'Air' }"><small>{{ k }}</small><b>{{ v }}</b></span></div>
          <div class="rd">
            <div class="in">
              <div v-if="ship" class="scope-box"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></div>
              <div v-if="ship && !lost" class="two">
                <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
                <CamsBar v-if="ship.shields !== null" label="Shields" :level="!ship.shields && state.shields === 'down' ? 'bad' : ''" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : ''" />
              </div>
              <div v-if="person.bpm && !lost" class="heart" :class="person.heart">
                <small>Heart rate</small>
                <p><svg ref="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ person.bpm }}<u>bpm</u></p>
                <div v-if="!ship" class="trace"><CamsTrace :bpm="person.bpm" :icon="icon" large /></div>
              </div>
              <div v-if="vitals.length" class="vitals">
                <h4 v-if="!ship">Vitals</h4>
                <VitalMark v-for="v in vitals" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" />
              </div>
              <div v-if="note?.events?.length" class="events">
                <h4>Last events</h4>
                <p v-for="e in note.events" :key="e.key" :class="e.severity"><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="spoken(person)" @click="emit('pick', row.id)" />
  </div>
</template>

<style scoped>
.vitals { --vm-size: 13px; --vm-font: 12.5px; }
.ctile { position: relative; display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.ctile > :first-child { min-height: 0; } .ctile :deep(.void-panel-in), .ctile :deep(.void-panel-b) { min-height: 0; }
.hit { position: absolute; inset: 0; z-index: 3; border: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
.box { flex: 1; min-width: 0; min-height: 0; container: tile / size; }
/* The camera is as wide as its height allows at 16:9, and never so wide that the readings lose their column. */
.t { height: 100%; display: grid; grid-template: 'pic rd' auto 'ln rd' minmax(0, 1fr) / min(calc((100cqh - 46px) * 16 / 9), calc(100cqw - clamp(190px, 24cqw, 250px))) minmax(0, 1fr); }
.pic { grid-area: pic; position: relative; display: grid; aspect-ratio: 16 / 9; width: 100%; min-height: 0; }
.corner { display: none; position: absolute; z-index: 2; right: 4px; bottom: 4px; width: clamp(56px, 22cqw, 92px); padding: 2px; background: rgba(11, 11, 14, 0.82); border: 1px solid var(--tl-line); }
/* One line; what doesn't fit whole goes to the next one, and only shows if there is room for it. */
.ln { grid-area: ln; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 20px 22px; min-width: 0; min-height: 0; max-height: 31px; margin: 7px 14px; overflow: hidden; }
.ln span { flex: none; display: flex; flex-direction: column; height: 31px; } .ln .last { margin-left: auto; text-align: right; } .ln b { font-size: 12.5px; line-height: 1.35; color: #fff; white-space: nowrap; }
small, h4 { font-size: 10px; line-height: 1.3; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.rd { grid-area: rd; min-width: 0; min-height: 0; container: rd / size; border-left: 1px solid var(--tl-line-soft); }
.in { height: 100%; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; overflow: hidden; }
.scope-box { flex: 1 1 0; min-height: 56px; container: ring / size; display: grid; place-items: center; } .scope-box > * { width: min(100cqw, 100cqh); }
.scope-box :deep(*), .corner :deep(*) { transition: none !important; }
/* too small to read them */
@container ring (max-height: 89px) or (max-width: 89px) { .scope-box :deep(.arm), .scope-box :deep(.labels), .scope-box :deep(.hdg) { display: none; } }
.corner :deep(.arm), .corner :deep(.labels) { display: none; }
.two { flex: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 6px 12px; }
.heart { flex: none; --hc: var(--tl-acc); } .heart p { margin: 2px 0 0; display: flex; align-items: center; gap: 8px; font-size: 32px; font-weight: 700; line-height: 1.1; color: #fff; } .heart svg { flex: none; width: 20px; fill: var(--hc); } .heart u { align-self: flex-end; margin: 0 0 5px -3px; text-decoration: none; font-size: 13px; font-weight: 600; color: var(--tl-dim); }
.heart.warn { --hc: var(--tl-warn); } .heart.bad { --hc: var(--tl-bad); } .trace { position: relative; height: 40px; color: var(--hc); contain: strict; --trace-bg: var(--tl-panel); }
.vessel .heart { display: flex; justify-content: space-between; align-items: center; } .vessel .heart p { margin: 0; font-size: 15px; } .vessel .heart svg { width: 13px; } .vessel .heart u { margin-bottom: 1px; font-size: 11px; }
/* four in a column or two by two, never three and one */
.vitals { flex: 0 1 auto; display: flex; flex-direction: column; gap: clamp(6px, 3cqh, 24px); min-height: 0; }
.vessel .vitals { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 12px; }
h4 { display: flex; align-items: center; gap: 10px; margin: 0; font-weight: 800; letter-spacing: 0.18em; color: var(--tl-acc-hi); } h4::after { content: ''; flex: 1; height: 1px; background: var(--tl-line); }
/* whole lines only: the ones that don't fit wrap out of sight */
.events { display: none; flex: 1 1 0; min-height: 0; overflow: hidden; flex-flow: column wrap; align-content: flex-start; column-gap: 40px; } .events > * { flex: none; width: 100%; }
.events p { margin: 0; display: flex; justify-content: space-between; gap: 10px; height: 29px; align-items: center; border-bottom: 1px solid var(--tl-line-soft); font-size: 12.5px; } .events p span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .events p.warn span { color: var(--tl-warn); } .events p.alert span { color: var(--tl-bad); } .events time { color: var(--tl-faint); }
/* what the readings leave free, from 120 on, says what happened */
@container rd (min-height: 520px) { .events { display: flex; } }
@container rd (min-height: 520px) and (max-height: 619px) { .vessel .events { display: none; } }
/* little height: the trace and the heading go first, then the bars stand two by two */
@container rd (max-height: 289px) { .trace, h4 { display: none; } .in { padding: 8px 10px; gap: 6px; } .heart p { font-size: 22px; } }
@container rd (max-height: 209px) { .vitals { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 10px; } }
/* no room for the ring beside: it stands in the picture's corner */
@container tile (max-height: 249px) { .scope-box { display: none; } .corner { display: block; }
  /* the ring has the lower corner: the live word goes to the top */
  .vessel :deep(.stamp) { top: 8px; bottom: auto; } .vessel :deep(.name) { max-width: calc(100% - 80px); }
}
@container tile (max-width: 520px) { .ln .air { display: none; } .ln { gap: 20px 14px; margin-inline: 10px; } }

/* A tall tile: the camera over the full width, the readings under it. */
@container tile (max-aspect-ratio: 29 / 20) {
  .t { grid-template: 'pic' auto 'ln' 46px 'rd' minmax(0, 1fr) / minmax(0, 1fr); }
  .pic { width: min(100cqw, calc((100cqh - 196px) * 16 / 9)); justify-self: center; }
  .rd { border-left: 0; border-top: 1px solid var(--tl-line-soft); }
  .in { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); grid-template-rows: auto minmax(0, 1fr); align-content: start; gap: 8px 16px; }
  .heart { grid-column: 1; grid-row: 1 / -1; } .vitals { grid-column: 2; grid-row: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 8px 12px; } h4 { display: none; }
  .vessel .in { grid-template-rows: auto auto minmax(0, 1fr); }
  .vessel .scope-box { grid-column: 1; grid-row: 1 / -1; min-height: 0; } .vessel .two { grid-column: 2; grid-row: 1; } .vessel .heart { grid-column: 2; grid-row: 2; } .vessel .vitals { grid-column: 2; grid-row: 3; }
}
/* room for more: the four in a column with the heart over them, and what happened beside */
@container tile (max-aspect-ratio: 29 / 20) {
  @container rd (min-height: 300px) {
    .in { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto minmax(0, 1fr); gap: 10px 24px; }
    .heart { grid-column: 1; grid-row: 1; } .vitals { grid-column: 1; grid-row: 2; display: flex; flex-direction: column; justify-content: flex-start; gap: 24px; } h4 { display: flex; }
    .events { display: flex; grid-column: 2; grid-row: 1 / -1; }
    .vessel .scope-box { grid-column: 1; grid-row: 1 / -1; } .vessel .two { grid-column: 2; grid-row: 1; } .vessel .heart { grid-column: 2; grid-row: 2; align-self: start; } .vessel .vitals { grid-column: 2; grid-row: 3; display: grid; } .vessel .events { display: none; }
    .vessel .in { grid-template-rows: auto auto minmax(0, 1fr); }
  }
}
/* a column as wide as a panel of its own: the ring takes its width, the rest is spread below */
@container rd (min-height: 480px) and (max-width: 420px) { .vessel .scope-box { flex: 0 1 100cqw; } }
/* a tall tile with a little height to spare: the trace under the number, the bars over all of it */
@container tile (max-aspect-ratio: 29 / 20) {
  @container rd (min-height: 120px) and (max-height: 299px) {
    .in { align-content: stretch; grid-template-rows: minmax(0, 1fr); }
    .trace { display: block; } .vitals { align-content: space-evenly; }
    .vessel .in { grid-template-rows: auto auto minmax(0, 1fr); } .vessel .trace { display: none; } .vessel .vitals { align-content: space-evenly; }
  }
}
/* Small and narrow: the picture over the full width, the readings in two short rows; the rest is in the opened view. */
@container tile (max-aspect-ratio: 29 / 20) and (max-height: 359px) {
  .t { grid-template: 'pic' auto 'rd' minmax(0, 1fr) / minmax(0, 1fr); }
  .ln { display: none; } .pic { width: min(100cqw, calc((100cqh - 84px) * 16 / 9)); }
  .vessel .pic { width: min(100cqw, calc((100cqh - 108px) * 16 / 9)); }
  .corner { display: block; }
  .in, .vessel .in { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto auto; align-content: center; gap: 5px 10px; padding: 4px 8px; }
  .scope-box, .vessel .scope-box { display: none; } .heart small { display: none; } .heart p { font-size: 18px; margin: 0; gap: 4px; } .heart svg { width: 13px; } .heart u { display: none; }
  .vessel .two { grid-column: 1 / -1; grid-row: auto; }
  .heart, .vessel .heart { grid-column: 1; grid-row: auto; display: block; align-self: center; }
  .vitals, .vessel .vitals { grid-column: 2; grid-row: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 8px; }
}
</style>
