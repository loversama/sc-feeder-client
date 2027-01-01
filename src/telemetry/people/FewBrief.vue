<script setup lang="ts">
/**
 * One ship or person of a party of up to three in a single card, for a window too low for their panels one under the
 * other. The same readings, packed; only the timeline scrolls.
 */
import { computed } from 'vue';
import CamsBody from '../cams/CamsBody.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import CardFoot from '../parts/CardFoot.vue';
import TlBar from '../parts/TlBar.vue';
import TlPanel from '../parts/TlPanel.vue';
import ShipScope from '../parts/ShipScope.vue';
import TimelineWidget from '../widgets/TimelineWidget.vue';
import FewCtx from './FewCtx.vue';
import { flightCells, speedText } from '../widgets/flight-format';
import { etaText, farText, lightText } from '../widgets/local-format';
import { flightTrip } from './flight-of';
import type { Cam } from '../cams/rules/cams';
import { CALM } from '../cams/rules/doing';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Mate, Tile } from '../cams/rules/tiles';
import { clockTime, lvlHull, lvlTemp, lvlVital, type BoardEvent } from '../../../shared/telemetry/live-model';
import { vitalList } from '../../../shared/telemetry/vitals';
import { cabinRows, cmRows, gunRows, headline, lampRows, systemRows, tankRows } from '../../../shared/telemetry/systems';
import { shieldLevels } from '../../../shared/telemetry/situation';
import { seatCounts } from '../../../shared/telemetry/seats';

const props = defineProps<{
  tile: Tile; cams: Map<string, Cam>; filmed: boolean; /** somebody on the page has a picture */ camera: boolean; doing?: Doing; trip: Trip | null; events: BoardEvent[]; now: number;
  place: string; last: string; contract: string; air: string; tags: string[]; tones: Array<'acc' | 'warn' | 'bad'>;
}>();
const emit = defineEmits<{ open: [id: string]; point: [id: string | null] }>();

const ship = computed(() => props.tile.ship);
const lost = computed(() => props.tile.mates.every((m) => m.person.state === 'lost'));
const person = computed(() => (ship.value ? null : props.tile.mates[0]));

const vitals = (m: Mate) => [
  ...vitalList(m.row).map((v) => ({ key: v.key, name: v.label, value: v.pct === null ? '—' : `${v.pct}%`, pct: v.pct, level: v.pct === null ? '' : lvlVital(v.pct) })),
  { key: 'heart', name: 'Heart', value: m.person.bpm ? `${m.person.bpm} bpm` : '—', pct: null, level: '' },
  { key: 'temp', name: 'Temp', value: m.row.bodyTemp ? `${m.row.bodyTemp.toFixed(1)}°` : '—', pct: null, level: m.row.bodyTemp ? lvlTemp(m.row.bodyTemp) : '' },
];

const shields = computed(() => shieldLevels(ship.value, (props.doing ?? null) as never));
const faces = computed(() => (props.doing?.faces.length ? props.doing.faces : props.doing ? [props.doing.shields] : []));
const seats = computed(() => {
  const c = seatCounts(ship.value?.className, props.tile.mates.map((m) => m.row.seatId));
  return c.length ? `${c.reduce((n, x) => n + x.taken, 0)} / ${c.reduce((n, x) => n + x.of, 0)}` : '';
});

/** In a jump the trip, else the ship's own readings. */
const flight = computed(() => {
  const s = ship.value;
  if (!s || lost.value) return null;
  const t = flightTrip(props.trip);
  if (t?.stage === 'travelling') {
    const [far, unit] = farText(t.distance);
    return {
      progress: t.progress as number | null,
      to: props.trip?.to ?? '',
      cells: [
        ...(t.eta === null ? [] : [{ key: 'eta', name: 'Arriving in', value: etaText(t.eta), unit: '' }]),
        ...(t.distance === null ? [] : [{ key: 'far', name: 'Distance', value: far, unit: unit.replace('million', 'M') }]),
        ...(t.speed ? [{ key: 'speed', name: 'Speed', value: lightText(t.speed).replace(' c', ''), unit: 'c' }] : []),
        ...(t.eta === null ? [] : [{ key: 'at', name: 'At', value: clockTime(props.now + t.eta * 1000), unit: '' }]),
      ],
    };
  }
  if (!s.flight) return null;
  const [speed, unit] = speedText(s.speed);
  return {
    progress: null,
    to: '',
    cells: [
      { key: 'mode', name: 'Mode', value: s.mode === 'navigation' ? 'NAV' : s.mode ? s.modeLabel || s.mode.toUpperCase() : '—', unit: '' },
      { key: 'speed', name: 'Speed', value: speed, unit },
      { key: 'g', name: 'G-force', value: s.g === null ? '—' : s.g.toFixed(1), unit: '' },
      { key: 'boost', name: s.boosting ? 'Boosting' : 'Boost', value: s.boost === null ? '—' : `${s.boost}`, unit: s.boost === null ? '' : '%' },
      ...flightCells(s),
    ],
  };
});

