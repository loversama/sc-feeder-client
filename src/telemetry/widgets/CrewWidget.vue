<script setup lang="ts">
/**
 * Who is in this ship: you, then everybody aboard who shares with you, one row each (cam, name, seat, heart,
 * vitals), and the seats nobody we know of sits in. A click opens a person over the page. The quantum drive stands
 * above them: the jump as four values and a line, spooling and calibrating as one line.
 * Readable from 220 x 90; more people than fit scroll.
 */
import { computed, onBeforeUnmount } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import CamShot from '../parts/CamShot.vue';
import TlBar from '../parts/TlBar.vue';
import TripLine from '../parts/TripLine.vue';
import VitalMark from '../parts/VitalMark.vue';
import PlaceName from '../parts/PlaceName.vue';
import { useCrewMates, type Mate } from '../crew-mates';
import { useTelemetry } from '../useTelemetry';
import { clockTime, lvlNeed, lvlVital } from '../../../shared/telemetry/live-model';
import { heartState } from '../../../shared/telemetry/vitals';
import { seatId, shipSeats } from '../../../shared/telemetry/seats';
import { quantumState } from './flight-format';
import { etaText, farText, lightText, tripText } from './local-format';

const { opened, hovered, own, ship, looking, local, now, watchCrew, watchCams, trip } = useTelemetry();
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
const mates = useCrewMates();
const n = computed(() => mates.value.length);

const drive = computed(() => local.value?.quantum ?? null);
const stage = computed(() => trip.value?.stage ?? 'none');
const jump = computed(() => {
  const t = trip.value;
  if (!t || t.stage !== 'travelling') return null;
  const [far, unit] = farText(t.distance);
  return {
    values: [
      ['Arriving in', t.eta === null ? '—' : etaText(t.eta)],
      ['Distance left', t.distance === null ? '—' : `${far} ${unit.replace('million', 'M')}`],
      ['Speed', t.speed ? lightText(t.speed) : '—'],
      ['At', t.eta === null ? '—' : clockTime(now.value + t.eta * 1000)],
    ],
    way: t.progress,
    from: t.joined ? null : t.origin,
    to: t.target ? tripText(t, 0, 0).to : '',
    id: t.target?.id ?? '',
  };
});
/** Before the jump: what the drive is doing, where to, and both bars where the drive is your own. */
const charge = computed(() => {
  const t = trip.value;
  if (!t || !['charging', 'ready', 'aligning', 'cooldown'].includes(t.stage)) return null;
  return { word: quantumState(t, drive.value).word, to: t.target ? tripText(t, 0, 0).to : '', id: t.target?.id ?? '', bars: drive.value };
});
const ended = computed(() => (stage.value === 'arrived' || stage.value === 'interrupted' ? trip.value! : null));

/** Seats of this ship nobody we know of sits in: by name where they have a place, the others counted. */
const free = computed(() => {
  const seats = shipSeats(ship.value?.className);
  if (!seats) return [];
  const taken = mates.value.map((m) => seatId(m.row.seatId)).filter(Boolean);
  return [
    ...seats.placed.filter((p) => !taken.includes(p.id)).map((p) => ({ key: p.id, name: p.name, count: 1 })),
    ...seats.listed
      .map((l) => ({ key: l.kind, name: l.kind, count: l.of - Math.min(l.of, taken.filter((i) => l.ids.includes(i)).length) }))
      .filter((l) => l.count > 0),
  ];
});

const needs = (m: Mate) => [
  { kind: 'water' as const, value: m.row.thirst, level: lvlNeed(m.row.thirst) },
  { kind: 'food' as const, value: m.row.hunger, level: lvlNeed(m.row.hunger) },
];
/** A second row of bars only for somebody whose water or food we get at all. */
const fed = (m: Mate) => m.row.thirst !== null || m.row.hunger !== null;
const main = (m: Mate) => [
  { kind: 'health' as const, value: m.row.health, level: lvlVital(m.row.health) },
  { kind: 'oxygen' as const, value: m.row.oxygen, level: lvlVital(m.row.oxygen) },
];
</script>

