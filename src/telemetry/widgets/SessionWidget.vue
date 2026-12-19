<script setup lang="ts">
/** Counts from this session's timeline. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { clockTime, sessionStats } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { events } = useTelemetry();
const stats = computed(() => sessionStats(events.value));
</script>

<template>
  <TlPanel title="Session" :tag="stats.since ? `since ${clockTime(stats.since)}` : ''">
    <div class="sg">
      <div v-for="c in stats.counts" :key="c.label" :class="{ zero: !c.value }">
        <b class="tl-v" :class="c.value && c.tone !== 'acc' ? c.tone : ''">{{ c.value }}</b><span>{{ c.label }}</span>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.sg { height: 100%; overflow-y: auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: minmax(44px, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.sg > div { display: flex; flex-direction: column; justify-content: center; padding: 4px 12px; background: var(--tl-panel); min-width: 0; }
.sg .tl-v { font-size: clamp(18px, 11cqh, 32px); line-height: 1.1; }
.sg span { font-size: 12px; color: var(--tl-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zero .tl-v { color: var(--tl-faint); }
@container w (min-aspect-ratio: 5/1) and (min-width: 820px) { .sg { grid-template-columns: repeat(8, minmax(0, 1fr)); } }
@container w (max-width: 430px) { .sg { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
