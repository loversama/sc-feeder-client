<script setup lang="ts">
/** Places widgets on the grid and stretches the rows so the layout fills the space it is given. */
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue';
import { WIDGETS } from '../widgets/registry';
import { roomFor, rowCount, rowHeight, rowRules, shrinkEmpty, SIZES, sizeClass, type LayoutItem, type SizeClass } from '../layout/grid';

/** A layout is told the space it has. One that measures itself answers in pixels down, on its own number of columns. */
const props = defineProps<{ layout: (size: SizeClass, room: { w: number; h: number }) => LayoutItem[] | { items: LayoutItem[]; cols: number; widths?: number[]; figure?: number }; empty?: ReadonlySet<string> }>();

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
</script>

<template>
  <div ref="host" class="wg-host">
    <div class="wg" :style="style" :data-fitted="fitted ? '' : undefined">
      <div v-for="i in items" :key="i.id" class="wg-i" :style="place(i)"><component :is="WIDGETS[i.id]" /></div>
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
