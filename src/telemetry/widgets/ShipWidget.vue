<script setup lang="ts">
/**
 * The ship: hull, shields and compass. The shield sides always stay with the ship: beside it with bars in a panel from
 * 470 px wide (one short row when the box is low), on the ring below that. Readable from 200 x 190; smaller than that only
 * the ring's colours and the totals.
 * Seats are circles on the ship. Those we cannot place for sure are counted by type: beside the ship under the sides,
 * or under the totals where the box is tall enough.
 */
import { computed, onBeforeUnmount } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import ShipScope from '../parts/ShipScope.vue';
import SeatMarks from '../parts/SeatMarks.vue';
import { IC, lvlHull } from '../../../shared/telemetry/live-model';
import { shieldLevels } from '../../../shared/telemetry/situation';
import { seatCounts, shipSeats } from '../../../shared/telemetry/seats';
import { useTelemetry } from '../useTelemetry';

const { ship, row, situation, aboard, hovered, watchCrew } = useTelemetry();
// who fills the other seats
onBeforeUnmount(watchCrew());
const tag = computed(() => ship.value?.makerCode || ship.value?.maker || '');
const states = computed(() => (situation.value?.faces.length ? situation.value.faces : situation.value ? [situation.value.shields] : []));
const seats = computed(() => shipSeats(ship.value?.className)?.placed ?? []);
const counts = computed(() => seatCounts(ship.value?.className, aboard.value.map((p) => p.seat)));
const shields = computed(() => shieldLevels(ship.value, situation.value));
</script>

<template>
  <TlPanel :title="ship?.name ?? 'Ship'" :tag="ship ? tag : ''" :tone="ship?.hull != null && ship.hull < 30 ? 'bad' : 'acc'">
    <div class="sw" :class="{ idle: !ship }">
      <div class="dial">
        <ShipScope :class-name="ship?.className" :name="ship?.name" :type-hint="ship?.typeHint" :hull="ship?.hull ?? null" :shields="ship?.shields ?? null" :faces="ship?.faces" :face-states="states" :heading="ship?.heading ?? null" />
        <SeatMarks v-if="seats.length" class="marks" :seats="seats" :people="aboard" :hot="hovered" @hover="hovered = $event" />
      </div>
      <div v-if="ship" class="info">
        <div class="total">
          <span class="tl-k">Hull</span>
          <b class="tl-v" :class="lvlHull(ship.hull)">{{ ship.hull ?? '—' }}<small v-if="ship.hull !== null">%</small></b>
          <TlBar :pct="ship.hull" :tone="lvlHull(ship.hull)" />
        </div>
        <div class="total">
          <span class="tl-k"><span class="word">Shields</span><svg class="sign" viewBox="0 0 24 24" role="img" aria-label="Shields"><path :d="IC.shield" /></svg></span>
          <b class="tl-v" :style="{ color: shields.total?.color }">{{ shields.total?.text.replace('%', '') ?? '—' }}<small v-if="shields.total?.text.endsWith('%')">%</small></b>
          <TlBar :pct="shields.total?.pct ?? null" :color="shields.total?.color" :tone="shields.total?.down ? 'bad' : ''" />
        </div>
        <div v-if="shields.sides.length" class="sides">
          <div v-for="f in shields.sides" :key="f.name"><span>{{ f.name }}</span><TlBar :pct="f.pct" :color="f.color" :tone="f.down ? 'bad' : ''" /><b class="tl-v" :style="{ color: f.color }">{{ f.text }}</b></div>
        </div>
        <ul v-if="counts.length" class="counts" :class="{ alone: !shields.sides.length }" aria-label="Seats">
          <li v-for="c in counts" :key="c.kind" :title="`${c.taken} of ${c.of} taken`">{{ c.kind }}<span><i v-for="i in c.of" :key="i" :class="{ on: i <= c.taken }" /></span></li>
        </ul>
      </div>
      <p v-else class="hint">{{ row.status === 'EVA' ? 'Floating free' : 'Not in a ship' }}</p>
    </div>
  </TlPanel>
</template>

