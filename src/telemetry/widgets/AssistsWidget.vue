<script setup lang="ts">
/**
 * Flight-control assists (IFCS): a hairline table, square + name + ON / ARMED / OFF. 3 columns from 420 wide,
 * 2 from 280, else 1. In too little room it scrolls; an assist is never left out. Readable from 160 x 90.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { useTelemetry } from '../useTelemetry';
import { assistRows } from './flight-format';

const { ship, own } = useTelemetry();
const items = computed(() => assistRows(ship.value?.ifcs ?? []));
// empty cells that close the last row, for two and for three columns
const fill2 = computed(() => items.value.length % 2);
const fill3 = computed(() => (3 - (items.value.length % 3)) % 3);
// the names as drawn, short enough that none is cut; the full one is on hover
const SHORT: Record<string, string> = {
  'Gravity Compensation': 'Gravity', 'Wind Compensation': 'Wind', 'Proximity Assist': 'Proximity', 'Speed Limiter': 'Limiter', 'Cruise Mode': 'Cruise', 'G-Safe Disabled By Boost': 'G-Safe boost',
  'Spacebreak Enables Boost': 'Brake boost', 'Proximity Assist Landing': 'Landing', 'Proximity Assist Lane': 'Prox. lane', 'Command Behaviour': 'Command', 'Command Behavior': 'Command',
};
const WORD = { on: 'On', armed: 'Armed', off: 'Off' } as const;
</script>

<template>
  <TlPanel title="Flight assists" :tag="items.length ? 'IFCS' : ''">
    <div v-if="items.length" class="as" :class="{ many: items.length > 10 }">
      <ul class="tl-rows">
        <li v-for="a in items" :key="a.label" class="tl-st" :class="a.state" :title="a.title ?? `${a.label}: ${WORD[a.state]}`">
          <i /><span>{{ SHORT[a.label] ?? a.label }}</span><em>{{ WORD[a.state] }}</em>
        </li>
        <li v-for="i in fill2" :key="`two${i}`" class="fill two" aria-hidden="true" />
        <li v-for="i in fill3" :key="`three${i}`" class="fill three" aria-hidden="true" />
      </ul>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ !own ? 'No assist data.' : ship ? 'No flight assists reported' : 'Flight assists show here in a ship.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.as { height: 100%; overflow: hidden; }
.none { height: 100%; display: grid; }
ul { margin: 0; padding: 0; list-style: none; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(17px, 37px); height: 100%; align-content: start; }
.as li { min-width: 0; min-height: 17px; padding-block: 0; }
/* lines round each row, so a short last row leaves no grey block */
ul.tl-rows { background: none; border: 0; padding: 1px; }
ul.tl-rows > li { box-shadow: 0 0 0 1px var(--tl-line-soft); }
ul.tl-rows > .fill { display: none; }
/* a long name takes two lines rather than being cut */
.as li span { white-space: normal; overflow: visible; text-overflow: clip; line-height: 1.15; }
@container w (min-width: 280px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } ul.tl-rows > .fill.two { display: block; } }
@container w (min-width: 420px) { ul { grid-template-columns: repeat(3, minmax(0, 1fr)); } ul.tl-rows > .fill.two { display: none; } ul.tl-rows > .fill.three { display: block; } }
/* a low box: thinner rows, five fit in the Pilot page's lowest; more than ten stand three in a line, where the square
   alone says the state (the word on hover and for screen readers) */
@container w (max-height: 110px) {
  .as li { font-size: 11.5px; }
  .as li em { font-size: 9px; }
  .many ul { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .many ul.tl-rows > .fill.two { display: none; }
  .many ul.tl-rows > .fill.three { display: block; }
  .many li { position: relative; }
  .many li em { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
</style>
