<script setup lang="ts">
/**
 * The ship: ring, hull, shields and every shield side, per DESIGN-0332 section 4.
 * From 440 px wide the ring stands left and the figures right. In an upright box the ring takes the full width with
 * the figures below; a low narrow box has the two totals beside the ring. The ring is always as large as its place
 * allows. Seats are circles on the ship; those we cannot place are counted by type under the figures.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import ShipScope from '../parts/ShipScope.vue';
import SeatMarks from '../parts/SeatMarks.vue';
import { IC, lvlHull } from '../../../shared/telemetry/live-model';
import { shieldLevels } from '../../../shared/telemetry/situation';
import { seatCounts, shipSeats } from '../../../shared/telemetry/seats';
import { useTelemetry } from '../useTelemetry';
import { gaugesOf } from '../../../shared/themes/charts';
import { themeId } from '../parts/theme-id';
import PanelLines from '../parts/PanelLines.vue';
import { hasPanelLines } from '../../../shared/themes/panel-lines';

const { ship, row, situation, aboard, hovered, watchCrew } = useTelemetry();
// who fills the other seats
onBeforeUnmount(watchCrew());
const states = computed(() => (situation.value?.faces.length ? situation.value.faces : situation.value ? [situation.value.shields] : []));
const seats = computed(() => shipSeats(ship.value?.className)?.placed ?? []);
const counts = computed(() => seatCounts(ship.value?.className, aboard.value.map((p) => p.seat)));
const shields = computed(() => shieldLevels(ship.value, situation.value));
/** The header: the maker; in red only a hull at 30 % or less, or a lost ship. A shield that is down stands in Ship systems. */
const trouble = computed(() => {
  const s = ship.value;
  if (!s || s.hull === null || s.hull > 30) return '';
  return s.hull <= 0 ? 'Ship lost' : `Hull ${s.hull}%`;
});
// the maker's name, never the game's short code
const tag = computed(() => trouble.value || ship.value?.maker || '');
// four sides speak for themselves; a bubble is said
const how = computed(() => (!shields.value.sides.length && ship.value?.shields != null ? 'Bubble' : ''));
/** Seats we cannot place, as dots: more than eight of a kind are said as a number. */
const DOTS = 8;
const seatSum = computed(() => counts.value.reduce((n, c) => ({ taken: n.taken + c.taken, of: n.of + c.of }), { taken: 0, of: 0 }));
const seatTitle = computed(() => counts.value.map((c) => `${c.kind}: ${c.taken} of ${c.of} taken`).join('\n'));

/**
 * The figures never leave their box. Where they would, the seats shrink to one line (1), then the sides are left to
 * the ring (2).
 */
const box = ref<HTMLElement | null>(null);
const tight = ref(0);
let run = 0;
function spills(): boolean {
  const info = box.value?.querySelector('.info');
  if (!box.value || !info) return false;
  const a = info.getBoundingClientRect(), b = box.value.getBoundingClientRect();
  // a kind's name that would be cut counts too
  if ([...info.querySelectorAll('ul.counts b')].some((e) => e.getBoundingClientRect().height > 0 && e.scrollWidth > e.clientWidth)) return true;
  return [...info.querySelectorAll('.totals, .sides, .counts')].some((e) => {
    const r = e.getBoundingClientRect();
    return r.height > 0 && (r.top < Math.max(a.top, b.top) - 1 || r.bottom > Math.min(a.bottom, b.bottom) + 1);
  });
}
async function fit(): Promise<void> {
  const mine = ++run;
  tight.value = 0;
  await nextTick();
  while (mine === run && tight.value < 2 && spills()) {
    tight.value++;
    await nextTick();
  }
}
const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => void fit());
watch(box, (el) => { watcher?.disconnect(); if (el) watcher?.observe(el); });
watch([() => ship.value?.className, () => counts.value.length, () => shields.value.sides.length], () => void fit(), { flush: 'post' });
onBeforeUnmount(() => watcher?.disconnect());
</script>

