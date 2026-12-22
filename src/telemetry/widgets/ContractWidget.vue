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
  <TlPanel title="Contract" :tag="c && c.total > 1 ? `${c.done} of ${c.total}` : ''" :tone="left !== null && left < 300 ? 'warn' : 'acc'" flush>
    <div v-if="c?.title" class="cw">
      <div class="top">
        <div class="main"><span v-if="c.from" class="tl-k">{{ c.from }}</span><b class="tl-v v-fact" :title="c.title">{{ c.title }}</b></div>
        <div v-if="left !== null" class="time" :class="{ low: left < 300 }"><span class="tl-k">Time left</span><b class="tl-v">{{ etaText(left) }}</b></div>
      </div>
      <span v-if="c.step" class="step" :title="c.step">{{ c.step }}</span>
      <div v-if="c.total > 1 && c.total <= 24" class="steps" aria-hidden="true"><i v-for="i in c.total" :key="i" :class="{ on: i <= c.done }" /></div>
    </div>
    <div v-else-if="c" class="mid"><p class="tl-empty" title="The game sends a contract's details once: they show from the next step on">Details at the next step</p></div>
    <div v-else class="mid"><NeedsOwnGame text="No contract tracked" /></div>
  </TlPanel>
</template>

<style scoped>
.mid { height: 100%; display: grid; }
.cw { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; gap: 6px; overflow: hidden; padding: 14px; }
@container w (max-width: 479px) { .cw { padding: 12px; } }
.top { flex: none; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.main .tl-v { white-space: normal; overflow-wrap: anywhere; }
.step { min-height: 0; font-size: 12.5px; color: var(--tl-text); overflow-wrap: anywhere; }
.time { flex: none; display: flex; flex-direction: column; align-items: end; }
.time .tl-v { font-size: 18px; }
.time.low .tl-v { color: var(--tl-warn); }
.steps { flex: none; display: flex; gap: 3px; }
.steps i { flex: 1; height: 7px; background: var(--tl-track); }
.steps i.on { background: var(--tl-strong); }
@container w (max-height: 138px) { .main .tl-k { display: none; } .step { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; } }
/* not high enough for a title of two lines: one, and the step under it whole */
@container w (max-height: 110px) {
  .cw { padding-block: 8px; }
  .main .tl-v { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .step { flex: none; line-height: 16px; }
  .time .tl-k { display: none; }
}
/* low: the title and the next step, a line each */
@container w (max-height: 74px) {
  .cw { justify-content: center; gap: 2px; padding-block: 0; }
  .top { align-items: center; }
  .main .tl-v, .step { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .main .tl-v { font-size: 13.5px; }
  .step { flex: none; line-height: 16px; }
  .time .tl-k, .steps { display: none; }
  .time .tl-v { font-size: 13.5px; }
}
/* one line high: title and step in one row, the time left at the end */
@container w (max-height: 40px) {
  .cw { flex-direction: row; align-items: center; justify-content: flex-start; gap: 10px; }
  .top { display: contents; }
  /* a long title gives way first: the step has at least half */
  .main { flex: 0 1 auto; max-width: 45%; }
  .step { flex: 1 1 0; min-width: 0; }
  .time { order: 1; }
}
</style>
