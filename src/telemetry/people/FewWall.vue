<script setup lang="ts">
/**
 * Org and Party with one to three people: the Pilot and On foot pages' own panels for each, in rows that line up.
 * Only what a person shares has a panel. Where each stands is decided in ./few.ts.
 */
import { computed, reactive, watch } from 'vue';
import CamsBody from '../cams/CamsBody.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import CardFoot from '../parts/CardFoot.vue';
import TlPanel from '../parts/TlPanel.vue';
import FlightWidget from '../widgets/FlightWidget.vue';
import FuelWidget from '../widgets/FuelWidget.vue';
import ShipWidget from '../widgets/ShipWidget.vue';
import SystemsWidget from '../widgets/SystemsWidget.vue';
import TimelineWidget from '../widgets/TimelineWidget.vue';
import VitalsWidget from '../widgets/VitalsWidget.vue';
import WeaponsWidget from '../widgets/WeaponsWidget.vue';
import FewBrief from './FewBrief.vue';
import FewCtx from './FewCtx.vue';
import { FEW, fewPage, type Kind, type Unit } from './few';
import { flightSource, type Speeds } from './flight-of';
import { useFilmed } from '../cams/place';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import { newestText, type Note } from '../cams/rules/note';
import { lastSeen, WORD } from '../cams/rules/room';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Spot } from '../cams/rules/places';
import type { Mate, Tile } from '../cams/rules/tiles';
import { agoText, lvlVital } from '../../../shared/telemetry/live-model';
import { vitalList } from '../../../shared/telemetry/vitals';
import { gunRows } from '../../../shared/telemetry/systems';
import type { TrendSample } from '../../../shared/telemetry/page-types';

const props = defineProps<{ tiles: Tile[]; cams: Map<string, Cam>; notes: Map<string, Note>; doing: Map<string, Doing>; trips: Map<string, Trip>; speeds: Map<string, Speeds>; picture: 'auto' | 'camera' | 'ship'; now: number; width: number; height: number; /** of one person alone */ spot?: Spot | null }>();
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();

const filmed = useFilmed(() => props.cams);
const lost = (m: Mate) => m.person.state === 'lost';
const camera = computed(() => props.picture !== 'ship' && props.tiles.some((t) => t.mates.some((m) => filmed(m.row.id))));
const eventsOf = (t: Tile) => t.mates.flatMap((m) => props.notes.get(m.row.id)?.log ?? []).sort((a, b) => b.at.localeCompare(a.at));
const tripOf = (t: Tile) => (t.mates.every(lost) ? null : (props.trips.get(t.id) ?? null));
const placeOf = (t: Tile) => {
  const spot = props.tiles.length === 1 ? props.spot : null;
  if (spot) return [spot.here, spot.system].filter(Boolean).join(' · ');
  return props.notes.get(t.mates[0].row.id)?.place ?? '';
};
const air = (m: Mate) => (lost(m) ? '' : ['Outside', 'Atmosphere'].map((l) => m.row.env.find((e) => e.label === l)?.value).filter(Boolean).join(' · '));
const contractOf = (t: Tile) => t.mates.find((m) => m.extra?.contract)?.extra?.contract;
const hasVitals = (m: Mate) => !!m.person.bpm || vitalList(m.row).some((v) => v.pct !== null);

/** What each column has: nothing that isn't shared. */
const units = computed<Unit[]>(() =>
  props.tiles.map((t) => {
    const has = new Set<Kind>();
    const ship = t.ship;
    if (ship) {
      has.add('ship');
      if (!t.mates.every(lost)) {
        if (ship.flight || tripOf(t)) has.add('flight');
        if (ship.weapons.length || ship.cms.length) has.add('weapons');
        if (ship.h2 !== null || ship.qt !== null) has.add('fuel');
        if (ship.power.length || ship.lamps.some((l) => l.level !== 'unknown')) has.add('systems');
      }
    } else if (t.mates[0].extra?.gear || t.mates[0].extra?.lastShip) has.add('gear');
    if (eventsOf(t).length) has.add('log');
    if (placeOf(t) || contractOf(t) || (!ship && air(t.mates[0])) || tripOf(t) || newestText(t.mates.map((m) => m.row.id), props.notes, props.now)) has.add('foot');
    const dark = t.mates.flatMap((m, i) => (props.picture !== 'ship' && filmed(m.row.id) ? [] : [i]));
    return { dark, guns: ship ? gunRows(ship).length : 0, crew: t.mates.length, vitals: t.mates.flatMap((m, i) => (hasVitals(m) ? [i] : [])), has };
  }),
);
const page = computed(() => fewPage(units.value, props.width, props.height, camera.value));
const blocks = computed(() => page.value.blocks.map((b) => ({ ...b, tile: props.tiles[b.unit], mate: props.tiles[b.unit].mates[b.n] })));
/** The window is too low for their panels one under the other: one packed card each, so that nothing scrolls. Not in a window too narrow for them side by side. Four only come here for that. */
const brief = computed(() => props.tiles.reduce((n, t) => n + t.mates.length, 0) > FEW || (props.height >= 380 && page.value.height > props.height + 1 && props.width / props.tiles.length >= 300));
const style = (b: { x: number; y: number; w: number; h: number }) => ({ left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });

