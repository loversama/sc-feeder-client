<script setup lang="ts">
/** What you wear and carry, and the injuries the game reported. From this PC's Game.log. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { gearRows, injuryRows, TIER_COLOURS } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { kit, now } = useTelemetry();
const rows = computed(() => (kit.value ? gearRows(kit.value) : []));
const hurt = computed(() => injuryRows(kit.value?.injuries, now.value));
</script>

<template>
  <TlPanel title="Gear">
    <div class="gw">
      <dl>
        <div v-for="r in rows" :key="r.slot" :class="r.state">
          <dt class="tl-k">{{ r.label }}</dt>
          <dd><span :title="r.name">{{ r.name }}</span><small v-if="r.note">{{ r.note }}</small></dd>
        </div>
      </dl>
      <template v-if="hurt.length">
        <h4 class="tl-k">Injuries</h4>
        <dl>
          <div v-for="i in hurt" :key="i.part" :style="{ '--tier': TIER_COLOURS[i.tier] }">
            <dt class="tl-k tier">Tier {{ i.tier }}</dt>
            <dd><span>{{ i.name }}</span><small>{{ i.when }}</small></dd>
          </div>
        </dl>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.gw { height: 100%; overflow: hidden auto; }
dl { margin: 0; }
dl > div { display: grid; grid-template-columns: 86px minmax(0, 1fr); align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--tl-line-soft); }
dt, dd { margin: 0; }
dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; font-size: 13px; font-weight: 600; color: var(--tl-strong); }
dd span { min-width: 0; overflow-wrap: anywhere; }
dd small { font-size: 11.5px; font-weight: 500; color: var(--tl-dim); }
.empty dd, .unknown dd, .lost dd { color: var(--tl-dim); font-weight: 500; }
.tier { color: var(--tier); }
h4 { margin: 16px 0 2px; color: var(--tl-strong); }
</style>
