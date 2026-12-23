<script setup lang="ts">
/** One ship with its crew, over the full width: their cameras side by side, the ship's cells under them, its ring at the side. */
import { jumpSpeed } from './rules/ship-trip';
import { useFilmed } from './place';
import VitalMark from '../parts/VitalMark.vue';
import { computed } from 'vue';
import CamsBar from './CamsBar.vue';
import CamsPanel from './CamsPanel.vue';
import CamsPicture from './CamsPicture.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from './rules/cams';
import { CALM } from './rules/doing';
import { HEART } from './rules/icons';
import type { Note } from './rules/note';
import { WORD } from './rules/room';
import { etaText, type Doing, type Trip } from './rules/ship-trip';
import type { Tile } from './rules/tiles';
import { lvlHull, lvlTank, lvlVital, shieldFaceColor, type Ship } from '../../../shared/telemetry/live-model';

const props = withDefaults(defineProps<{ tile: Tile; cams: Map<string, Cam>; note?: Note | null; state?: Doing; trip?: Trip | null; effect?: boolean }>(), { note: null, state: () => CALM, trip: null, effect: false });
const emit = defineEmits<{ pick: [id: string] }>();
const ship = computed(() => props.tile.ship as Ship);
const lost = computed(() => props.tile.state === 'lost');
/** Room for four pictures: those who have one come first. */
const filmedNow = useFilmed(() => props.cams);
const crew = computed(() => {
  const all = props.tile.mates;
  if (all.length <= 4) return all.map((m) => ({ m, film: true }));
  const has = (id: string) => Number(props.cams.has(id)) * 2 + Number(filmedNow(id));
  const filmed = new Set([...all].sort((a, b) => has(b.row.id) - has(a.row.id)).slice(0, 4).map((m) => m.row.id));
  return all.map((m) => ({ m, film: filmed.has(m.row.id) }));
});
const problem = computed(() => (lost.value ? undefined : props.state.problems[0]));
const tag = computed(() => (lost.value ? 'No signal' : (problem.value?.title ?? `${props.tile.mates.length} aboard`)));
const tone = computed(() => (lost.value ? 'neutral' : problem.value?.level === 'bad' || props.tile.state === 'down' || props.tile.state === 'dead' ? 'bad' : problem.value || props.tile.state === 'hurt' ? 'warn' : 'acc'));
const cells = computed(() => {
  const s = ship.value;
  if (lost.value) return [];
  const speed = s.readouts.find((r) => r.label === 'Speed');
  // In a jump the game reports no speed: unknown, not standing still.
  const going = props.trip && !Number(speed?.value) ? jumpSpeed(props.trip) : '';
  const moving = speed && !(props.trip && !Number(speed.value));
  const guns = s.weapons.reduce((n, w) => n + w.count, 0);
  const ready = s.weapons.reduce((n, w) => n + (w.state === 'ready' ? w.count : 0), 0);
  const jump = props.trip ? [['Jumping to', props.trip.to, ''], ...(props.trip.eta !== null ? [['Arriving in', etaText(props.trip.eta), '']] : [])] : [];
  return [
    ...jump,
    ...(speed && (moving || going) ? [['Speed', moving ? speed.value : going, moving ? (speed.unit ?? '') : 'c']] : []),
    ...(props.note?.place && !props.trip ? [['Place', props.note.place, '']] : []),
    ...(guns ? [['Guns ready', String(ready), `/ ${guns}`]] : []),
    ...s.cms.map((c) => [c.label, String(c.amount), '']),
    ...(s.h2 !== null ? [['Hydrogen', String(s.h2), '%']] : []),
  ] as string[][];
});
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (lost.value ? [] : (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value.faces[i], why: props.state.faces[i] }))));
</script>

<template>
  <div class="crewtile">
    <CamsPanel :title="ship.name" :tag="tag" :tone="tone" flush>
      <div class="box">
        <div class="t">
          <div class="left">
            <div class="ppl" :style="{ '--n': Math.min(4, crew.length) }">
              <button v-for="{ m, film } in crew" :key="m.row.id" type="button" class="pp" :aria-label="[m.row.name, WORD[m.person.state]].filter(Boolean).join(', ')" @click="emit('pick', m.row.id)">
                <span v-if="film" class="pic"><CamsPicture :id="m.row.id" :cams="cams" :name="m.row.name" :state="m.person.state" :effect="effect" /></span>
                <span class="pr">
                  <span class="hr" :class="m.person.heart"><small>{{ (film ? '' : `${m.row.name} · `) + (m.row.role || m.row.seat || 'Crew') }}</small><b v-if="m.person.bpm && m.person.state !== 'lost'"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ m.person.bpm }}</b></span>
                  <VitalMark v-if="m.row.health !== null && m.person.state !== 'lost'" kind="health" shape="row" :value="m.row.health" :level="lvlVital(m.row.health)" />
                  <VitalMark v-if="m.row.oxygen !== null && m.person.state !== 'lost'" kind="oxygen" shape="row" :value="m.row.oxygen" :level="lvlVital(m.row.oxygen)" />
                </span>
              </button>
            </div>
            <div v-if="cells.length" class="cells"><span v-for="[k, v, u] in cells" :key="k"><small>{{ k }}</small><b :class="k === 'Hydrogen' ? lvlTank(+v) : ''">{{ v }}<u v-if="u">{{ u }}</u></b></span></div>
          </div>
          <button type="button" class="side" :aria-label="`Open ${ship.name}`" @click="emit('pick', tile.mates[0].row.id)">
            <span class="scope-box"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></span>
            <span v-if="!lost" class="hs">
              <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
              <CamsBar v-if="ship.shields !== null" label="Shields" :level="!ship.shields && state.shields === 'down' ? 'bad' : ''" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : ''" />
            </span>
            <span v-if="faces.length" class="faces"><CamsBar v-for="f in faces" :key="f.label" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'off' ? 'Off' : 'Down'" :level="f.pct || f.why === 'off' ? '' : 'bad'" /></span>
          </button>
        </div>
      </div>
    </CamsPanel>
  </div>
