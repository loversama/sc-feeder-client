<script setup lang="ts">
/**
 * One row per gun type (number, name, ready), then decoys and noise as plain numbers.
 * Readable from 210 x 130 (names wrap, "Ready" is left to the mark); with states from 260 px wide.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { cmRows, gunRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const guns = computed(() => gunRows(ship.value));
const cms = computed(() => cmRows(ship.value));
const known = computed(() => !!(ship.value && (ship.value.weapons.length || ship.value.cms.length)));
const tag = computed(() => (ship.value?.gimbalsLocked == null ? (ship.value?.preset ?? '') : ship.value.gimbalsLocked ? 'Gimbals locked' : 'Gimbals free'));
</script>

<template>
  <TlPanel title="Weapons" :tag="tag">
    <div v-if="known" class="ww">
      <ul class="guns">
        <li v-for="g in guns" :key="g.name" :class="g.state">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="g.icon" /></svg>
          <b>{{ g.count }}×</b><span :title="g.name">{{ g.name }}</span><em>{{ g.text }}</em>
        </li>
        <li v-if="!guns.length" class="none-yet"><span>No guns reported.</span></li>
      </ul>
      <dl class="cms">
        <div v-for="c in cms" :key="c.key" :class="c.level" :data-cm="c.key" :title="`${c.name}: ${c.value}`">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="c.icon" /></svg>
          <dt><span>{{ c.name }}</span></dt><dd>{{ c.value }}</dd>
        </div>
      </dl>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ ship ? 'This ship reports no weapons.' : 'Weapons and countermeasures show here in a ship.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.ww { height: 100%; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
ul, dl, dd { margin: 0; padding: 0; list-style: none; }
.guns { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-auto-rows: minmax(22px, 1fr); gap: 4px; }
li { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 0; max-height: 56px; padding: 0 10px; border-left: 3px solid var(--tl-acc); background: color-mix(in srgb, var(--tl-acc) 9%, transparent); font-size: 12.5px; }
li .tl-ic { width: 15px; height: 15px; color: var(--tl-acc-hi); }
li b { font-size: 15px; color: var(--tl-strong); }
li span { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
li em { font-style: normal; font-weight: 700; font-size: 11.5px; color: var(--tl-acc-hi); white-space: nowrap; }
li.powered, li.part { background: transparent; border-left-style: dashed; }
li.off { background: transparent; border-left-color: var(--tl-faint); }
li.off span, li.off em, li.off .tl-ic { color: var(--tl-dim); }
.none-yet { border-left-color: var(--tl-line); background: transparent; color: var(--tl-dim); }
.cms { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; font-size: 12px; line-height: 1.2; }
.cms div { display: flex; align-items: center; gap: 6px; min-width: 0; }
.cms .tl-ic { width: 14px; height: 14px; color: var(--tl-faint); }
/* the word whole or not at all: with too little room it wraps below the one line the box shows */
.cms dt { flex: 0 1 auto; min-width: 0; height: 1.2em; overflow: hidden; display: flex; flex-wrap: wrap; color: var(--tl-dim); }
.cms dt::before { content: ''; height: 1.2em; }
.cms dt span { white-space: nowrap; }
.cms dd { font-weight: 700; font-size: 15px; color: var(--tl-strong); white-space: nowrap; }
.cms .warn dd { color: var(--tl-warn); }
.cms .bad dd { color: var(--tl-bad); }

@container w (min-height: 190px) { li { font-size: 14px; } .cms dd { font-size: 20px; } }
/* narrow: the name needs the room; the solid mark says ready */
@container w (max-width: 259px) {
  li { gap: 5px; padding: 0 5px; }
  li .tl-ic, li.ready em { display: none; }
  li span { font-size: 11.5px; line-height: 1.15; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .cms { gap: 8px; }
  .cms div { gap: 4px; }
}
</style>
