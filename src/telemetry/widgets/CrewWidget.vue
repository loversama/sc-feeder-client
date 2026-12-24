<script setup lang="ts">
/**
 * Who is in this ship: you, then everybody aboard who shares with you, one row each (cam, name, seat, heart,
 * health, oxygen), and the other seats of the ship. A click opens a person over the page.
 * Readable from 220 x 90; from five people two columns, more than fit scroll.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import CrewRow from '../people/CrewRow.vue';
import { useCrewCams, wallMate } from '../parts/crew-wall';
import { provideWallClock } from '../cams/rules/clock';
import { useCrewMates } from '../crew-mates';
import { useTelemetry } from '../useTelemetry';
import { seatId, shipSeats } from '../../../shared/telemetry/seats';

const { opened, hovered, ship, watchCrew, watchCams } = useTelemetry();
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
const mates = useCrewMates();
const n = computed(() => mates.value.length);
provideWallClock();
const cams = useCrewCams(() => mates.value);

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

onBeforeUnmount(() => watcher?.disconnect());
</script>

<template>
  <TlPanel title="Crew" :tag="n > 1 ? `${n} aboard` : ''">
    <div v-if="n" class="crew">
      <div ref="list" class="scroll">
      <div class="people" :class="{ two }" :style="{ '--row': `${rowHeight}px` }">
      <CrewRow v-for="m in mates" :key="m.id" :m="wallMate(m)" :cams="cams" :no-cam="m.self && !m.image" class="row" :class="[m.row.condition, { hot: hovered === m.id, self: m.self }]" :aria-label="`Open ${m.name}`" data-test="crew-mate" @open="opened = m.id" @point="(on: boolean) => (hovered = on ? m.id : null)" />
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

/* a list: the rows stand on lines, not in boxes */
.row { background: none; border-width: 0 0 1px; }
.row.self { background: color-mix(in srgb, var(--tl-raise) 62%, transparent); }
.row.hot { outline: 1px solid var(--tl-acc); outline-offset: -1px; }
.row.downed, .row.dead { box-shadow: inset 2px 0 0 var(--tl-bad); }

/* the other seats: names only */
.seats { flex: none; }
.seats { margin-top: 10px; }
.seats ul { list-style: none; margin-top: 4px; display: grid; grid-template-columns: minmax(0, 1fr); column-gap: 14px; }
.seats ul.many { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.seats li { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 3px 0; font-size: 12.5px; color: var(--tl-dim); border-bottom: 1px solid var(--tl-line-soft); }
</style>
