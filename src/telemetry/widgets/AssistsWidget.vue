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
const WORD = { on: 'On', armed: 'Armed', off: 'Off' } as const;
</script>

<template>
  <TlPanel title="Flight assists">
    <div v-if="items.length" class="as">
      <ul class="tl-rows">
        <li v-for="a in items" :key="a.label" class="tl-st" :class="a.state" :title="a.state === 'armed' ? `${a.label}: enabled, not acting right now` : a.label">
          <i /><span>{{ a.label }}</span><em>{{ WORD[a.state] }}</em>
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
@container w (min-width: 280px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container w (min-width: 420px) { ul { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
/* the table fills the box, up to 40px a row */
ul { min-height: 100%; align-content: start; }
</style>
