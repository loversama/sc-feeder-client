<script setup lang="ts">
/**
 * One person on the wall: their camera whole at 16:9, their readings beside it, a line under it. Alone in a ship the
 * ship's ring stands with the readings. No figure here: it belongs to the opened view.
 */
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
import { lvlHull, lvlNeed, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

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
  return ([['Health', r.health, lvlVital], ['Oxygen', r.oxygen, lvlVital], ['Water', r.thirst, lvlNeed], ['Food', r.hunger, lvlNeed]] as const).filter((v) => v[1] !== null).map(([label, pct, level]) => ({ label, pct: pct as number, level: level(pct as number) }));
});
const icon = ref<SVGElement | null>(null);
/** Ages in the line: once every few seconds is enough. */
const now = ref(Date.now());
const clock = useWallClock();
let leave: (() => void) | undefined;
onMounted(() => (leave = clock.look((t) => t - now.value > 4900 && (now.value = t))));
onBeforeUnmount(() => leave?.());
const env = (label: string) => (lost.value ? '' : (row.value.env.find((e) => e.label === label)?.value ?? ''));
const speed = computed(() => ship.value?.readouts.find((r) => r.label === 'Speed'));
const line = computed(() => {
  const n = props.note;
  const last = n?.last ? [['Last', lastText(n.last, now.value)]] : [];
  if (props.trip && !lost.value) return [['Jumping to', props.trip.to], ...(props.trip.eta !== null ? [['Arriving in', etaText(props.trip.eta)]] : []), ...(speed.value ? [['Speed', `${speed.value.value} ${speed.value.unit}`]] : []), ...last];
  const at = n?.place ? [['Place', n.place]] : [];
  if (ship.value) return [...at, ...(speed.value && !lost.value ? [['Speed', `${speed.value.value} ${speed.value.unit}`]] : []), ...last];
  return [...at, ...[['Outside', env('Outside')], ['Air', env('Atmosphere')]].filter((c) => c[1]), ...last];
});
</script>

<template>
  <div class="ctile">
    <CamsPanel :title="row.name" :tag="tag" :tone="tone" flush>
      <div class="box">
        <div class="t" :class="{ vessel: ship }">
          <div class="pic"><CamsPicture :id="row.id" :key="row.id" :cams="cams" :state="person.state" :effect="effect" /></div>
          <div class="ln"><span v-for="[k, v] in line" :key="k" :class="{ last: k === 'Last', air: k === 'Outside' || k === 'Air' }"><small>{{ k }}</small><b>{{ v }}</b></span></div>
          <div class="rd">
            <div v-if="ship" class="ring"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></div>
            <div v-if="ship && !lost" class="two">
              <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
              <CamsBar v-if="ship.shields !== null" label="Shields" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : ''" />
            </div>
            <div v-if="person.bpm && !lost" class="heart" :class="person.heart">
              <small>Heart rate</small>
              <p><svg ref="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ person.bpm }}<u>bpm</u></p>
              <div v-if="!ship" class="trace"><CamsTrace :bpm="person.bpm" :icon="icon" large /></div>
            </div>
            <div v-if="vitals.length" class="vitals">
              <h4 v-if="!ship">Vitals</h4>
              <CamsBar v-for="v in vitals" :key="v.label" :label="v.label" :pct="v.pct" :level="v.level" />
            </div>
          </div>
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="spoken(person)" @click="emit('pick', row.id)" />
  </div>
</template>

