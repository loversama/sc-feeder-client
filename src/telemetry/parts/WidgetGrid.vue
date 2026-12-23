<script setup lang="ts">
/** Places widgets on the grid and stretches the rows so the layout fills the space it is given. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type StyleValue } from 'vue';
import { fadeIn, fadeOut, glide, GLIDE, still, subject, type Box } from '../layout/motion';
import { WIDGETS } from '../widgets/registry';
import { roomFor, rowCount, rowHeight, rowRules, shrinkEmpty, SIZES, sizeClass, type LayoutItem, type SizeClass } from '../layout/grid';

const props = withDefaults(defineProps<{ layout: (size: SizeClass) => LayoutItem[]; empty?: ReadonlySet<string>; pace?: number }>(), { empty: undefined, pace: GLIDE });

const GAP = 8;
const NONE: ReadonlySet<string> = new Set();
const host = ref<HTMLElement | null>(null);
const box = ref({ w: 0, h: 0 });
let ro: ResizeObserver | undefined;
// The observer's box is exact and untouched by the page's zoom; clientHeight is rounded, up as often as down.
/** For the moments before the observer reports: clientHeight may be rounded up, so half a pixel more is kept back. */
function measure() {
  if (!host.value) return;
  const w = host.value.clientWidth, h = roomFor(host.value.clientHeight - 0.5);
  if (Math.abs(w - box.value.w) > 1 || Math.abs(h - box.value.h) > 1) box.value = { w, h };
}
onMounted(() => {
  if (!host.value) return;
  measure(); // first paint
  ro = new ResizeObserver(([e]) => (box.value = { w: Math.round(e.contentRect.width), h: roomFor(e.contentRect.height) }));
  ro.observe(host.value);
});
onBeforeUnmount(() => ro?.disconnect());

const size = computed(() => sizeClass(box.value.w, box.value.h));
const items = computed(() => (box.value.w ? shrinkEmpty(props.layout(size.value).filter((i) => WIDGETS[i.id]), props.empty ?? NONE, SIZES[size.value].cols) : []));
const rules = computed(() => rowRules(items.value.length, GAP, SIZES[size.value].minRow));
const row = computed(() => rowHeight(rowCount(items.value), box.value.h, rules.value.gap, rules.value.minRow));
const style = computed(() => ({ gridTemplateColumns: `repeat(${SIZES[size.value].cols}, minmax(0, 1fr))`, gridAutoRows: `${row.value}px`, gap: `${rules.value.gap}px ${GAP}px` }));
const place = (i: LayoutItem) => ({ gridColumn: `${i.x + 1} / span ${i.w}`, gridRow: `${i.y + 1} / span ${i.h}` });

// --- motion -------------------------------------------------------------------------------------------
/** Panels that have left, still drawn where they were while they fade. */
const leaving = shallowRef<{ id: string; box: Box }[]>([]);
const drawn = computed<{ key: string; id: string; style: StyleValue; out: boolean }[]>(() => [
  ...items.value.map((i) => ({ key: subject(i.id), id: i.id, style: place(i), out: false })),
  ...leaving.value
    .filter((l) => !items.value.some((i) => subject(i.id) === subject(l.id)))
    .map((l) => ({ key: subject(l.id), id: l.id, style: { position: 'absolute' as const, left: `${l.box.x}px`, top: `${l.box.y}px`, width: `${l.box.w}px`, height: `${l.box.h}px` }, out: true })),
]);
const grid = ref<HTMLElement | null>(null);
/** Which change is the latest: an older fade must not take away a newer one's panels. */
let change = 0;
/** Every panel as it stands on screen right now, also half way through a glide, in the grid's own pixels. */
function standing() {
  const g = grid.value!.getBoundingClientRect();
  const zoom = g.width / grid.value!.offsetWidth || 1;
  const out = new Map<string, { el: HTMLElement; id: string; box: Box }>();
  for (const el of grid.value!.children as HTMLCollectionOf<HTMLElement>) {
    if (el.dataset.out) continue;
    const r = el.getBoundingClientRect();
    out.set(el.dataset.subject!, { el, id: el.dataset.id!, box: { x: (r.left - g.left) / zoom, y: (r.top - g.top) / zoom, w: r.width / zoom, h: r.height / zoom } });
  }
  return out;
}
const picture = computed(() => items.value.map((i) => `${i.id}:${i.x},${i.y},${i.w},${i.h}`).join(' '));
// Before the page changes: note where everything is. A window that changes its size changes at once, with no motion.
watch([picture, box], async ([now, at], [then, was]) => {
  if (now === then || at !== was || !then || !grid.value || still()) return;
  // a page that scrolls: panels would fly over the bars, so they only swap
  const scrolls = () => host.value!.scrollHeight > host.value!.clientHeight;
  const flat = scrolls();
  const before = standing();
  for (const { el } of before.values()) el.getAnimations().forEach((a) => a.cancel());
  await nextTick();
  // a bar that came or went with the view has changed the room: take it now, not in the middle of the glide
  measure();
  await nextTick();
  if (!grid.value) return;
  const after = standing();
  const swap = flat || scrolls();
  leaving.value = swap ? [] : [...before].filter(([k]) => !after.has(k)).map(([, v]) => ({ id: v.id, box: v.box }));
  for (const [key, { el, box: to }] of after) {
    const from = before.get(key);
    if (!from || swap) fadeIn(el);
    else glide(el, from.box, to, props.pace);
  }
  const mine = ++change;
  if (!leaving.value.length) return;
  await nextTick();
  const fades = [...(grid.value?.querySelectorAll<HTMLElement>(':scope > [data-out]') ?? [])].map((el) => fadeOut(el).finished);
  void Promise.allSettled(fades).then(() => mine === change && (leaving.value = []));
}, { flush: 'pre' });
</script>

<template>
  <div ref="host" class="wg-host">
    <div ref="grid" class="wg" :style="style">
      <div v-for="i in drawn" :key="i.key" class="wg-i" :style="i.style" :data-subject="i.key" :data-id="i.id" :data-out="i.out || undefined" :inert="i.out"><component :is="WIDGETS[i.id]" /></div>
    </div>
  </div>
</template>

<style scoped>
/* scrollbar-gutter would waste space when the layout fits, which is the normal case */
.wg-host { flex: 1; min-height: 0; min-width: 0; overflow: hidden auto; }
.wg { display: grid; position: relative; }
/* Each widget paints on its own: a change in one never repaints the others. */
.wg-i { position: relative; min-width: 0; min-height: 0; contain: layout paint style; }
.wg-i[data-out] { pointer-events: none; }
</style>