// the heart's history, for the line in Vitals
const hearts = reactive(new Map<string, TrendSample[]>());
watch(
  () => [props.now, props.tiles] as const,
  () => {
    const here = new Set<string>();
    for (const t of props.tiles) for (const m of t.mates) {
      here.add(m.row.id);
      const at = Math.round(Date.now() / 1000);
      const was = hearts.get(m.row.id) ?? [];
      const bpm = lost(m) ? null : (m.person.bpm ?? null);
      if (was[was.length - 1]?.[0] === at) continue;
      hearts.set(m.row.id, [...was.slice(-179), [at, null, null, null, null, bpm, null]]);
    }
    for (const id of hearts.keys()) if (!here.has(id)) hearts.delete(id);
  },
  { immediate: true },
);

const tag = (m: Mate, t: Tile) => {
  if (lost(m)) return lastSeen(agoText(props.now, m.row.live?.receivedAt ?? '').replace(/ ago$/, ''));
  const low = m.row.health !== null && lvlVital(m.row.health) !== 'ok';
  const problem = t.ship ? props.doing.get(t.id)?.problems[0] : undefined;
  return WORD[m.person.state] || (low ? 'Health low' : problem?.title) || (t.ship ? (tripOf(t) ? 'In quantum' : m.row.role || m.row.seat || 'In ship') : m.row.status === 'Unknown' ? '' : m.row.status);
};
const tone = (m: Mate, t: Tile) => {
  const problem = t.ship ? props.doing.get(t.id)?.problems[0] : undefined;
  if (m.person.state === 'down' || m.person.state === 'dead' || problem?.level === 'bad') return 'bad';
  return m.person.state === 'hurt' || problem || (m.row.health !== null && lvlVital(m.row.health) !== 'ok') ? 'warn' : 'acc';
};
const sourceOf = (t: Tile) => flightSource(t.ship!, tripOf(t), props.speeds.get(t.id));
</script>

<template>
  <div v-if="brief" class="few cards" data-test="wall-few" :style="{ height: `${height}px` }">
    <div v-for="(t, unit) in tiles" :key="t.id" class="card" :data-unit="unit">
      <FewBrief :tile="t" :cams="cams" :camera="camera" :filmed="camera && t.mates.some((m) => filmed(m.row.id))" :doing="doing.get(t.id)" :trip="tripOf(t)" :events="eventsOf(t)" :now="now"
        :place="placeOf(t)" :last="newestText(t.mates.map((m) => m.row.id), notes, now)" :contract="contractOf(t)?.name ?? ''" :air="air(t.mates[0])"
        :tags="t.mates.map((m) => tag(m, t))" :tones="t.mates.map((m) => tone(m, t))" @open="emit('open', $event)" @point="emit('point', $event)" />
    </div>
  </div>
  <div v-else class="few" data-test="wall-few" :style="{ height: `${page.height}px` }">
    <div v-for="b in blocks" :key="`${b.tile.id}:${b.kind}:${b.kind === 'cam' || b.kind === 'vitals' ? b.mate.row.id : ''}`" class="blk" :class="b.kind" :data-kind="b.kind" :data-unit="b.unit" :style="style(b)">
      <div v-if="b.kind === 'cam'" class="who" @click="emit('open', b.mate.row.id)" @pointerenter="emit('point', b.mate.row.id)" @pointerleave="emit('point', null)">
        <TlPanel :title="b.mate.row.name" :tag="tag(b.mate, b.tile)" :tone="tone(b.mate, b.tile)" flush>
          <div class="pic">
            <CamsPicture :id="b.mate.row.id" :cams="cams" :state="b.mate.person.state" :strip="!camera" quiet />
          </div>
        </TlPanel>
        <button type="button" class="hit" :aria-label="`Open ${b.mate.row.name}`" />
      </div>
      <FewCtx v-else-if="b.kind === 'vitals'" :mate="b.mate" :tile="b.tile" :doing="doing.get(b.tile.id) ?? CALM" :trend="hearts.get(b.mate.row.id)" :now="now"><VitalsWidget /></FewCtx>
      <TlPanel v-else-if="b.kind === 'gear'" title="Gear">
        <div class="body" :class="b.mate.person.state"><CamsBody :key="b.mate.row.id" :who="b.mate.person.id" :gear="b.mate.extra?.gear" :left="b.mate.extra?.lastShip" :live="b.mate.extra?.live" :now="now" /></div>
      </TlPanel>
      <div v-else-if="b.kind === 'foot'" class="end">
        <p v-if="contractOf(b.tile)" class="job"><small>Contract</small><b :title="contractOf(b.tile)!.name">{{ contractOf(b.tile)!.name }}</b></p>
        <CardFoot :flight="b.tile.ship ? null : air(b.mate) || null" flight-label="Outside" :place="tripOf(b.tile) ? `To ${tripOf(b.tile)!.to}` : placeOf(b.tile)" :last="newestText(b.tile.mates.map((m) => m.row.id), notes, now)" />
      </div>
      <FewCtx v-else :mate="b.mate" :tile="b.tile" :doing="doing.get(b.tile.id) ?? CALM" :trip="tripOf(b.tile)" :trend="b.kind === 'flight' ? sourceOf(b.tile).trend : []" :events="b.kind === 'log' ? eventsOf(b.tile) : []" :now="now">
        <ShipWidget v-if="b.kind === 'ship'" />
        <FlightWidget v-else-if="b.kind === 'flight'" />
        <WeaponsWidget v-else-if="b.kind === 'weapons'" />
        <FuelWidget v-else-if="b.kind === 'fuel'" />
        <SystemsWidget v-else-if="b.kind === 'systems'" />
        <TimelineWidget v-else />
      </FewCtx>
    </div>
  </div>