const tanks = computed(() => (lost.value ? [] : tankRows(ship.value).filter((t) => t.key !== 'boost' && t.pct !== null)));
const guns = computed(() => (lost.value ? [] : gunRows(ship.value)));
const cms = computed(() => (!lost.value && ship.value && (ship.value.weapons.length || ship.value.cms.length) ? cmRows(ship.value) : []));
const lamps = computed(() => (!lost.value && ship.value?.hasLamps ? lampRows(ship.value) : []));
const head = computed(() => headline(lamps.value, props.doing?.problems ?? []));
const power = computed(() => (!lost.value && ship.value?.power.length ? systemRows(ship.value) : []));
const cabin = computed(() => (!lost.value && ship.value ? cabinRows(ship.value) : []));
const title = computed(() => props.tile.mates.map((m) => m.row.name).join(' · '));
const tone = computed(() => (props.tones.includes('bad') ? 'bad' : props.tones.includes('warn') ? 'warn' : 'acc'));
</script>

<template>
  <TlPanel class="brief-card" :title="title" :tag="tags[0]" :tone="tone" flush>
    <div class="brief" :class="{ walks: !ship }">
      <div class="top" :class="{ beside: filmed && tile.mates.length === 1, dark: !filmed }">
        <div v-if="filmed" class="cams">
          <button v-for="m in tile.mates" :key="m.row.id" type="button" class="pic" :aria-label="`Open ${m.row.name}`" @click="emit('open', m.row.id)" @pointerenter="emit('point', m.row.id)" @pointerleave="emit('point', null)">
            <CamsPicture :id="m.row.id" :cams="cams" :state="m.person.state" quiet />
          </button>
        </div>

        <p v-else-if="camera" class="nosignal">No signal</p>

        <div class="people">
          <dl v-for="(m, i) in tile.mates" :key="m.row.id" class="vit" :data-vitals="m.row.id" @click="emit('open', m.row.id)">
            <p v-if="tile.mates.length > 1" class="name" :class="tones[i]">{{ m.row.name }}<em v-if="tags[i]">{{ tags[i] }}</em></p>
            <div v-for="v in vitals(m)" :key="v.key" :class="v.level">
              <dt>{{ v.name }}</dt><dd>{{ v.value }}</dd>
              <TlBar v-if="v.pct !== null" :pct="v.pct" :tone="v.level === 'ok' ? '' : v.level" />
            </div>
          </dl>
        </div>
      </div>

      <template v-if="ship">
        <div class="ship">
          <div class="dial"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :face-states="faces" :heading="ship.heading" /></div>
          <div class="figs">
            <p class="what"><b>{{ ship.name }}</b><em>{{ ship.maker }}</em></p>
            <div class="total"><span>Hull</span><b :class="lvlHull(ship.hull)">{{ ship.hull ?? '—' }}<small v-if="ship.hull !== null">%</small></b><TlBar :pct="ship.hull" :tone="lvlHull(ship.hull)" /></div>
            <div class="total"><span>Shields</span><b :style="{ color: shields.total?.color }">{{ shields.total?.text ?? '—' }}</b><TlBar :pct="shields.total?.pct ?? null" :color="shields.total?.color" :tone="shields.total?.down ? 'bad' : ''" /></div>
            <ul v-if="shields.sides.length" class="sides"><li v-for="f in shields.sides" :key="f.name"><span>{{ f.name }}</span><b :style="{ color: f.color }">{{ f.text }}</b></li></ul>
            <p v-if="seats" class="seats"><span>Other seats</span><b>{{ seats }}</b></p>
          </div>
        </div>

        <template v-if="flight">
          <dl class="cells flight">
            <div v-for="c in flight.cells" :key="c.key" :data-cell="c.key" :class="{ wide: 'wide' in c && c.wide }"><dt>{{ c.name }}</dt><dd>{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></dd></div>
          </dl>
          <div v-if="flight.progress !== null" class="way"><TlBar :pct="flight.progress * 100" /><b>{{ flight.to }}</b></div>
        </template>

        <div v-if="tanks.length || cms.length" class="cells stores">
          <div v-for="t in tanks" :key="t.key" :class="t.level" :data-tank="t.key"><dt>{{ t.name }}</dt><dd>{{ t.pct }}<small>%</small></dd></div>
          <div v-for="c in cms" :key="c.key" :class="c.level" :data-cm="c.key"><dt>{{ c.name }}</dt><dd>{{ c.value }}</dd></div>
        </div>

        <ul v-if="guns.length" class="guns">
          <li v-for="g in guns" :key="`${g.name}/${g.state}`" :class="g.state"><b>{{ g.count }}×</b><span>{{ g.name }}</span><em>{{ g.text }}</em></li>
        </ul>

        <template v-if="lamps.length">
          <ul class="lamps" :aria-label="head?.text">
            <li v-for="l in lamps" :key="l.key" :class="l.level" :title="l.title" :data-lamp="l.key">{{ l.short }}</li>
          </ul>
          <p v-if="head && head.level !== 'ok'" class="warned" :class="head.level">{{ head.text }}</p>
        </template>
        <ul v-if="power.length" class="power">
          <li v-for="r in power" :key="r.key" :class="{ off: r.on !== true }"><span>{{ r.short }}</span><b>{{ r.on === null ? '—' : r.on ? 'On' : 'Off' }}</b></li>
          <li v-for="c in cabin" :key="c.key"><span>{{ c.name }}</span><b>{{ c.value }}</b></li>
        </ul>
      </template>

      <div v-else-if="person && (person.extra?.gear || person.extra?.lastShip)" class="body" :class="person.person.state">
        <CamsBody :key="person.row.id" :who="person.person.id" :gear="person.extra?.gear" :left="person.extra?.lastShip" :live="person.extra?.live" :now="now" />
      </div>

      <div v-if="events.length" class="lines">
        <div class="hold"><FewCtx :mate="tile.mates[0]" :tile="tile" :doing="doing ?? CALM" :events="events" :now="now"><TimelineWidget /></FewCtx></div>
      </div>

      <div class="end">
        <p v-if="contract" class="job"><small>Contract</small><b :title="contract">{{ contract }}</b></p>
        <CardFoot :flight="ship ? null : air || null" flight-label="Outside" :place="trip ? `To ${trip.to}` : place" :last="last" />
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.brief { height: 100%; display: flex; flex-direction: column; gap: 6px; min-height: 0; overflow: clip; padding-top: 1px; }
dl, dd, ul, p { margin: 0; padding: 0; list-style: none; }
.brief > :not(.top):not(.lines):not(.body) { flex: none; margin-inline: 8px; }
.top { flex: 2 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 6px; }
.top > :not(.cams) { flex: none; margin-inline: 8px; }
/* the picture takes what the readings leave */
.cams { flex: 1 1 0; min-height: 40px; max-height: 240px; display: flex; gap: 2px; }
.pic { flex: 1; min-width: 0; border: 0; padding: 0; background: #000; cursor: pointer; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); overflow: hidden; }
.nosignal { text-align: center; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); line-height: 18px; background: var(--tl-line-soft, transparent); }
.people { display: flex; gap: 10px; }
.people > * { flex: 1; min-width: 0; }
.vit { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 8px; align-content: start; cursor: pointer; }
.vit > div { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; column-gap: 4px; min-width: 0; }
.vit .tl-bar { grid-column: 1 / -1; height: 4px; }
.people > .vit:not(:only-child) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.people > .vit:not(:only-child) .tl-bar { display: none; }
.name { grid-column: 1 / -1; font-size: 11px; font-weight: 800; color: var(--tl-strong); white-space: nowrap; overflow: hidden; }
.name em { margin-left: 6px; font-style: normal; color: var(--tl-faint); font-weight: 600; }
dt, .total span, .sides span, .seats span, .power span { font-size: 9px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
dd { font-size: 13px; font-weight: 800; color: var(--tl-strong); white-space: nowrap; font-variant-numeric: tabular-nums; }
.vit dd { text-align: right; font-size: 12px; }
small { font-size: 0.75em; color: var(--tl-dim); margin-left: 1px; }
.warn dd, .warn dt, b.warn, .name.warn, .warned.warn { color: var(--tl-warn); }
.bad dd, .bad dt, b.bad, .name.bad, .warned.bad { color: var(--tl-bad); }

.ship { display: flex; gap: 10px; align-items: center; }
.dial { flex: none; width: clamp(104px, 40cqw, 156px); container: dial / inline-size; }
.figs { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.what { display: flex; flex-wrap: wrap; column-gap: 8px; align-items: baseline; min-width: 0; }
.what b { font-size: 13px; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.what em { font-style: normal; font-size: 10px; color: var(--tl-faint); white-space: nowrap; overflow: hidden; }
.total { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; column-gap: 6px; }
.total b { justify-self: end; font-size: 15px; }
.total .tl-bar { grid-column: 1 / -1; }
.sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 10px; }
.sides li, .seats { display: flex; justify-content: space-between; gap: 4px; font-size: 11px; }

.cells { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3px 8px; border-top: 1px solid var(--tl-line-soft, var(--tl-line)); padding-top: 4px; }
.cells > div { min-width: 0; }
.cells > div.wide { grid-column: span 2; }
.way { display: flex; align-items: center; gap: 8px; }
.way .tl-bar { flex: 1; }
.way b { font-size: 12px; color: var(--tl-strong); }
.guns li { padding-inline: 4px; display: flex; gap: 8px; font-size: 12px; line-height: 16px; color: var(--tl-strong); min-width: 0; }
.guns b { flex: none; min-width: 2.2ch; }
.guns span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.guns em { flex: none; font-style: normal; font-size: 10px; text-transform: uppercase; color: var(--tl-dim); }
.guns .off, .guns .locked { color: var(--tl-dim); }
.lamps { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 2px; }
.lamps li { font-size: 9px; font-weight: 800; text-align: center; line-height: 17px; border: 1px solid var(--tl-line); color: var(--tl-faint); overflow: hidden; }
.lamps .nominal { color: var(--tl-acc-hi); border-color: color-mix(in srgb, var(--tl-acc) 42%, transparent); }
.lamps .warn { color: var(--tl-on-warn); background: var(--tl-warn); border-color: var(--tl-warn); }
.lamps .bad { color: var(--tl-on-alarm); background: var(--tl-alarm); border-color: var(--tl-alarm); }
.lamps .unknown { border-style: dashed; }
.warned { font-size: 11px; font-weight: 700; }
.power { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 10px; }
.power li { display: flex; justify-content: space-between; gap: 4px; min-width: 0; font-size: 11px; color: var(--tl-strong); white-space: nowrap; }
.power .off b { color: var(--tl-dim); }

.walks .top { flex: 1 1 auto; max-height: 210px; }
.top.dark { flex: none; }
/* the figure narrow at the left, everything by name beside it */
.body { flex: 0 1 250px; min-height: 0; margin-inline: 8px; display: flex; flex-direction: column; }
.body :deep(.in) { flex: 1; min-height: 0; flex-direction: row; gap: 8px; }
.body :deep(.fig) { flex: 0 0 22%; }
.body :deep(.side) { flex: 1; max-height: none; justify-content: safe center; gap: 4px; }
.body :deep(ul) { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px 8px; font-size: 11px; }
.body :deep(.inj) { font-size: 11px; }
/* somebody hurt: the guns take what the injuries and names leave, in whole rows */
.body :deep(.side:has(.hurts) .guns) { flex: 1 1 0; min-height: 0 !important; }
.body :deep(.side:has(.hurts) .guns li) { height: 27px; }
.body.dead :deep(.fig) { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); } .body.lost :deep(.fig) { filter: grayscale(1) brightness(0.62); }
/* the timeline has whatever is left, and only shows where that is a few lines */
.lines { flex: 1 1 0; min-height: 0; container: lines / size; display: flex; flex-direction: column; }
.lines .hold { flex: 1; min-height: 0; }
/* one card, one header bar: the filters head the timeline, and it has no frame of its own */
.lines :deep(header) { display: none; }
.lines :deep(.tl-panel), .lines :deep(.in) { clip-path: none; border: 0; }
.lines :deep(.seg.row) { display: flex; border-top: 1px solid var(--tl-line-soft); }
@container w (max-height: 84px) { .lines :deep(.seg.row) { display: none; } .lines :deep(.list) { border-top: 1px solid var(--tl-line-soft); } }
@container lines (max-height: 39px) { .lines .hold { display: none; } }
.end { margin-top: auto !important; display: flex; align-items: center; gap: 12px; }
.end > :last-child { flex: 1; min-width: 0; padding-inline: 0; }
.job { max-width: 40%; min-width: 0; display: flex; flex-direction: column; } .job small { font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-faint); } .job b { font-size: 12px; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* a low window: the picture beside the vitals, less air */
@container w (max-height: 519px) {
  .brief { gap: 3px; }
  /* one person: the picture beside the vitals, so that it stays a picture */
  .top { flex: 0 0 auto; min-height: 0; max-height: none; }
  .cams { flex: none; height: 30px; min-height: 0; }
  .top.beside { flex-direction: row; gap: 8px; padding-top: 3px; }
  .top.beside .cams { width: 132px; height: 76px; align-self: center; padding-left: 8px; }
  .top.beside .people { flex: 1; min-width: 0; margin-inline: 0 8px; }
  .top.beside .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 6px; align-content: center; }
  .top.beside .vit > div { grid-template-columns: minmax(0, 1fr); }
  .top.beside .vit dd { text-align: left; }
  .vit { gap: 1px 8px; }
  .vit .tl-bar { display: none; }
  .dial { width: 92px; }
  .figs { gap: 1px; }
  .total .tl-bar { display: none; }
  dd { font-size: 12px; }
  .cells { gap: 0 8px; padding-top: 2px; }
  .cells > div { display: flex; flex-direction: column; }
  dt, .power span { font-size: 8.5px; }
  .guns li { line-height: 14px; font-size: 11px; }
  .lamps li { line-height: 14px; }
}

/* four side by side in a narrow window */
@container w (max-width: 279px) {
  .top:not(.beside) .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .top.beside .cams { width: 96px; }
  dt, .total span, .sides span, .seats span { letter-spacing: 0; }
  .lamps { gap: 1px; }
  .lamps li { font-size: 7.5px; letter-spacing: -0.02em; }
  /* one name a line takes less height here than two columns of broken names */
  .body :deep(ul:not(.hurts)) { grid-template-columns: minmax(0, 1fr); }
  .body :deep(ul) { font-size: 10px; column-gap: 5px; }
  .body :deep(.inj) { font-size: 10px; }
  .body :deep(.inj b) { margin-right: 3px; }
  /* the gun's name before its picture, where "+1 more" shares the line */
  .body :deep(.side:has(.hurts) .guns .pic) { display: none; }
  .end :deep(.kv b) { white-space: normal; line-height: 1.15; }
}

/* one card across the whole page (one ship alone): pictures and bodies at the left, the ship beside them */
@container w (min-width: 700px) {
  .brief { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: repeat(8, max-content) minmax(0, 1fr) auto; align-content: start; }
  .brief > .top { grid-column: 1; grid-row: 1 / 10; min-height: 0; max-height: none; margin: 0; flex-direction: column; justify-content: flex-start; }
  .brief > .top .cams { flex: 1 1 0; align-self: stretch; width: auto; height: auto; min-height: 40px; max-height: none; aspect-ratio: auto; padding: 0; }
  .brief > .top .people { flex: none; margin-inline: 8px; }
  .brief > :not(.top):not(.end) { grid-column: 2; }
  .brief > .body { flex: none; grid-row: 1 / 10; }
  .brief > .lines { grid-row: 9; align-self: stretch; }
  /* on foot the body has the right side, the timeline stands under the picture and vitals */
  .brief.walks { grid-template-rows: minmax(0, 1fr) minmax(0, 1fr) auto; }
  .brief.walks > .top { grid-row: 1; }
  .brief.walks > .lines { grid-column: 1; grid-row: 2; }
  .brief.walks > .body { grid-row: 1 / 3; }
  .brief.walks > .end { grid-row: 3; }
  .brief > .end { grid-column: 1 / -1; grid-row: 10; }
}
</style>