<template>
  <TlPanel :title="ship?.name ?? 'Ship'" :class="{ trouble }" :tag="tag" :tone="trouble ? 'bad' : 'acc'">
    <div ref="box" class="sw" :class="{ idle: !ship, nosides: tight > 1, columns: gaugesOf(themeId).columns, uprights: gaugesOf(themeId).uprights }">
      <PanelLines v-if="hasPanelLines(themeId)" />
      <div class="scope-box">
        <div class="dial">
          <ShipScope :class-name="ship?.className" :name="ship?.name" :type-hint="ship?.typeHint" :hull="ship?.hull ?? null" :shields="ship?.shields ?? null" :faces="ship?.faces" :face-states="states" :heading="ship?.heading ?? null" />
          <SeatMarks v-if="seats.length" class="marks" :seats="seats" :people="aboard" :hot="hovered" @hover="hovered = $event" />
        </div>
      </div>
      <div v-if="ship" class="info">
        <div class="totals">
          <div class="total">
            <span class="tl-k"><span>Hull<span class="full"> integrity</span></span></span>
            <b class="tl-v v-total" :class="lvlHull(ship.hull)">{{ ship.hull ?? '—' }}<small v-if="ship.hull !== null">%</small></b>
            <TlBar :pct="ship.hull" :tone="lvlHull(ship.hull)" />
          </div>
          <div class="total">
            <span class="tl-k"><span class="word">Shields</span><svg class="sign" viewBox="0 0 24 24" role="img" aria-label="Shields"><path :d="IC.shield" /></svg><span v-if="how" class="how">{{ how }}</span></span>
            <b class="tl-v v-total" :style="{ color: shields.total?.color }">{{ shields.total?.text.replace('%', '') ?? '—' }}<small v-if="shields.total?.text.endsWith('%')">%</small></b>
            <TlBar :pct="shields.total?.pct ?? null" :color="shields.total?.color" :tone="shields.total?.down ? 'bad' : ''" />
          </div>
        </div>
        <div v-if="shields.sides.length" class="sides">
          <div v-for="f in shields.sides" :key="f.name"><span class="tl-k">{{ f.name }}</span><TlBar :pct="f.pct" :color="f.color" :tone="f.down ? 'bad' : ''" /><b class="tl-v" :style="{ color: f.color }">{{ f.text }}</b></div>
        </div>
        <p v-if="counts.length && tight" class="counts seatline" :class="{ alone: !shields.sides.length }" :title="seatTitle"><b class="tl-k">Other seats</b><span>{{ seatSum.taken }} / {{ seatSum.of }}</span></p>
        <ul v-else-if="counts.length" class="counts" :class="{ alone: !shields.sides.length }" aria-label="Seats">
          <li v-for="c in counts" :key="c.kind" :title="`${c.kind}: ${c.taken} of ${c.of} taken`"><b class="tl-k">{{ c.kind === 'Air traffic control' ? 'ATC' : c.kind }}</b><span><i v-for="i in Math.min(c.of, DOTS)" :key="i" :class="{ on: i <= c.taken }" /><em v-if="c.of > DOTS">+{{ c.of - DOTS }}</em></span></li>
        </ul>
      </div>
      <p v-else class="tl-empty hint">{{ row.status === 'EVA' ? 'Floating free' : 'No ship' }}</p>
    </div>
  </TlPanel>
</template>

<style scoped>
/*
 * Base: a narrow box. Ring over the two totals; from 300 px high the four sides under them. The ring has its own
 * size container, so it is always exactly as large as what the figures leave.
 */
