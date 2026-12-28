<script setup lang="ts">
/** Places widgets on the grid and stretches the rows so the layout fills the space it is given. */
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { alarmed, glide, glides, halt, motionNow, settle, still, type Box } from '../layout/motion';
import { WIDGETS } from '../widgets/registry';
import { roomFor, rowCount, rowHeight, rowRules, shrinkEmpty, SIZES, sizeClass, type LayoutItem, type SizeClass } from '../layout/grid';

/** A layout is told the space it has. One that measures itself answers in pixels down, on its own number of columns. */
const props = defineProps<{ layout: (size: SizeClass, room: { w: number; h: number }) => LayoutItem[] | { items: LayoutItem[]; cols: number; widths?: number[]; figure?: number }; empty?: ReadonlySet<string>; /** the page shown: only a change of it moves, never a new size or new data */ page?: string }>();

const GAP = 8;
const NONE: ReadonlySet<string> = new Set();
const host = ref<HTMLElement | null>(null);
const box = ref({ w: 0, h: 0 });
let ro: ResizeObserver | undefined;
// The observer's box is exact and untouched by the page's zoom; clientHeight is rounded, up as often as down.
onMounted(() => {
  if (!host.value) return;
  box.value = { w: host.value.clientWidth, h: roomFor(host.value.clientHeight - 0.5) }; // first paint
  ro = new ResizeObserver(([e]) => (box.value = { w: Math.round(e.contentRect.width), h: roomFor(e.contentRect.height) }));
  ro.observe(host.value);
});
onBeforeUnmount(() => ro?.disconnect());

const size = computed(() => sizeClass(box.value.w, box.value.h));
const made = computed(() => (box.value.w ? props.layout(size.value, box.value) : []));
const fitted = computed(() => (Array.isArray(made.value) ? null : made.value));
// a page with columns of their own widths has room for a panel's large form
provide('tlLarge', computed(() => !!fitted.value?.widths));
// and there the figure's box stops growing: px
provide('tlFigure', computed(() => fitted.value?.figure));
const items = computed(() => {
  const all = Array.isArray(made.value) ? made.value : made.value.items;
  const shown = all.filter((i) => WIDGETS[i.id]);
  return fitted.value ? shown : shrinkEmpty(shown, props.empty ?? NONE, SIZES[size.value].cols);
});
const rules = computed(() => rowRules(items.value.length, GAP, SIZES[size.value].minRow));
const row = computed(() => rowHeight(rowCount(items.value), box.value.h, rules.value.gap, rules.value.minRow));
const style = computed(() => ({
  gridTemplateColumns: fitted.value?.widths?.map((w) => `minmax(0, ${w}fr)`).join(' ') ?? `repeat(${fitted.value?.cols ?? SIZES[size.value].cols}, minmax(0, 1fr))`,
  gridAutoRows: fitted.value ? '1px' : `${row.value}px`,
  gap: `${fitted.value ? 0 : rules.value.gap}px ${GAP}px`,
}));
const place = (i: LayoutItem) => ({ gridColumn: `${i.x + 1} / span ${i.w}`, gridRow: `${i.y + 1} / span ${i.h}` });

// --- the change to another page ------------------------------------------------------------------------
const grid = ref<HTMLElement | null>(null);
let clipped: ReturnType<typeof setTimeout> | undefined;
/** Every panel as it stands on screen, also half way through a move, in the grid's own pixels. */
function standing(): Map<string, Box> {
  const g = grid.value!.getBoundingClientRect(), zoom = g.width / grid.value!.offsetWidth || 1;
  return new Map(([...grid.value!.children] as HTMLElement[]).map((el) => {
    const r = el.getBoundingClientRect();
    return [el.dataset.id!, { x: (r.left - g.left) / zoom, y: (r.top - g.top) / zoom, w: r.width / zoom, h: r.height / zoom }];
  }));
}
const scrolls = () => host.value!.scrollHeight > host.value!.clientHeight + 1;
/** Counts the changes: only the newest one moves anything. */
let turn = 0;
watch(() => props.page, async () => {
  const mine = ++turn;
  if (!grid.value || !host.value) return;
  if (still()) return void (clipped && halt(grid.value)); // clipped: something has moved before
  // a further click: what still moves goes on from where it is
  const was = standing(), scrolled = scrolls(), m = motionNow();
  for (const el of grid.value.children) for (const a of el.getAnimations()) a.cancel();
  // nothing that moves makes the page longer, or a scrollbar would flash
  grid.value.style.overflow = 'clip';
  clearTimeout(clipped);
  clipped = setTimeout(() => grid.value && (grid.value.style.overflow = ''), m.ms + 60);
  await nextTick();
  if (turn !== mine || !grid.value || !host.value) return;
  const page = { w: grid.value.offsetWidth, h: host.value.clientHeight }, now = standing(), scrolling = scrolled || scrolls();
  for (const el of grid.value.children as HTMLCollectionOf<HTMLElement>) {
    if (alarmed(el)) continue; // there in the first picture, and standing still
    const to = now.get(el.dataset.id!)!, from = was.get(el.dataset.id!), by = from && !scrolling && glides(from, to, page);
    if (!from) settle(el, m, to, page);
    else if (by) glide(el, by, m);
  }
}, { flush: 'pre' });
onBeforeUnmount(() => clearTimeout(clipped));
</script>

<template>
  <div ref="host" class="wg-host">
    <div ref="grid" class="wg" :style="style" :data-fitted="fitted ? '' : undefined">
      <div v-for="i in items" :key="i.id" class="wg-i" :data-id="i.id" :style="place(i)"><component :is="WIDGETS[i.id]" /></div>
    </div>
  </div>
</template>

<style scoped>
/* scrollbar-gutter would waste space when the layout fits, which is the normal case */
.wg-host { flex: 1; min-height: 0; min-width: 0; overflow: hidden auto; }
.wg { display: grid; }
/* Each widget paints on its own: a change in one never repaints the others. */
.wg-i { min-width: 0; min-height: 0; contain: layout paint style; }
</style>