</template>

<style scoped>
.few { position: relative; width: 100%; font-variant-numeric: tabular-nums; }
.cards { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.card { min-width: 0; min-height: 0; contain: layout paint style; }
.blk { position: absolute; min-width: 0; min-height: 0; contain: layout paint style; }
.blk > * { height: 100%; min-width: 0; min-height: 0; }
.who { position: relative; cursor: pointer; }
.hit { position: absolute; inset: 0; border: 0; padding: 0; background: none; pointer-events: none; }
/* a narrow Warning lights keeps its title; "All clear" gives way */
@container p (max-width: 299px) { .blk :deep(.said header h3) { display: block; } .blk :deep(.said header .tag) { display: none; } }
/* a tall Gear panel: the figure and the names stand at its top, not far down in the middle */
.body :deep(.in) { flex: 0 1 440px; }
/* a low one: the names stand beside the figure, so that neither is cut; with no room beside it, the names go first */
@container cb (max-height: 399px) and (min-width: 260px) { .body :deep(.in) { flex-direction: row; } .body :deep(.side) { flex: 0 1 62%; max-height: none; justify-content: safe center; } .body :deep(ul) { grid-template-columns: minmax(0, 1fr); font-size: 12px; gap: 1px; } }
@container cb (max-height: 399px) and (max-width: 259px) { .body :deep(ul) { display: none; } }
/* low but wide: the figure needs little, the names stand two to a line */
@container cb (max-height: 399px) and (min-width: 400px) { .body :deep(.fig) { flex: 0 0 64px; } .body :deep(.side) { flex: 1 1 0; } .body :deep(ul:not(.hurts)) { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 10px; } }
.body :deep(.inj) { font-size: 12px; }
/* somebody hurt: the guns take what the injuries and names leave, in whole rows */
.body :deep(.side:has(.hurts) .guns) { flex: 1 1 0; min-height: 0 !important; }
/* vitals in a high panel stand at its top, never adrift in the middle of it */
.blk.vitals :deep(.vw) { max-height: 220px; }
/* a low one: less air around the three lines, so that none lies on the next */
.blk.vitals { container: vb / size; }
@container vb (max-height: 159px) { .blk.vitals :deep(.body) { padding: 7px 12px; } }
/* what isn't shared takes less room than what is */
.blk.vitals :deep(.c.none .bar) { display: none; }
@container p (max-width: 399px) { .blk.vitals :deep(.vw:has(.water.none):has(.food.none)) { grid-template-rows: minmax(0, 1.4fr) minmax(0, 0.6fr) minmax(0, 1fr); } }
@container w (min-height: 145px) and (min-width: 300px) {
  .blk.vitals :deep(.vw:has(.water.none):has(.food.none)) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 46px 46px; grid-template-rows: minmax(0, 1fr) auto; }
  .blk.vitals :deep(.vw:has(.water.none):has(.food.none) .c.heart) { grid-column: 1 / span 2; }
  .blk.vitals :deep(.vw:has(.water.none):has(.food.none) .c.temp) { grid-column: 3 / span 2; justify-content: end; }
  .blk.vitals :deep(.vw:has(.water.none):has(.food.none) .c.temp .long) { display: none; }
  .blk.vitals :deep(.c.none .scope-box) { --vm-size: 40px; }
}
/* four rings in a narrow panel: their names stay whole */
@container p (max-width: 260px) { .blk :deep(.vm-ring .w) { letter-spacing: 0; font-size: 9.5px; } }
.pic { height: 100%; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.body { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.body.dead :deep(.fig) { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); } .body.lost :deep(.fig) { filter: grayscale(1) brightness(0.62); }
.end { display: flex; align-items: center; gap: 16px; padding: 0 12px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.end > :last-child { flex: 1; min-width: 0; border-top: 0; }
.job { margin: 0; max-width: 40%; min-width: 0; display: flex; flex-direction: column; } .job small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); } .job b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
