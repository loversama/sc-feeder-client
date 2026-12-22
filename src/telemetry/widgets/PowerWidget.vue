<script setup lang="ts">
/**
 * Power and systems: on or off per system (the game sends no power levels), then gear, lights and doors.
 * Readable from 210 x 130 (icons and short names); full system names and the cabin icons from 340 px wide.
 * Gear, lights and doors always carry their word: where one line is too short, doors takes the next.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { cabinRows, systemRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const systems = computed(() => systemRows(ship.value));
const cabin = computed(() => cabinRows(ship.value));
const known = computed(() => !!ship.value?.power.length);
const off = computed(() => systems.value.filter((s) => s.on === false).length);
const word = (on: boolean | null) => (on === null ? '—' : on ? 'On' : 'Off');
</script>

<template>
  <TlPanel title="Power and systems" :tag="!known ? '' : off ? `${off} off` : 'All on'">
    <div v-if="ship" class="ps">
      <ul class="systems">
        <li v-for="s in systems" :key="s.key" :class="s.on === null ? 'unknown' : s.on ? 'on' : 'off'" :title="`${s.name}: ${word(s.on)}`" :data-system="s.key">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="s.icon" /></svg>
          <span class="long">{{ s.name }}</span><span class="short" aria-hidden="true">{{ s.short }}</span><em>{{ word(s.on) }}</em>
        </li>
      </ul>
      <dl class="cabin">
        <div v-for="c in cabin" :key="c.key" :data-cabin="c.key" :title="c.name">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="c.icon" /></svg>
          <dt>{{ c.name }}</dt><dd>{{ c.value }}</dd>
        </div>
      </dl>
    </div>
    <div v-else class="none"><p class="tl-empty">Power per system shows here in a ship.</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.ps { height: 100%; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
ul, dl, dd { margin: 0; padding: 0; list-style: none; }
.systems { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(17px, 1fr); gap: 2px 6px; }
li { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 0; padding: 0 6px; border-left: 2px solid var(--tl-acc); background: color-mix(in srgb, var(--tl-acc) 9%, transparent); font-size: 12px; color: var(--tl-text); }
li .tl-ic { width: 14px; height: 14px; color: var(--tl-acc-hi); }
li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
li em { font-style: normal; font-weight: 700; font-size: 11px; color: var(--tl-acc-hi); }
.long { display: none; }
li.off { border-left-color: var(--tl-faint); background: transparent; box-shadow: inset 0 0 0 1px var(--tl-line-soft); color: var(--tl-dim); }
li.off .tl-ic, li.off em { color: var(--tl-faint); }
li.unknown { border-left-style: dashed; border-left-color: var(--tl-line); background: transparent; color: var(--tl-faint); }
li.unknown .tl-ic, li.unknown em { color: var(--tl-faint); }
.cabin { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 8px; font-size: 11.5px; line-height: 1.2; }
.cabin div { flex: none; display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.cabin .tl-ic { display: none; width: 14px; height: 14px; color: var(--tl-faint); }
.cabin dt { color: var(--tl-faint); }
.cabin dd { font-weight: 700; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

@container w (min-width: 340px) {
  .long { display: block; }
  .short { display: none; }
  .cabin .tl-ic { display: block; }
}
@container w (min-height: 230px) { li { font-size: 14px; padding-inline: 12px; } li .tl-ic { width: 17px; height: 17px; } }
/* wide and low: four columns */
@container w (max-height: 110px) and (min-width: 400px) { .systems { grid-template-columns: repeat(4, minmax(0, 1fr)); } .long { display: none; } .short { display: block; } }
/* very narrow: the state is in the mark and the colour */
@container w (max-width: 249px) { li { gap: 4px; padding: 0 4px; } li em { display: none; } li.off span { text-decoration: line-through; } }
/* very small: all four rows and the line under them still fit */
@container w (max-height: 110px) and (max-width: 399px) {
  .ps { gap: 2px; }
  .systems { grid-auto-rows: minmax(12px, 1fr); gap: 1px 4px; }
  li { font-size: 10.5px; line-height: 1; }
  li .tl-ic { width: 11px; height: 11px; }
  .cabin { font-size: 10.5px; line-height: 1.1; }
  .cabin .tl-ic { width: 11px; height: 11px; }
}
</style>
