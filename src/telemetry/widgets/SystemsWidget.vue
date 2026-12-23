<script setup lang="ts">
/**
 * Ship systems (DESIGN-0332 section 4): the ten warning lights, always in the same places; with room below them the
 * power of each system. Lights and doors are always there (gear stands in Flight); where the list has no room, all power is one cell. Without power readings it is the Warning lights.
 * The header names the worst lit lamp and counts the others.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { cabinRows, headline, lampRows, systemRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship, situation } = useTelemetry();
const lamps = computed(() => lampRows(ship.value));
const head = computed(() => headline(lamps.value, situation.value?.problems ?? []));
const tone = computed(() => (head.value?.level === 'bad' ? 'bad' : head.value?.level === 'warn' ? 'warn' : 'acc'));
const power = computed(() => (ship.value?.power.length ? systemRows(ship.value) : []));
const cabin = computed(() => cabinRows(ship.value));
/** The warning light that goes with a system. Life support has none. */
const LAMP_OF: Record<string, string> = { 'Power plant': 'pwr', Engines: 'thr', Weapons: 'wpn', 'Shield gen': 'shld', 'Shield emit': 'shld', Coolers: 'cool', Sensors: 'radr' };
/** All item power in one cell, where the list has no room. What is off is named on hover. Off alone is often on purpose: amber only with its light lit. */
const summary = computed(() => {
  const off = power.value.filter((r) => r.on === false);
  const lit = (key: string) => lamps.value.some((l) => l.key === LAMP_OF[key] && (l.level === 'warn' || l.level === 'bad'));
  if (off.length) return { value: `${off.length} off`, title: `Off: ${off.map((r) => r.name).join(', ')}`, level: off.some((r) => lit(r.key)) ? 'warn' : '' };
  const known = power.value.some((r) => r.on);
  return { value: known ? 'All on' : '—', title: known ? 'Every system that reports is on' : 'Not reported', level: '' };
});
</script>

<template>
  <TlPanel :title="power.length ? 'Ship systems' : 'Warning lights'" :class="{ said: head }" :tag="head?.text ?? ''" :tone="tone">
    <div v-if="ship" class="sys" :class="{ alone: !power.length }">
      <ul class="lamps">
        <li v-for="l in lamps" :key="l.key" class="lamp" :class="[l.level, { blink: l.blink }]" :data-lamp="l.key" :title="l.title" :aria-label="l.level === 'unknown' ? `${l.name}: not known` : l.title">
          <span class="id"><svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="l.icon" /></svg><b>{{ l.short }}</b></span>
          <em>{{ l.word }}</em>
        </li>
      </ul>
      <section v-if="power.length" class="items" aria-label="Item power">
        <h4 class="tl-sub">Item power</h4>
        <ul class="tl-rows">
          <li v-for="r in power" :key="r.key" class="tl-st" :class="{ off: r.on !== true }" :data-system="r.key"><i /><span>{{ r.name }}</span><em>{{ r.on === null ? '—' : r.on ? 'On' : 'Off' }}</em></li>
        </ul>
      </section>
      <dl v-if="power.length" class="cabin tl-cells">
        <div class="sum" :title="summary.title" data-cabin="power"><dt class="tl-k">Power</dt><dd class="tl-v" :class="summary.level">{{ summary.value }}</dd></div>
        <div v-for="c in cabin" :key="c.key" :class="c.key" :title="`${c.name}: ${c.value}`" :data-cabin="c.key"><dt class="tl-k">{{ c.name }}</dt><dd class="tl-v">{{ c.value }}</dd></div>
      </dl>
    </div>
    <div v-else class="none"><p class="tl-empty">No ship</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
