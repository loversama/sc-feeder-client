<script setup lang="ts">
/**
 * Org and Party: everybody at once. Large: long panels as high as the page, a ship with its crew as one; only the
 * panels in sight (and one beside them) are filled, the others keep their box. Small: many people at a glance.
 * One person alone gets the page. Where everything stands is decided in ./rules.ts.
 */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import FewWall from './FewWall.vue';
import { FEW } from './few';
import PersonPanel from './PersonPanel.vue';
import ShipPanel from './ShipPanel.vue';
import SmallPanel from './SmallPanel.vue';
import type { Speeds } from './flight-of';
import { MIN_H, unit, type Wall } from './rules';
import type { Cam } from '../cams/rules/cams';
import type { Note } from '../cams/rules/note';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Tile } from '../cams/rules/tiles';
import type { Detail } from '../cams/useCamsWall';

const props = defineProps<{
  tiles: Tile[];
  wall: Wall;
  small: boolean;
  cams: Map<string, Cam>;
  notes: Map<string, Note>;
  doing: Map<string, Doing>;
  trips: Map<string, Trip>;
  speeds: Map<string, Speeds>;
  picture: 'auto' | 'camera' | 'ship';
  now: number;
  /** What is known besides the panel's data about one person alone. */
  detail: Detail;
  /** The room for panels. */
  width: number;
  height: number;
  /** The box that scrolls, to know what is in sight. */
  root: HTMLElement | null;
}>();
const emit = defineEmits<{ open: [id: string]; point: [id: string | null]; /** who is in a panel that is filled */ seen: [ids: string[]] }>();

const people = computed(() => props.tiles.reduce((n, t) => n + t.mates.length, 0));
/** A party of four in a window too low for long panels: one packed card each, side by side where they have the room. */
const four = computed(() => people.value === FEW + 1 && props.tiles.length >= FEW && props.height >= 380 && props.height < MIN_H && props.width / props.tiles.length >= 240);
/** One to three people: the Pilot page's own panels for each. */
const few = computed(() => !props.small && props.tiles.length > 0 && (people.value <= FEW || four.value));
const vessel = (t: Tile) => !!t.ship && t.mates.length > 1;

// ---- in sight ----
const cells = new Map<string, Element>();
const inSight = reactive(new Set<string>());
let watcher: IntersectionObserver | undefined;
const cell = (id: string) => (el: unknown) => {
  const was = cells.get(id);
  if (el === was) return;
  if (was) watcher?.unobserve(was), cells.delete(id);
  if (el) cells.set(id, el as Element), watcher?.observe(el as Element);
};
const blind = typeof IntersectionObserver !== 'function';
/** One panel beyond the edge is filled too, so that it is there when it comes into view. */
const margin = computed(() => `${Math.round(props.wall.rowH)}px ${Math.round(props.wall.unitW)}px`);
watch(
  [() => props.root, margin],
  () => {
    watcher?.disconnect();
    if (blind || !props.root) return;
    watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.id!;
          if (e.isIntersecting) inSight.add(id);
          else inSight.delete(id);
        }
      },
      { root: props.root, rootMargin: margin.value },
    );
    for (const el of cells.values()) watcher.observe(el);
  },
  { immediate: true, flush: 'post' },
);
onBeforeUnmount(() => watcher?.disconnect());
const filled = (id: string) => blind || inSight.has(id);
const seen = computed(() => (props.small ? [] : props.tiles.filter((t) => few.value || filled(t.id)).flatMap((t) => t.mates)).map((m) => m.row.id).join('\n'));
watch(seen, (ids) => emit('seen', ids ? ids.split('\n') : []), { immediate: true });

/** Sideways, the arrow keys go from panel to panel; the focus brings it into view. */
const el = ref<HTMLElement | null>(null);
function onKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!step || !props.wall.sideways || props.small) return;
  const all = [...el.value!.children] as HTMLElement[];
  const at = all.findIndex((c) => c.contains(document.activeElement));
  const next = all[at + step];
  if (at < 0 || !next) return;
  e.preventDefault();
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  next.querySelector<HTMLElement>('.hit')?.focus();
}
</script>

<template>
  <FewWall v-if="few" :tiles="tiles" :cams="cams" :notes="notes" :doing="doing" :trips="trips" :speeds="speeds" :picture="picture" :now="now" :width="width" :height="height" :spot="detail.spot" @open="emit('open', $event)" @point="emit('point', $event)" />
  <div v-else-if="small" class="small" data-test="wall-small">
    <SmallPanel v-for="t in tiles" :key="t.id" :data-id="t.id" :tile="t" :note="notes.get(t.mates[0].row.id)" :doing="doing.get(t.id)" :trip="trips.get(t.id)" :now="now" @open="emit('open', $event)" />
  </div>
  <div v-else ref="el" class="wall" :class="[wall.mode, { sideways: wall.sideways }]" data-test="wall-large" :style="{ '--wall-n': wall.columns, '--wall-w': `${wall.unitW}px`, '--wall-h': `${wall.rowH}px` }" @keydown="onKey">
    <div v-for="t in tiles" :key="t.id" :ref="cell(t.id)" class="cell" :data-id="t.id" :style="{ gridColumn: `span ${Math.min(unit(t), wall.columns)}` }">
      <template v-if="filled(t.id)">
        <ShipPanel v-if="vessel(t)" :tile="t" :cams="cams" :notes="notes" :doing="doing.get(t.id)" :trip="trips.get(t.id)" :speeds="speeds" :picture="picture" :now="now" @open="emit('open', $event)" @point="emit('point', $event)" />
        <PersonPanel v-else :tile="t" :cams="cams" :note="notes.get(t.mates[0].row.id)" :doing="doing.get(t.id)" :trip="trips.get(t.id)" :speeds="speeds" :picture="picture" :now="now" @open="emit('open', $event)" @point="emit('point', $event)" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.wall { display: grid; gap: 8px; grid-template-columns: repeat(var(--wall-n), minmax(0, 1fr)); grid-auto-rows: var(--wall-h); }
/* low and wide: one row that goes on to the right */
.wall.sideways { width: max-content; grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: var(--wall-w); }
.cell { min-width: 0; min-height: 0; overflow: clip; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.small { display: grid; grid-template-columns: repeat(auto-fill, minmax(228px, 1fr)); grid-auto-rows: 116px; grid-auto-flow: dense; gap: 8px; align-content: start; }
.small > .big { grid-column: span 2; }
@container ov (max-width: 463px) { .small > .big { grid-column: span 1; } }
</style>