<style scoped>
.ctile { position: relative; display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.ctile > :first-child { min-height: 0; } .ctile :deep(.void-panel-in), .ctile :deep(.void-panel-b) { min-height: 0; }
.hit { position: absolute; inset: 0; z-index: 2; border: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
.box { flex: 1; min-width: 0; min-height: 0; container: tile / size; }
/* The camera is as wide as its height allows at 16:9, and never so wide that the readings lose their column. */
.t { height: 100%; display: grid; grid-template: 'pic rd' auto 'ln rd' minmax(0, 1fr) / min(calc((100cqh - 56px) * 16 / 9), calc(100cqw - 190px)) minmax(0, 1fr); }
.pic { grid-area: pic; display: grid; aspect-ratio: 16 / 9; width: 100%; min-height: 0; }
.ln { grid-area: ln; display: flex; align-items: center; gap: 4px 24px; min-width: 0; min-height: 0; padding: 0 14px; overflow: hidden; border-top: 1px solid var(--tl-line-soft); }
.ln span { flex: none; display: flex; flex-direction: column; min-width: 0; max-width: 100%; } .ln .last { flex: 0 1 auto; margin-left: auto; text-align: right; } .ln b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
small, h4 { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.rd { grid-area: rd; display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; padding: 12px 14px; overflow: hidden; border-left: 1px solid var(--tl-line-soft); }
.ring { flex: 1; min-height: 40px; container-type: size; display: grid; place-items: center; } .ring > * { width: min(100cqw, 100cqh); } .ring :deep(*) { transition: none !important; }
.two { flex: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px 14px; }
.heart { flex: none; color: var(--tl-acc); } .heart p { margin: 2px 0 0; display: flex; align-items: center; gap: 8px; font-size: 32px; font-weight: 700; line-height: 1.1; color: #fff; } .heart svg { width: 20px; fill: currentColor; } .heart u { align-self: flex-end; margin: 0 0 5px -3px; text-decoration: none; font-size: 13px; font-weight: 600; color: var(--tl-dim); }
.heart.warn { color: var(--tl-warn); } .heart.bad { color: var(--tl-bad); } .trace { position: relative; height: 40px; contain: strict; --trace-bg: var(--tl-panel); }
.vessel .heart { display: flex; justify-content: space-between; align-items: center; } .vessel .heart p { margin: 0; font-size: 15px; } .vessel .heart svg { width: 13px; } .vessel .heart u { margin-bottom: 1px; font-size: 11px; }
.vitals { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; }
h4 { display: flex; align-items: center; gap: 10px; margin: 0; font-weight: 800; letter-spacing: 0.18em; color: var(--tl-acc-hi); } h4::after { content: ''; flex: 1; height: 1px; background: var(--tl-line); }
.vessel .vitals { flex: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(76px, 1fr)); gap: 8px 14px; }
/* Little height: the trace and the heading go first. */
@container tile (max-height: 290px) { .trace, h4 { display: none; } .rd { padding: 8px 10px; gap: 6px; } .heart p { font-size: 22px; } }
@container tile (max-height: 200px) { .vitals { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; align-content: start; } .two { display: none; } }
/* A tall tile: the camera over the full width, the readings under it. */
@container tile (max-width: 520px) { .ln .air { display: none; } .ln { gap: 14px; padding: 0 10px; } }
@container tile (max-aspect-ratio: 29 / 20) {
  .t { grid-template: 'pic' auto 'ln' 48px 'rd' minmax(0, 1fr) / minmax(0, 1fr); }
  .pic { width: min(100cqw, calc((100cqh - 48px - 150px) * 16 / 9)); justify-self: center; }
  .rd { border-left: 0; border-top: 1px solid var(--tl-line-soft); display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); grid-template-rows: auto auto minmax(0, 1fr); gap: 8px 18px; }
  .vitals { grid-column: 2; grid-row: 1 / -1; }
  .ring { grid-column: 1; grid-row: 1 / -1; min-height: 0; } .vessel .two, .vessel .heart, .vessel .vitals { grid-column: 2; grid-row: auto; }
  .heart { grid-column: 1; } .vessel .heart { grid-column: 2; }
  .vessel .vitals { align-content: start; }
}
.vessel :deep(.bar small) { letter-spacing: 0.06em; }
/* Small and narrow: the picture over the full width, the readings in two short rows; the rest is in the opened view. */
@container tile (max-aspect-ratio: 29 / 20) and (max-height: 359px) {
  .t { grid-template: 'pic' auto 'rd' minmax(0, 1fr) / minmax(0, 1fr); }
  .ln, .ring, .two { display: none; } .pic { width: min(100cqw, calc((100cqh - 72px) * 16 / 9)); }
  .rd { grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 0 12px; padding: 6px 10px; }
  .heart, .vessel .heart { grid-column: 1; grid-row: 1; display: block; } .heart small { display: none; }
  .vitals, .vessel .vitals { grid-column: 2; grid-row: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; align-content: center; }
  .vitals :deep(small) { letter-spacing: 0.06em; }
}
/* Too narrow for two columns: health and oxygen, and water or food only when low. */
@container tile (max-width: 280px) and (max-height: 359px) {
  .vitals, .vessel .vitals { grid-template-columns: 1fr; } .vitals > :nth-child(n + 3):not(.warn):not(.bad) { display: none; }
}
</style>