<template>
  <TlPanel title="Crew" :tag="n > 1 ? `${n} aboard` : ''">
    <div v-if="n" class="crew">
      <div v-if="jump" class="trip jump" data-test="crew-trip">
        <dl><div v-for="[k, v] in jump.values" :key="k"><dt class="tl-k">{{ k }}</dt><dd class="tl-v">{{ v }}</dd></div></dl>
        <div class="way" :class="{ unknown: jump.way === null }" :style="{ '--p': jump.way ?? 0 }"><i /><u v-if="jump.way !== null" /></div>
        <p class="ends"><span><PlaceName v-if="jump.from" :id="jump.from.id" :name="jump.from.name" /></span><b><PlaceName v-if="jump.to" :id="jump.id" :name="jump.to" /><template v-else>Destination not known</template><i class="flag" /></b></p>
      </div>
      <div v-else-if="charge" class="trip charge" data-test="crew-trip">
        <b class="state">{{ charge.word }}</b>
        <span v-if="charge.to" class="to"><PlaceName :id="charge.id" :name="charge.to" /></span>
        <template v-if="charge.bars">
          <span class="g"><span>Spool</span><TlBar :pct="charge.bars.spool" /><b>{{ Math.round(charge.bars.spool) }}%</b></span>
          <span class="g"><span>Calibration</span><TlBar :pct="charge.bars.calibration" /><b>{{ Math.round(charge.bars.calibration) }}%</b></span>
        </template>
      </div>
      <TripLine v-else-if="ended" class="trip" :trip="ended" :now="now" :spool="0" :calibration="0" data-test="crew-trip" />

      <button v-for="m in mates" :key="m.id" type="button" class="mate" :class="[m.row.condition, { hot: hovered === m.id, self: m.self }]" :aria-label="`Open ${m.name}`" data-test="crew-mate" @click="opened = m.id" @mouseenter="hovered = m.id" @mouseleave="hovered = null">
        <span class="in">
          <CamShot v-if="!m.self || m.image" class="pic" :image="m.image" />
          <span v-else class="pic mine">Your view</span>
          <span class="body">
            <span class="head">
              <span class="who"><b>{{ m.name }}</b><small>{{ m.seat }}</small></span>
              <!-- in a low row, water and food only when something is wrong with them -->
              <span class="low">
                <template v-for="v in needs(m)" :key="v.kind"><VitalMark v-if="v.level === 'warn' || v.level === 'bad'" :kind="v.kind" :value="v.value" :level="v.level" :word="false" /></template>
              </span>
              <VitalMark class="heart" kind="heart" :value="m.row.condition === 'dead' ? 0 : m.row.heartRate" :level="heartState(m.row).level" :word="false" />
            </span>
            <span class="vit"><VitalMark v-for="v in main(m)" :key="v.kind" :kind="v.kind" :value="v.value" :level="v.level" shape="row" :title="v.kind" /></span>
            <span v-if="fed(m)" class="vit more">
              <VitalMark v-for="v in needs(m)" :key="v.kind" :kind="v.kind" :value="v.value" :level="v.level" shape="row" :title="v.kind" />
            </span>
          </span>
        </span>
      </button>

      <ul v-if="free.length" class="seats tl-rows" data-test="crew-seats">
        <li v-for="f in free" :key="f.key"><span>{{ f.name }}<template v-if="f.count > 1"> × {{ f.count }}</template></span><em>Empty</em></li>
      </ul>
      <p v-if="n === 1 && own" class="alone">Others aboard show here when they share with you.</p>
    </div>
    <p v-else class="tl-empty">The crew shows here in a ship.</p>
  </TlPanel>
</template>

<style scoped>
.crew { height: 100%; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--tl-line) transparent; display: flex; flex-direction: column; }
dl, dd, dt, p, ul { margin: 0; padding: 0; }

