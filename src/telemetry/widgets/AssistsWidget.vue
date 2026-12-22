<script setup lang="ts">
/**
 * Flight-control assists (IFCS): a hairline table, square + name + ON / ARMED / OFF. 3 columns from 420 wide,
 * 2 from 280, else 1. In too little room it scrolls; an assist is never left out. Readable from 160 x 90.
 */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { useTelemetry } from '../useTelemetry';

const { ship, own } = useTelemetry();
const items = computed(() => ship.value?.ifcs ?? []);
// under 620 wide, so that no name is ever cut
const SHORT: Record<string, string> = {
  'Gravity Compensation': 'Gravity', 'Wind Compensation': 'Wind', 'Proximity Assist': 'Proximity', 'Speed Limiter': 'Limiter', 'Cruise Mode': 'Cruise', 'G-Safe Disabled By Boost': 'G-Safe boost',
  'Spacebreak Enables Boost': 'Brake boost', 'Proximity Assist Landing': 'Prox. landing', 'Proximity Assist Lane': 'Prox. lane', 'Command Behaviour': 'Command', 'Command Behavior': 'Command',
};
const WORD = { on: 'On', armed: 'Armed', off: 'Off' } as const;
</script>

<template>
  <TlPanel title="Flight assists">
    <div v-if="items.length" class="as">
      <ul class="tl-rows">
        <li v-for="a in items" :key="a.label" class="tl-st" :class="a.state" :title="a.state === 'armed' ? `${a.label}: enabled, not acting right now` : a.label">
          <i /><span><b class="long">{{ a.label }}</b><b class="short">{{ SHORT[a.label] ?? a.label }}</b></span><em>{{ WORD[a.state] }}</em>
        </li>
      </ul>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ own ? 'Flight assists show here in a ship.' : 'No assist data.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.as { height: 100%; overflow-y: auto; scrollbar-width: thin; }
.none { height: 100%; display: grid; }
ul { margin: 0; padding: 0; list-style: none; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(28px, 40px); }
li { min-width: 0; }
/* lines round each row, so a short last row leaves no grey block */
ul.tl-rows { background: none; border: 0; padding: 1px; }
ul.tl-rows > li { box-shadow: 0 0 0 1px var(--tl-line-soft); }
/* a long name takes two lines rather than being cut */
.as li span { white-space: normal; overflow: visible; text-overflow: clip; line-height: 1.15; }
@container w (min-width: 280px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container w (min-width: 420px) { ul { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
li b { font-weight: inherit; }
.long { display: none; }
@container w (min-width: 620px) { .long { display: inline; } .short { display: none; } }
/* the table fills the box, up to 40px a row */
ul { min-height: 100%; align-content: start; }
</style>
