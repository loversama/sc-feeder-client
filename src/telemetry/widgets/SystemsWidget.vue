<script setup lang="ts">
/**
 * Ship systems (DESIGN-0332 section 4): the ten warning lights, always in the same places; with room below them the
 * power of each system, and with more room gear, lights and doors. Without power readings it is the Warning lights.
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
</script>

<template>
  <TlPanel :title="power.length ? 'Ship systems' : 'Warning lights'" :class="{ said: head }" :tag="head?.text ?? ''" :tone="tone">
    <div v-if="ship" class="sys" :class="{ alone: !power.length }">
      <ul class="lamps">
        <li v-for="l in lamps" :key="l.key" class="lamp" :class="[l.level, { blink: l.blink }]" :data-lamp="l.key" :title="`${l.name}: ${l.word}`" :aria-label="`${l.name}: ${l.level === 'unknown' ? 'not known' : l.word}`">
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
      <section v-if="power.length" class="cabin" aria-label="Ship">
        <h4 class="tl-sub">Ship</h4>
        <dl class="tl-cells">
          <div v-for="c in cabin" :key="c.key" :data-cabin="c.key"><dt class="tl-k">{{ c.name }}</dt><dd class="tl-v v-fact">{{ c.value }}</dd></div>
        </dl>
      </section>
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
.items, .cabin { display: none; flex-direction: column; gap: 8px; min-height: 0; }
/* five by two: they fill a low box; alone they grow to 66 px and no further */
.lamps { flex: 1; min-height: 0; max-height: 136px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 4px; }
.lamp { container: lamp / size; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--tl-line-soft); color: var(--tl-faint); }
.id { display: flex; align-items: center; gap: 6px; font-size: 11px; line-height: 1.1; }
.id .tl-ic { width: 15px; height: 15px; }
.lamp b { font-weight: 800; letter-spacing: 0.04em; }
.lamp em { display: none; font-style: normal; font-size: 10px; line-height: 1.1; font-weight: 600; opacity: 0.9; }
@container lamp (min-height: 58px) and (min-width: 52px) { .lamp em { display: block; } }
.lamp.nominal { color: var(--tl-acc-hi); border-color: color-mix(in srgb, var(--tl-acc) 42%, transparent); }
.lamp.warn { color: var(--tl-on-warn); background: var(--tl-warn); border-color: var(--tl-warn); }
.lamp.bad { color: var(--tl-on-bad); background: var(--tl-bad); border-color: var(--tl-bad); }
/* not known looks different from off */
.lamp.unknown { border-style: dashed; border-color: var(--tl-line); }
/* Eight blinks, then steady: an endless one redraws the window at the monitor's full rate. */
.lamp.blink { animation: tl-blink 1s steps(2, start) 8; }
@keyframes tl-blink { 50% { opacity: 0.35; } }

/* item power: in one column from 340 px of height, in two from 230 where there is width */
.items .tl-rows { grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(28px, 34px); overflow: auto; min-height: 0; }
@container w (min-height: 340px) { .sys:not(.alone) .lamps { flex: none; height: 84px; } .items { display: flex; } }
@container w (min-width: 420px) and (min-height: 230px) {
  .sys:not(.alone) .lamps { flex: none; height: 84px; }
  .items { display: flex; }
  .items .tl-rows { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* gear, lights and doors: the first to go */
.cabin .tl-cells { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.cabin dd { white-space: normal; line-height: 1.2; }
@container w (min-height: 440px) { .cabin { display: flex; flex: none; } }
@container w (min-width: 420px) and (min-height: 330px) { .cabin { display: flex; flex: none; } }

/* very small: only icon and short name, one over the other */
@container w (max-width: 299px) {
  .lamps { gap: 2px; }
  .id { flex-direction: column; gap: 1px; font-size: clamp(9px, 4.6cqw, 11px); line-height: 1; }
  .lamp b { letter-spacing: 0; }
}
@container w (max-aspect-ratio: 4/5) and (max-height: 339px) { .lamps { max-height: none; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(5, minmax(0, 1fr)); } .id { flex-direction: row; } }
@container w (max-height: 60px) and (min-width: 420px) { .lamps { grid-template-columns: repeat(10, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); } }
</style>