.trouble :deep(header .tag) { display: block; }
/* the maker is left out where it would be cut; the trouble never is */
@container p (max-width: 479px) { .tl-panel:not(.trouble) :deep(header .tag) { display: none; } }
/* in the narrowest panels the trouble says more than the name of the ship */
@container p (max-width: 259px) { .trouble :deep(header h3) { display: none; } }
.sw { height: 100%; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; gap: 8px; }
.scope-box { container-type: size; display: grid; place-items: center; min-width: 0; min-height: 0; }
.dial { width: min(100cqw, 100cqh); container: dial / inline-size; position: relative; }
/* a dial too small for circles you can tell apart */
@container dial (max-width: 140px) { .marks { display: none; } }
.idle .dial { opacity: 0.6; }
.hint { justify-self: center; }
.info { display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; }
.totals { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; }
.total { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 3px; min-width: 0; }
.total .tl-k { display: flex; gap: 8px; }
.full, .how, .sign { display: none; }
.how { margin-left: auto; letter-spacing: 0.1em; color: var(--tl-dim); }
.sign { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
.sides { display: none; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; }
.sides > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3px 6px; min-width: 0; }
.sides .tl-bar { grid-row: 2; grid-column: 1 / -1; }
.sides .tl-v { font-size: 12px; text-align: right; }
/* the seats we cannot place */
.counts { display: none; flex-wrap: wrap; justify-content: center; gap: 3px 16px; margin: 0; padding: 0; list-style: none; }
.counts li { display: flex; align-items: center; gap: 8px; }
.seatline { align-items: center; gap: 8px; }
.seatline span { font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.sw.nosides .info .sides { display: none; }
.counts span { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; max-width: 100%; }
.counts em { font-style: normal; font-size: 10px; font-weight: 800; color: var(--tl-dim); }
.counts i { width: 9px; height: 9px; border: 1.5px solid var(--tl-strong); border-radius: 50%; }
.counts .on { background: var(--tl-strong); }
@container w (min-height: 300px) { .sides { display: grid; } .counts { display: flex; } }
/* name, bar and percent on one line where each column has room for them */
@container w (min-width: 330px) {
  .sides > div { grid-template-columns: 3.6em minmax(0, 1fr) 3.4em; }
  .sides .tl-bar { grid-area: auto; }
}
/* a low box: the ring as high as the box, a narrow column of figures beside it; with room the four sides under them */
@container w ((min-width: 230px) and (max-width: 439px) and (max-height: 189px)) or ((min-width: 330px) and (max-width: 439px) and (max-height: 299px)) {
  .sw { grid-template-columns: minmax(0, 1fr) clamp(72px, 26cqw, 100px); grid-template-rows: minmax(0, 1fr); align-items: stretch; gap: 10px; }
  .info { justify-content: center; gap: 8px; }
  .totals { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .how, .counts { display: none; }
}
@container w (min-width: 330px) and (max-width: 439px) and (min-height: 250px) and (max-height: 299px) {
  .sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; }
  .sides > div { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 4px; }
  .sides .tl-bar { grid-row: 2; grid-column: 1 / -1; }
}

/* from 440 wide: ring left, figures right */
@container w (min-width: 440px) {
  .sw { grid-template-columns: minmax(0, 2.35fr) minmax(150px, 1fr); grid-template-rows: minmax(0, 1fr); gap: 12px; }
  .info { justify-content: center; gap: clamp(8px, 3cqh, 16px); }
  .totals { grid-template-columns: minmax(0, 1fr); gap: clamp(8px, 3cqh, 16px); }
  .full, .how { display: inline; }
  .sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(3px, 2cqh, 9px); border-top: 1px solid var(--tl-line); padding-top: clamp(6px, 3cqh, 14px); }
  .sides > div { grid-template-columns: 3.6em minmax(0, 1fr) 3.4em; }
  .sides .tl-bar { grid-area: auto; }
  .counts { justify-content: flex-start; border-top: 1px solid var(--tl-line); padding-top: 10px; }
}
@container w (min-width: 600px) { .sw { grid-template-columns: minmax(0, 2.8fr) minmax(150px, 1fr); } }
@container w (min-width: 440px) and (min-height: 210px) { .counts { display: flex; } }
/*
 * A maker's theme may stand hull and shields upright (shared/themes/charts.ts). The two columns take the place the two
 * lying bars had, and grow only into the empty room above them: sides and seats stay where they are.
 */