.trip { flex: none; padding: 0 0 10px; margin-bottom: 4px; border-bottom: 1px solid var(--tl-line-soft); }
.jump dl { display: flex; justify-content: space-between; gap: 6px 14px; flex-wrap: wrap; }
.jump dd { font-size: 16px; }
.way { position: relative; height: 18px; margin-top: 6px; }
.way::before { content: ''; position: absolute; inset: 7px 0 auto; height: 4px; background: var(--tl-track); }
.way.unknown::before { background: repeating-linear-gradient(90deg, var(--tl-line) 0 6px, transparent 6px 12px); }
.way i { position: absolute; left: 0; right: 0; top: 7px; height: 4px; background: var(--tl-acc); transform-origin: left; transform: scaleX(var(--p)); }
.way u { position: absolute; left: calc(7px + (100% - 14px) * var(--p)); top: 2px; width: 14px; height: 14px; margin-left: -7px; border: 3px solid var(--tl-acc); border-radius: 50%; background: var(--tl-strong); }
.ends { display: flex; justify-content: space-between; gap: 10px; font-size: 12.5px; color: var(--tl-dim); }
.ends b { color: var(--tl-strong); text-align: right; }
.flag { display: inline-block; margin-left: 6px; width: 9px; height: 11px; background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, 70% 32%, 100% 64%, 18% 64%, 18% 100%, 0 100%); }
.charge { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; font-size: 12.5px; color: var(--tl-dim); }
.state { font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc-hi); }
.to { color: var(--tl-strong); font-weight: 600; }
.g { flex: 1 1 150px; display: grid; grid-template-columns: auto minmax(40px, 1fr) minmax(36px, auto); gap: 8px; align-items: center; }
.g b { text-align: right; color: var(--tl-strong); }

/* a person: 132 high where there is room, 92 when there are many, then the list scrolls */
.mate { container: mate / size; flex: 0 1 132px; min-height: 92px; padding: 0; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-bottom: 1px solid var(--tl-line-soft); box-shadow: inset 2px 0 0 transparent; cursor: pointer; }
.mate.self { background: color-mix(in srgb, var(--tl-raise) 62%, transparent); }
.mate.downed, .mate.dead { box-shadow: inset 2px 0 0 var(--tl-bad); }
.mate.hot { outline: 1px solid var(--tl-acc); outline-offset: -1px; }
.in { height: 100%; display: flex; align-items: center; gap: 12px; padding: 6px 4px 6px 6px; }
.pic { flex: none; width: 128px; aspect-ratio: 16 / 9; max-height: 100%; }
.pic :deep(span) { font-size: 10px; }
.mine { display: grid; place-items: center; background: var(--tl-raise); font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-faint); }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.who { flex: 1; min-width: 0; display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 8px; line-height: 1.2; }
.who b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; color: var(--tl-strong); }
.who small { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--tl-dim); white-space: nowrap; }
.heart { flex: none; --vm-size: 13px; }
.heart :deep(small) { display: none; }
.heart:not(.warn, .bad) { --vm-col: var(--tl-acc); }
.low { flex: none; display: flex; gap: 8px; --vm-size: 13px; }
.vit { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 14px; --vm-size: 13px; }
.more { display: none; }
@container mate (min-width: 560px) { .pic { width: 196px; } }
@container mate (min-height: 116px) { .more { display: grid; } .low { display: none; } }
/* narrow: the icons alone, the word on hover */
@container mate (max-width: 459px) { .vit :deep(.w) { display: none; } }
@container mate (max-width: 339px) { .pic { display: none; } }

/* the empty seats */
.seats { flex: none; list-style: none; margin-top: 8px; grid-template-columns: minmax(0, 1fr); }
.seats li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 3px 10px; font-size: 12.5px; box-shadow: 0 0 0 1px var(--tl-line-soft); }
.seats li span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tl-dim); }
.seats em { font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); }
.seats.tl-rows { background: none; border: 0; padding: 1px; }
.alone { flex: none; margin: 8px 0 0; font-size: 12.5px; color: var(--tl-faint); }
</style>