/* no room for both: what is wrong says more than the panel's name, and neither is ever cut */
@container p (min-width: 236px) and (max-width: 299px) { .said :deep(header h3) { display: none; } }
.sys { height: 100%; display: flex; flex-direction: column; gap: var(--tl-block); min-height: 0; }
ul, dl, dd, h4 { margin: 0; padding: 0; list-style: none; }
.items { display: none; flex: 1; flex-direction: column; gap: 8px; min-height: 0; }
/* five by two */
.lamps { flex: 1; min-height: 0; max-height: 184px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 4px; }
.lamp { container: lamp / size; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--tl-line-soft); color: var(--tl-faint); transition: background-color 0.2s, border-color 0.2s, color 0.2s, opacity 0.2s; }
.id { display: flex; align-items: center; gap: 6px; font-size: 11px; line-height: 1.1; }
.id .tl-ic { width: 15px; height: 15px; }
.lamp b { font-weight: 800; letter-spacing: 0.04em; }
.lamp em { display: none; font-style: normal; font-size: 10px; line-height: 1.1; font-weight: 600; opacity: 0.9; }
@container lamp (min-height: 58px) and (min-width: 52px) { .lamp em { display: block; } }
/* tall lights without the list: icon and words a little larger */
@container lamp (min-height: 72px) and (min-width: 62px) { .id { font-size: 12.5px; } .id .tl-ic { width: 18px; height: 18px; } .lamp em { font-size: 11px; } }
.lamp.nominal { color: var(--tl-acc-hi); border-color: color-mix(in srgb, var(--tl-acc) 42%, transparent); }
.lamp.warn { color: var(--tl-on-warn); background: var(--tl-warn); border-color: var(--tl-warn); }
.lamp.bad { color: var(--tl-on-bad); background: var(--tl-bad); border-color: var(--tl-bad); }
/* weapons in an armistice zone: there, and quiet */
.lamp.locked { opacity: 0.6; }
@media (prefers-reduced-motion: reduce) { .lamp { transition: none; } }
/* not known looks different from off */
.lamp.unknown { border-style: dashed; border-color: var(--tl-line); }
/* Eight blinks, then steady: an endless one redraws the window at the monitor's full rate. Never too dim to read. */
.lamp.blink { animation: tl-blink 1s steps(2, start) 8; }
@keyframes tl-blink { 50% { opacity: 0.7; } }

/* the quiet row under the lamps: all power in one cell, then lights and doors with as much room each */
.cabin { flex: none; margin-top: auto; grid-template-columns: minmax(0, 0.8fr) repeat(2, minmax(max-content, 1fr)); }
.cabin > div { padding: 3px 8px; }
.cabin .tl-k { letter-spacing: 0.08em; }
.cabin dd { font-size: 12.5px; line-height: 1.25; }
/* one line each where the cell has the width */
@container w (min-width: 640px) { .cabin > div { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding-block: 6px; } }
@container w (max-width: 339px) { .cabin { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cabin .doors { grid-column: 1 / -1; } .cabin > div { padding-inline: 5px; } .sys:not(.alone) .lamps { min-height: 44px; } }

/* item power: the list in one column where it is tall enough, in two where there is width; then the row needs no power cell */
.items .tl-rows { flex: 1; min-height: 0; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(24px, 1fr); overflow: auto; }
.items .tl-st { min-height: 0; padding-block: 0; }
@container w (min-width: 420px) and (min-height: 290px) {
  .sys:not(.alone) .lamps { flex: none; height: 84px; }
  .items { display: flex; }
  .items .tl-rows { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cabin .sum { display: none; }
}
@container w (min-height: 360px) {
  .sys:not(.alone) .lamps { flex: none; height: 84px; }
  .items { display: flex; }
  .items .tl-rows { grid-template-columns: minmax(0, 1fr); }
  .cabin .sum { display: none; }
}

/* not tall enough for one column of items, wide enough for two: the list still shows */
@container w (min-width: 340px) and (max-width: 419px) and (min-height: 250px) and (max-height: 359px) {
  .sys:not(.alone) { gap: 8px; }
  .sys:not(.alone) .lamps { flex: none; height: 76px; }
  .items { display: flex; gap: 6px; }
  .items .tl-rows { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(22px, 1fr); }
  .items .tl-st { gap: 6px; padding-inline: 7px; }
  .cabin .sum { display: none; }
  .cabin { grid-template-columns: repeat(2, minmax(max-content, 1fr)); }
}

@container w (max-height: 109px) or ((max-width: 339px) and (max-height: 129px)) { .cabin { display: none; } }

/* under the list: label and value on one line */
@container w ((min-width: 420px) and (min-height: 290px)) or ((min-width: 340px) and (min-height: 360px)) {
  .cabin { grid-template-columns: repeat(2, minmax(max-content, 1fr)); }
  .cabin > div { display: flex; align-items: baseline; justify-content: space-between; gap: 4px; padding: 7px 6px; }
  .cabin .tl-k { letter-spacing: 0.04em; overflow: visible; }
}

/* very small: only icon and short name, one over the other */
@container w (max-width: 299px) {
  .lamps { gap: 2px; }
  .id { flex-direction: column; gap: 1px; font-size: clamp(9px, 4.6cqw, 11px); line-height: 1; }
  .lamp b { letter-spacing: 0; }
}
@container w (max-aspect-ratio: 4/5) and (max-height: 339px) { .lamps { max-height: none; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(5, minmax(0, 1fr)); } .id { flex-direction: row; } }
@container w (max-height: 60px) and (min-width: 420px) { .lamps { grid-template-columns: repeat(10, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); } }
</style>
