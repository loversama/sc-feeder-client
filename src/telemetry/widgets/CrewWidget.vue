<script setup lang="ts">
/**
 * Who is in this ship: you, then everybody aboard who shares with you, one row each (cam, name, seat, heart,
 * health, oxygen), and the other seats of the ship. A click opens a person over the page.
 * Readable from 220 x 90; from five people two columns, more than fit scroll.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import CamShot from '../parts/CamShot.vue';
import VitalMark from '../parts/VitalMark.vue';
import { useCrewMates, type Mate } from '../crew-mates';
import { useTelemetry } from '../useTelemetry';
import { lvlNeed, lvlVital } from '../../../shared/telemetry/live-model';
import { heartState } from '../../../shared/telemetry/vitals';
import { seatId, shipSeats } from '../../../shared/telemetry/seats';

const { opened, hovered, ship, watchCrew, watchCams } = useTelemetry();
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
const mates = useCrewMates();
const n = computed(() => mates.value.length);

/** From five people two columns. Rows are 132 at most (92 when alone), 62 at least; more than fit scroll, the last one seen whole. */
const list = ref<HTMLElement | null>(null);
const box = ref({ w: 0, h: 0 });
let watcher: ResizeObserver | undefined;
watch(list, (el) => {
  watcher?.disconnect();
  if (!el) return;
  watcher = new ResizeObserver(([e]) => (box.value = { w: e.contentRect.width, h: e.contentRect.height }));
  watcher.observe(el);
});
const two = computed(() => n.value >= 5 && box.value.w >= 520);
const rowHeight = computed(() => {
  const rows = two.value ? Math.ceil(n.value / 2) : n.value;
  const h = box.value.h;
  if (!h) return 92;
  const fit = Math.max(1, Math.floor(h / 61));
  return rows <= fit ? Math.min(n.value === 1 ? 92 : 132, h / rows) : h / fit;
});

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
onBeforeUnmount(() => watcher?.disconnect());
const main = (m: Mate) => [
  { kind: 'health' as const, value: m.row.health, level: lvlVital(m.row.health) },
  { kind: 'oxygen' as const, value: m.row.oxygen, level: lvlVital(m.row.oxygen) },
];
</script>

<template>
  <TlPanel title="Crew" :tag="n > 1 ? `${n} aboard` : ''">
    <div v-if="n" class="crew">
      <div ref="list" class="scroll">
      <div class="people" :class="{ two }" :style="{ '--row': `${rowHeight}px` }">
      <button v-for="m in mates" :key="m.id" type="button" class="mate" :class="[m.row.condition, { hot: hovered === m.id, self: m.self }]" :aria-label="`Open ${m.name}`" data-test="crew-mate" @click="opened = m.id" @mouseenter="hovered = m.id" @mouseleave="hovered = null">
        <span class="in">
          <CamShot v-if="!m.self || m.image" class="pic" :image="m.image" />
          <span class="body">
            <span class="head">
              <span class="who"><b>{{ m.name }}</b><small>{{ m.seat }}</small><em v-if="m.row.condition === 'downed' || m.row.condition === 'dead'">{{ m.row.condition === 'dead' ? 'Dead' : 'Down' }}</em></span>
              <!-- in a low row, water and food only when something is wrong with them -->
              <span v-if="!m.self" class="low">
                <template v-for="v in needs(m)" :key="v.kind"><VitalMark v-if="v.level === 'warn' || v.level === 'bad'" :kind="v.kind" :value="v.value" :level="v.level" :word="false" /></template>
              </span>
              <VitalMark class="heart" kind="heart" :value="m.row.condition === 'dead' ? 0 : m.row.heartRate" :level="heartState(m.row).level" :word="false" />
            </span>
            <span class="vit"><VitalMark v-for="v in main(m)" :key="v.kind" :kind="v.kind" :value="v.value" :level="v.level" shape="row" :title="v.kind" /></span>
          </span>
        </span>
      </button>
      </div>

      <p v-if="n === 1 && !free.length && box.h - rowHeight >= 30" class="tl-empty lone" data-test="crew-alone">Nobody else shares from this ship</p>

      <div v-if="free.length" class="seats" data-test="crew-seats">
        <h4 class="tl-k">Other seats</h4>
        <ul :class="{ many: free.length > 4 }"><li v-for="f in free" :key="f.key">{{ f.name }}<template v-if="f.count > 1"> × {{ f.count }}</template></li></ul>
      </div>
      </div>
    </div>
    <p v-else class="tl-empty">The crew shows here in a ship.</p>
  </TlPanel>
</template>

<style scoped>
.crew { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
ul, h4 { margin: 0; padding: 0; }

.scroll { flex: 1 1 auto; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--tl-line) transparent; display: flex; flex-direction: column; }
.lone { flex: 1 0 auto; margin: 0; display: grid; place-items: center; text-align: center; }
.people { flex: none; display: grid; grid-template-columns: minmax(0, 1fr); grid-auto-rows: var(--row); align-content: start; column-gap: 8px; }
.people.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }

.mate { container: mate / size; min-width: 0; min-height: 0; padding: 0; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-bottom: 1px solid var(--tl-line-soft); box-shadow: inset 2px 0 0 transparent; cursor: pointer; }
.mate.self { background: color-mix(in srgb, var(--tl-raise) 62%, transparent); }
.mate.downed, .mate.dead { box-shadow: inset 2px 0 0 var(--tl-bad); }
.mate.hot { outline: 1px solid var(--tl-acc); outline-offset: -1px; }
.in { height: 100%; display: flex; align-items: center; gap: 12px; padding: 6px 10px; }
.pic { flex: none; width: 128px; aspect-ratio: 16 / 9; max-height: 100%; }
.pic :deep(span) { font-size: 10px; }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.who { flex: 1; min-width: 0; display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 8px; line-height: 1.2; }
.who b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; color: var(--tl-strong); }
.who small { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--tl-dim); white-space: nowrap; }
.who em { flex: none; font-style: normal; font-size: 10.5px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-bad); white-space: nowrap; }
.heart { flex: none; --vm-size: 13px; }
.heart :deep(small) { display: none; }
.heart:not(.warn, .bad) { --vm-col: var(--tl-acc); }
.low { flex: none; display: flex; gap: 8px; --vm-size: 13px; }
.vit { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 14px; --vm-size: 13px; }
@container mate (min-width: 560px) { .pic { width: 196px; } }
/* narrow: the icons alone, the word on hover */
@container mate (max-width: 459px) { .vit :deep(.w) { display: none; } }
@container mate (max-width: 399px) { .pic { width: 92px; } }
@container mate (max-width: 299px) { .pic { display: none; } }

/* low rows: smaller all round, the seat on the name's line and shortened there */
@container mate (max-height: 91px) {
  .in { padding-block: 5px; }
  .pic { width: 88px; }
  .body { gap: 4px; }
  .who { flex-wrap: nowrap; }
  .who b { flex: 0 1 auto; }
  .who small { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
}

/* the other seats: names only */
.seats { flex: none; }
.seats { margin-top: 10px; }
.seats ul { list-style: none; margin-top: 4px; display: grid; grid-template-columns: minmax(0, 1fr); column-gap: 14px; }
.seats ul.many { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.seats li { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 3px 0; font-size: 12.5px; color: var(--tl-dim); border-bottom: 1px solid var(--tl-line-soft); }
</style>