<style scoped>
.sign { display: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
/* --d: the dial, as large as the box allows next to or above the figures */
.sw { --d: min(100cqw, calc(100cqh - 50px)); height: 100%; display: grid; place-content: center; justify-items: center; gap: 8px; }
.dial { width: var(--d); }
.idle .dial { opacity: 0.6; }
.hint { color: var(--tl-dim); font-size: 14px; }
.info { width: min(100cqw, 440px); display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 18px; }
.total { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 3px 6px; }
.total .tl-v { font-size: clamp(19px, 5.4cqmin, 30px); line-height: 1; }
.total .tl-bar { grid-column: 1 / -1; }
.sides { display: none; }
.sides > div { display: grid; grid-template-columns: 40px minmax(0, 1fr) 42px; gap: 8px; align-items: center; font-size: 13px; color: var(--tl-dim); }
.sides .tl-v { text-align: right; font-size: 13px; }
/* the seats we cannot place */
.counts { grid-column: 1 / -1; display: none; flex-wrap: wrap; gap: 3px 16px; margin: 0; padding: 0; list-style: none; font-size: 13px; color: var(--tl-dim); }
.counts li { display: flex; align-items: center; gap: 7px; }
.counts span { display: flex; gap: 3px; }
.counts i { width: 9px; height: 9px; border: 1.5px solid var(--tl-strong); border-radius: 50%; }
.counts .on { background: var(--tl-strong); }
@container w (min-height: 210px) and (min-width: 440px) { .counts { display: flex; } }
/* without shield sides there is room in a lower box */
@container w (min-height: 170px) and (min-width: 440px) { .counts.alone { display: flex; } }
@container w (max-width: 439px) and (max-aspect-ratio: 1/1) and (min-height: 300px) { .counts { display: flex; margin-top: 8px; } }
/* a dial too small for circles you can tell apart */
.dial { container: dial / inline-size; position: relative; }
@container dial (max-width: 140px) { .marks { display: none; } }

/* wide: everything the ring says stands beside the ship, with bars */
@container w (min-width: 440px) and (min-height: 150px) {
  .sw { --d: min(100cqh, 66cqw); grid-template-columns: auto minmax(0, 1fr); place-content: center stretch; justify-items: stretch; align-items: center; gap: clamp(12px, 3cqw, 40px); }
  .info { width: 100%; grid-template-columns: minmax(0, 1fr); gap: clamp(6px, 4cqh, 24px); }
  .sides { display: grid; gap: clamp(3px, 2cqh, 12px); }
}
@container w (min-width: 560px) and (min-height: 150px) { .sw { --d: min(100cqh, 71cqw); } }
/* across the top of a tall page */
@container w (min-width: 440px) and (min-height: 150px) and (min-aspect-ratio: 2/1) {
  .info { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(6px, 6cqh, 26px) clamp(20px, 4cqw, 48px); }
  .total .tl-v { font-size: clamp(20px, min(15cqh, 4.6cqw), 48px); }
  .sides { grid-column: 1 / -1; gap: clamp(2px, 3cqh, 14px); }
}
/* low and wide: the figures beside the dial */
@container w (max-height: 189px) and (min-width: 230px) and (max-width: 439px) {
  .sw { --d: min(100cqh, 60cqw); grid-template-columns: auto minmax(0, 1fr); place-content: center stretch; align-items: center; gap: 12px; }
  .info { width: 100%; grid-template-columns: minmax(0, 1fr); gap: 10px; }
}
/* very low and wide: the totals over one row with the sides */
@container w (max-height: 149px) and (min-width: 440px) {
  .sw { --d: min(100cqh, 40cqw); grid-template-columns: auto minmax(0, 1fr); place-content: center stretch; justify-items: stretch; align-items: center; gap: clamp(12px, 3cqw, 32px); }
  .info { width: 100%; gap: clamp(6px, 9cqh, 14px) clamp(14px, 3cqw, 36px); }
  .total .tl-v { font-size: clamp(16px, 22cqh, 26px); }
  .sides { grid-column: 1 / -1; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: clamp(10px, 2.4cqw, 28px); }
  .sides > div { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 4px; }
  .sides .tl-bar { grid-area: 2 / 1 / auto / -1; }
}
/* a narrow column beside the dial: smaller figures, so that the names stay whole */
@container w (max-height: 189px) and (min-width: 230px) and (max-width: 299px) { .total .tl-v { font-size: 16px; } .sw { gap: 8px; } .word { display: none; } .sign { display: block; } }
/* very small: ring colours and the two totals */
@container w (max-height: 189px) and (max-width: 229px) {
  .sw { --d: min(100cqw, calc(100cqh - 24px)); gap: 4px; }
  .total .tl-bar { display: none; }
  .total .tl-v { font-size: 15px; }
  /* each total as wide as its words: no name is ever cut */
  .info { grid-template-columns: auto auto; justify-content: center; gap: 0 14px; }
}
@container w (max-width: 190px) { .word { display: none; } .sign { display: block; } }
@container w (max-width: 170px) { .total .tl-v small { display: none; } .total .tl-k { font-size: 8.5px; letter-spacing: 0; } .total { column-gap: 3px; } .info { grid-template-columns: auto auto; justify-content: space-between; gap: 0 8px; } }
</style>
