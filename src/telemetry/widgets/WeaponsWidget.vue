<script setup lang="ts">
/**
 * One row per gun type and state: count, name, Ready / Powered / No power (Locked in an armistice zone). The countermeasures as cells below.
 * The count is large while there are at most two kinds. Readable from 210 x 130.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import MoreList from '../parts/MoreList.vue';
import TlPanel from '../parts/TlPanel.vue';
import { cmRows, gunRows } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
// what is not ready stands first, then the most numerous: what has no room is the least news
const guns = computed(() => [...gunRows(ship.value)].sort((a, b) => Number(a.state === 'ready') - Number(b.state === 'ready') || b.count - a.count));
// how many lines the list has room for; the last one says how many more there are
const list = ref<HTMLElement | null>(null);
const room = ref(Infinity);
const shown = computed(() => (guns.value.length > room.value ? guns.value.slice(0, Math.max(0, room.value - 1)) : guns.value));
const rest = computed(() => guns.value.slice(shown.value.length));
let watcher: ResizeObserver | undefined;
const count = () => {
  const el = list.value;
  if (!el?.clientHeight) return;
  const s = getComputedStyle(el);
  const line = parseFloat(s.gridAutoRows.replace('minmax(', '')) || 26;
  const gap = parseFloat(s.rowGap) || 0;
  room.value = Math.max(1, Math.floor((el.clientHeight + gap) / (line + gap))) * (s.gridTemplateColumns.split(' ').length || 1);
};
onMounted(() => {
  watcher = new ResizeObserver(count);
  watch(list, (el) => (watcher?.disconnect(), el && watcher?.observe(el)), { immediate: true });
});
onBeforeUnmount(() => watcher?.disconnect());
const cms = computed(() => cmRows(ship.value));
const few = computed(() => new Set(guns.value.map((g) => g.name)).size <= 2);
const known = computed(() => !!(ship.value && (ship.value.weapons.length || ship.value.cms.length)));
const tag = computed(() => (ship.value?.gimbalsLocked == null ? (ship.value?.preset ?? '') : ship.value.gimbalsLocked ? 'Gimbals locked' : 'Gimbals free'));
</script>

<template>
  <TlPanel title="Weapons" :tag="tag">
    <div v-if="known" class="ww" :class="{ few, many: guns.length >= 4, lots: cms.length > 2 }">
      <ul ref="list" class="guns">
        <li v-for="g in shown" :key="`${g.name}/${g.state}`" :class="g.state">
          <b class="tl-v">{{ g.count }}<small>×</small></b><span class="name" :title="g.name">{{ g.name }}</span><em class="tl-state">{{ g.text }}</em>
        </li>
        <li v-if="rest.length" class="rest">
          <MoreList :label="`+${rest.length} more`" title="Weapons">
            <p v-for="g in rest" :key="`${g.name}/${g.state}`" class="other">{{ g.count }}× {{ g.name }} <em class="tl-state">{{ g.text }}</em></p>
          </MoreList>
        </li>
        <li v-if="!guns.length" class="none-yet"><span class="tl-k">No guns</span></li>
      </ul>
      <dl class="cms tl-cells">
        <div v-for="c in cms" :key="c.key" :class="c.level" :data-cm="c.key" :title="`${c.name}: ${c.value}`">
          <dt class="tl-k">{{ c.name }}</dt><dd class="tl-v v-cell" :class="c.level">{{ c.value }}</dd>
        </div>
      </dl>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ ship ? 'No weapons' : 'No ship' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.ww { height: 100%; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
ul, dl, dd { margin: 0; padding: 0; list-style: none; }
.guns { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-auto-rows: minmax(26px, 1fr); gap: 4px; }
li { display: flex; align-items: center; gap: 14px; min-width: 0; min-height: 0; padding: 0 14px; border-left: 3px solid var(--tl-acc); background: linear-gradient(90deg, color-mix(in srgb, var(--tl-acc) 18%, transparent), transparent 70%); }
li b { flex: none; min-width: 2.1ch; font-size: 19px; }
.few li b { font-size: 32px; }
.name { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
li em { flex: none; }
li.powered { border-left-style: dashed; background: none; }
li.off, li.locked { border-left-color: var(--tl-faint); background: none; }
li.off .name, li.off b, li.locked .name, li.locked b { color: var(--tl-dim); }
li.off em, li.locked em { color: var(--tl-faint); }
.none-yet { border-left-color: var(--tl-line); background: none; }
.cms { flex: none; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); }
.cms > div { padding: 6px 11px; }
.cms dd { line-height: 1.15; }

li.rest { border-left-color: var(--tl-line); background: none; }
.other { display: flex; justify-content: space-between; gap: 10px; margin: 0; padding: 4px 0; font-size: 12.5px; }
/* low: label and number on one line, so the guns keep their room */
@container w (max-height: 150px) {
  .ww { gap: 6px; }
  .cms > div { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 3px 8px; }
  .cms dd { font-size: 15px; }
  .few li b { font-size: 21px; }
}
/* wide and low: the guns left, the countermeasures as upright cells at their right */
@container w (min-width: 560px) and (min-height: 100px) and (max-height: 240px) {
  .ww { flex-direction: row; }
  .guns { min-width: 0; }
  .cms { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 92px; }
  .lots .cms { grid-template-rows: repeat(2, minmax(0, 1fr)); grid-auto-columns: 78px; }
  .cms > div { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 4px; padding: 6px 11px; }
  .cms dd { font-size: 21px; }
}
/* one line high (the Pilot page in a low window): the guns left, the countermeasures in a line beside them */
@container w (max-height: 60px) {
  .ww { flex-direction: row; gap: 8px; }
  .guns { min-width: 0; grid-auto-rows: minmax(22px, 1fr); gap: 2px; }
  .cms { display: flex; flex-direction: row; }
  .cms > div { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 1px; padding: 2px 7px; }
  .cms dd { font-size: 14px; }
  li { gap: 8px; padding-inline: 8px; }
  .few li b { font-size: 16px; }
}
/* four kinds or more: two columns */
/* a second column only where each still has room for a name */
.many .guns { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.many li b { font-size: 19px; }
/* more than two kinds of countermeasures in a narrow box: the number under the word */
@container w (max-width: 439px) and (min-height: 120px) { .lots .cms > div { display: flex; flex-direction: column; align-items: flex-start; gap: 0; } }
/* narrow: the name needs the room */
@container w (max-width: 299px) {
  li { gap: 7px; padding: 0 7px; }
  li b, .few li b { font-size: 17px; }
  .name { font-size: 11.5px; line-height: 1.15; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
}
@container w (max-width: 249px) { li.ready em { display: none; } .cms > div { padding-inline: 6px; } .cms dt { letter-spacing: 0.02em; } .cms dd { font-size: 13px; } }
</style>
