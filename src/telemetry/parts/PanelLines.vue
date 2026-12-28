<script setup lang="ts">
/** A maker's long lines through a whole panel (shared/themes/panel-lines.ts), behind the dial and the figures. */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { panelLines, type PanelLines } from '../../../shared/themes/panel-lines';

const svg = ref<SVGSVGElement | null>(null);
const lines = ref<PanelLines | null>(null);
const place = ref({ left: '0', top: '0', width: '0', height: '0' });

function measure(): void {
  const host = svg.value?.parentElement, panel = host?.closest('.th-in');
  const dial = host?.querySelector('.dial'), head = panel?.querySelector('.th-head');
  if (!host || !panel || !dial || !head) return;
  const o = host.getBoundingClientRect(), a = panel.getBoundingClientRect(), d = dial.getBoundingClientRect();
  if (!d.width) { lines.value = null; return; }
  const rows = [...host.querySelectorAll('.totals, .sides, .counts')].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
  place.value = { left: `${a.left - o.left}px`, top: `${a.top - o.top}px`, width: `${a.width}px`, height: `${a.height}px` };
  lines.value = panelLines({
    w: a.width, h: a.height, head: head.getBoundingClientRect().bottom - a.top,
    dial: { x: d.left + d.width / 2 - a.left, y: d.top + d.height / 2 - a.top, size: d.width },
    info: rows.length ? { left: Math.min(...rows.map((b) => b.left)) - a.left, top: Math.min(...rows.map((b) => b.top)) - a.top, bottom: Math.max(...rows.map((b) => b.bottom)) - a.top } : null,
  });
}
let watcher: ResizeObserver | null = null;
onMounted(() => {
  const host = svg.value?.parentElement;
  if (!host || typeof ResizeObserver === 'undefined') return;
  watcher = new ResizeObserver(measure);
  for (const e of [host, ...host.querySelectorAll('.dial, .info, .totals, .sides')]) watcher.observe(e);
});
onBeforeUnmount(() => watcher?.disconnect());
</script>

<template>
  <svg ref="svg" class="panel-lines" data-own :style="place" aria-hidden="true">
    <template v-if="lines"><path :d="lines.hatch" class="hatching" :style="{ strokeWidth: lines.pitch * 0.45 }" /><path :d="lines.line" class="long" /></template>
  </svg>
</template>

<style scoped>
/* measured from the box around dial and figures, which a theme with such lines makes a layer of its own */
.panel-lines { position: absolute; z-index: -1; pointer-events: none; fill: none; }
.long { stroke: var(--th-acc2); stroke-width: 1.8; stroke-linejoin: round; }
.hatching { stroke: var(--th-line); opacity: 0.75; }
</style>
