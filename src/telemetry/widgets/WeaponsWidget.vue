<script setup lang="ts">
/** Weapon groups and countermeasures. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { useTelemetry } from '../useTelemetry';

const { ship } = useTelemetry();
const STATE = { ready: ['on', 'Ready'], powered: ['armed', 'Powered'], off: ['off', 'No power'] } as const;
const tag = computed(() => (ship.value?.gimbalsLocked == null ? (ship.value?.preset ?? '') : ship.value.gimbalsLocked ? 'Gimbals locked' : 'Gimbals free'));
</script>

<template>
  <TlPanel title="Weapons" :tag="tag">
    <div v-if="ship && (ship.weapons.length || ship.cms.length)" class="ww">
      <div class="guns">
        <div v-for="g in ship.weapons" :key="g.name + g.state" class="gun" :class="STATE[g.state][0]"><b class="tl-v">{{ g.count }}<small>×</small></b><span :title="g.name">{{ g.name }}</span><em>{{ STATE[g.state][1] }}</em></div>
        <p v-if="!ship.weapons.length" class="tl-empty">No weapons reported yet.</p>
      </div>
      <div v-if="ship.cms.length" class="cms">
        <div v-for="c in ship.cms" :key="c.label" class="cm">
          <span class="tl-k">{{ c.label }}</span><b class="tl-v" :class="{ bad: c.amount === 0, warn: c.amount > 0 && c.amount <= 5 }">{{ c.amount || 'Empty' }}</b>
        </div>
      </div>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ ship ? 'This ship reports no weapons.' : 'Weapons and countermeasures show here in a ship.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.ww { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: 8px; }
.guns { min-height: 0; overflow-y: auto; display: grid; grid-auto-rows: minmax(30px, 1fr); gap: 6px; }
.gun { --c: var(--tl-acc); container-type: size; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; max-height: 132px; padding: 0 12px; border-left: 3px solid var(--c); background: linear-gradient(90deg, color-mix(in srgb, var(--c) 13%, transparent), transparent 75%); }
.gun.armed { background: none; border-left-style: dashed; }
.gun.off { --c: var(--tl-faint); }
.gun .tl-v { font-size: clamp(15px, 44cqh, 44px); line-height: 1; }
.gun span { font-size: clamp(12.5px, 20cqh, 17px); font-weight: 600; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; }
.gun em { font-style: normal; font-size: 12px; font-weight: 600; color: var(--tl-acc-hi); }
/* narrow tile: the solid bar already says it is ready */
@container (max-width: 250px) { .gun em { display: none; } .gun span { font-size: 13px; line-height: 1.2; -webkit-line-clamp: 3; } }
.gun.off em, .gun.off span { color: var(--tl-dim); }
.cms { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; padding: 1px; }
.cm { display: flex; flex-direction: column; padding: 4px 10px; box-shadow: 0 0 0 1px var(--tl-line-soft); }
.cm .tl-v { font-size: clamp(16px, 14cqh, 34px); line-height: 1.1; }
@container w (min-aspect-ratio: 5/2) {
  .ww { grid-template-rows: minmax(0, 1fr); grid-template-columns: minmax(0, 1fr) auto; }
  .cms { grid-auto-columns: 92px; }
  .cm { justify-content: center; }
}
/* Little width: the name needs it more than the two counters. */
@container w (max-width: 420px) { .cms { grid-auto-columns: 62px; } .cm { padding-inline: 7px; } .gun { gap: 8px; padding: 0 6px 0 9px; } .gun .tl-v { font-size: clamp(15px, 34cqh, 26px); } }
@container w (max-width: 420px) and (max-aspect-ratio: 5/2) { .cms { grid-auto-columns: minmax(0, 1fr); } }
</style>
