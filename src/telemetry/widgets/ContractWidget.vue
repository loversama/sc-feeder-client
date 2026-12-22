<script setup lang="ts">
/** The contract you are tracking: the next step first, because that is what you look up mid-flight. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { etaText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { local, now } = useTelemetry();
const c = computed(() => local.value?.contract ?? null);
const left = computed(() => (c.value?.endsAt ? (c.value.endsAt - now.value) / 1000 : null));
</script>

<template>
  <TlPanel title="Contract" :tag="c && c.total > 1 ? `${c.done} of ${c.total}` : ''" :tone="left !== null && left < 300 ? 'warn' : 'acc'">
    <div v-if="c?.title" class="cw">
      <div class="main"><span v-if="c.from" class="tl-k">{{ c.from }}</span><b class="tl-v v-fact">{{ c.title }}</b><span v-if="c.step" class="step">{{ c.step }}</span></div>
      <div class="foot">
        <div class="who" />
        <div v-if="left !== null" class="time" :class="{ low: left < 300 }"><span class="tl-k">Time left</span><b class="tl-v">{{ etaText(left) }}</b></div>
      </div>
      <div v-if="c.total > 1" class="steps" aria-hidden="true"><i v-for="i in Math.min(c.total, 24)" :key="i" :class="{ on: i <= c.done }" /></div>
    </div>
    <div v-else-if="c" class="mid"><p class="tl-empty" title="The game sends a contract's details once: they show from the next step on">Details at the next step</p></div>
    <NeedsOwnGame v-else text="No contract tracked" />
  </TlPanel>
</template>

<style scoped>
.mid { height: 100%; display: grid; }
.cw { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto auto; gap: 8px; }
.main { display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow: hidden; }
.main .tl-v { white-space: normal; overflow-wrap: anywhere; }
.step { font-size: 12.5px; color: var(--tl-dim); overflow-wrap: anywhere; }
.foot { display: flex; justify-content: space-between; align-items: end; gap: 12px; }
.who { min-width: 0; }
.time { flex: none; display: flex; flex-direction: column; align-items: end; }
.time .tl-v { font-size: 18px; }
.time.low .tl-v { color: var(--tl-warn); }
.steps { display: flex; gap: 3px; }
.steps i { flex: 1; height: 5px; background: var(--tl-track); }
.steps i.on { background: var(--tl-acc); }
@container w (max-height: 96px) { .main .tl-k { display: none; } .step { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; } }
</style>