@container w (max-width: 479px) { .columns .totals { --rows: 110px; } }
@container w (min-width: 440px) and (min-height: 250px) and (min-aspect-ratio: 11/10) {
  .columns .totals { --up: clamp(0px, (100cqh - 290px) / 2, 70px); grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; height: calc(var(--rows, 123px) + clamp(8px, 3cqh, 16px) + var(--up)); margin-top: calc(-1 * var(--up)); }
  .columns .total { grid-template-rows: auto auto minmax(0, 1fr); align-content: stretch; }
  .columns .total .tl-v { font-size: 24px; }
  .columns .full { display: none; }
  /* how the shield stands: under its column, where a ship with a single shield has no sides */
  .columns .total { position: relative; }
  .columns .how { position: absolute; top: calc(100% + 5px); left: 0; margin: 0; }
  .columns .total .tl-bar { height: auto; max-height: none; margin-top: 4px; -webkit-mask-image: none; mask-image: none; }
  .columns .total .tl-bar :deep(i), .uprights .sides .tl-bar :deep(i) { transform: scaleY(var(--p, 0)); transform-origin: 50% 100%; }
  /* the four sides upright in the box of their four rows */
  .uprights .sides { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 8px; }
  .uprights .sides > div { grid-template-columns: minmax(0, 1fr); height: calc(54px + 3 * clamp(3px, 2cqh, 9px)); grid-template-rows: minmax(0, 1fr) auto auto; justify-items: center; gap: 2px; }
  .uprights .sides .tl-bar { grid-area: 1 / 1; width: 100%; height: 100%; max-height: none; -webkit-mask-image: none; mask-image: none; }
  .uprights .sides .tl-k { letter-spacing: 0.02em; }
  .uprights .sides .tl-v { justify-self: center; }
}
/* a figure column too narrow for the long words */
@container w (min-width: 440px) and (max-width: 640px) { .full { display: none; } .how { display: none; } }
@container w (min-width: 440px) and (max-height: 219px) {
  .info { gap: 6px; }
  .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
  .sides { padding-top: 6px; }
}
/* very low: no line of figures may be cut */
@container w (min-width: 440px) and (max-height: 149px) {
  .sw { grid-template-columns: minmax(0, 1fr) minmax(0, 2.4fr); }
  .totals { gap: 0 24px; }
  .sides { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 14px; border: 0; padding: 0; }
  .sides > div { grid-template-columns: minmax(0, 1fr) auto; }
  .sides .tl-bar { grid-row: 2; grid-column: 1 / -1; }
}

/* tall: stacked wherever that gives a ring at least a tenth larger (the figures need about 190 px under it) */
@container w ((min-width: 440px) and (max-width: 519px) and (min-height: 600px)) or ((min-width: 520px) and (max-width: 639px) and (min-height: 695px)) or ((min-width: 640px) and (max-width: 759px) and (min-height: 790px)) or ((min-width: 760px) and (max-width: 899px) and (min-height: 885px)) or ((min-width: 900px) and (min-height: 960px) and (max-aspect-ratio: 11/10)) {
  .sw { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .info { justify-content: flex-start; gap: 14px; }
  .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 24px; }
  .full, .how { display: inline; }
  .sides { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 24px; padding-top: 12px; }
  .counts { justify-content: center; }
}
/* so tall that the width limits the ring: the figures spread over what is left, no empty band */
@container w (min-width: 260px) and (max-aspect-ratio: 2/3) and (min-height: 450px) {
  .sw { grid-template-rows: minmax(0, 100cqw) minmax(0, 1fr); }
  .info { justify-content: space-evenly; }
}
@container w (min-width: 260px) and (max-aspect-ratio: 5/9) and (min-height: 640px) {
  .sides { grid-template-columns: minmax(0, 1fr); gap: 14px; }
}

/* very small: ring colours and the two totals */
@container w (max-height: 189px) and (max-width: 229px) {
  .sw { gap: 4px; }
  .total .tl-bar { display: none; }
}
@container w (max-height: 239px) and (max-width: 439px) { .total .tl-v { font-size: 18px; } }
@container w (max-width: 190px) { .word { display: none; } .sign { display: block; } }
@container w (max-width: 170px) { .total .tl-v small { display: none; } .total .tl-k { font-size: 8.5px; letter-spacing: 0; } .totals { grid-template-columns: auto auto; justify-content: space-between; gap: 0 8px; } }
</style>