</template>

<style scoped>
.pr { --vm-size: 13px; --vm-font: 12.5px; }
.crewtile { display: grid; min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.crewtile > :first-child { min-height: 0; } .crewtile :deep(.void-panel-in), .crewtile :deep(.void-panel-b) { min-height: 0; }
.box { flex: 1; min-width: 0; min-height: 0; container: crew / size; }
.t { height: 100%; display: grid; grid-template-columns: minmax(0, 3.1fr) minmax(0, 1fr); }
button { padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; } button:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.left { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 10px; }
.ppl { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 10px; }
.pp { min-width: 0; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--tl-line-soft); }
/* 16:9 and whole: the box takes what is left and the picture sits in the middle of it. */
.pic { flex: 0 1 auto; width: 100%; aspect-ratio: 16 / 9; min-height: 0; container-type: size; display: grid; place-items: center; } .pic > * { width: min(100cqw, 100cqh * 16 / 9); aspect-ratio: 16 / 9; }
.pr { flex: 1 0 auto; align-content: space-evenly; display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: center; padding: 6px 10px; }
.hr { display: flex; flex-direction: column; min-width: 56px; color: var(--tl-acc); } .hr.warn { color: var(--tl-warn); } .hr.bad { color: var(--tl-bad); } .hr.warn svg { color: var(--tl-warn); } .hr.bad svg { color: var(--tl-bad); } .hr svg { color: var(--tl-acc); }
.hr b { display: flex; align-items: center; gap: 6px; font-size: 19px; color: #fff; line-height: 1.15; } .hr svg { width: 14px; fill: currentColor; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.cells { flex: none; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.cells span { min-width: 0; overflow: hidden; display: flex; flex-direction: column; padding: 6px 10px; background: var(--tl-panel); } .cells b { font-size: 15px; color: #fff; white-space: nowrap; } .cells b.warn { color: var(--tl-warn); } .cells b.bad { color: var(--tl-bad); } u { text-decoration: none; margin-left: 3px; font-size: 11px; font-weight: 600; color: var(--tl-dim); }
.side { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 10px 12px; overflow: hidden; border-left: 1px solid var(--tl-line-soft); }
.scope-box { flex: 1; min-height: 60px; container-type: size; display: grid; place-items: center; } .scope-box > * { width: min(100cqw, 100cqh); } .scope-box :deep(*) { transition: none !important; }
.hs { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .faces { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; }
@container crew (max-height: 330px) { .faces { display: none; } .pr { padding: 4px 8px; } .cells span { padding: 3px 8px; } .left { gap: 6px; padding: 6px; } }
@container crew (max-height: 260px) { .cells { display: none; } }
@container crew (max-width: 1000px) { .pr { grid-template-columns: 1fr; gap: 3px; } .t { grid-template-columns: minmax(0, 2.4fr) minmax(0, 1fr); } .faces { display: none; } }
@container crew (max-width: 700px) {
  .t { grid-template: auto minmax(150px, 1fr) / minmax(0, 1fr); }
  .ppl { flex: none; grid-auto-rows: auto; }
  .pic { flex: none; } .pr { flex: none; }
  .pp:last-child:nth-child(odd) { grid-column: 1 / -1; flex-direction: row; align-items: center; } .pp:last-child:nth-child(odd) .pic { width: 50%; } .pp:last-child:nth-child(odd) .pr { flex: 1; min-width: 0; }
  .cells span:last-child:nth-child(3n + 1) { grid-column: 1 / -1; } .cells span:last-child:nth-child(3n + 2) { grid-column: span 2; }
  .ppl { grid-template-columns: repeat(min(var(--n), 2), minmax(0, 1fr)); }
  .side { flex-direction: row; align-items: center; border-left: 0; border-top: 1px solid var(--tl-line-soft); } .scope-box { align-self: stretch; } .hs { flex: 1; grid-template-columns: 1fr; }
  .cells { grid-auto-flow: row; grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
