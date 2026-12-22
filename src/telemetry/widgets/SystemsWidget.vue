<script setup lang="ts">
/**
 * The ship's ten warning lights, always in the same places: icon, short name, full name and state, as far as the
 * box has room. The header says the most urgent thing in words.
 * Readable from 210 x 100 (icon and short name), with states from 90 px high, with full names from 400 x 130.
 */
import { computed, shallowRef, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { headline, lampRows } from '../../../shared/telemetry/systems';
import { stepSituation, type SituationState } from '../../../shared/telemetry/situation';
import { useTelemetry } from '../useTelemetry';

const { ship, now } = useTelemetry();
// What is wrong needs a memory ("shield down" is a shield that was up), so every reading is fed in, on a clock
// that only goes forward (a frame's stamp can be older than the page's last tick, which would wipe the memory).
const state = shallowRef<SituationState | null>(null);
watch([ship, now], () => (state.value = ship.value ? stepSituation(state.value, { at: performance.now(), ship: ship.value, trip: null }) : null), { immediate: true });

const lamps = computed(() => lampRows(ship.value));
const head = computed(() => headline(lamps.value, state.value?.problems ?? []));
const tone = computed(() => (head.value?.level === 'bad' ? 'bad' : head.value?.level === 'warn' ? 'warn' : 'acc'));
</script>

<template>
  <TlPanel title="Warning lights" :tag="head?.text ?? ''" :tone="tone">
    <ul v-if="ship" class="lamps">
      <li v-for="l in lamps" :key="l.key" class="lamp" :class="[l.level, { blink: l.blink }]" :data-lamp="l.key" :title="`${l.name}: ${l.word}`" :aria-label="`${l.name}: ${l.level === 'unknown' ? 'not known' : l.word}`">
        <span class="id"><svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="l.icon" /></svg><b>{{ l.short }}</b></span>
        <span class="name">{{ l.name }}</span><em>{{ l.word }}</em>
      </li>
    </ul>
    <div v-else class="none"><p class="tl-empty">The ship's warning lights show here in flight.</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.lamps { height: 100%; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 4px; }
.lamp { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--tl-line-soft); color: var(--tl-faint); }
.id { display: flex; align-items: center; gap: 0.35em; font-size: clamp(10px, min(13cqh, 3.3cqw), 20px); line-height: 1.1; }
.id .tl-ic { width: 1.15em; height: 1.15em; }
.lamp b { font-weight: 800; letter-spacing: 0.04em; }
.lamp em { font-style: normal; font-size: 10.5px; line-height: 1.1; font-weight: 600; opacity: 0.9; }
.lamp .name { display: none; font-size: 11px; line-height: 1.1; font-weight: 600; white-space: nowrap; }
.lamp.nominal { color: var(--tl-acc-hi); border-color: color-mix(in srgb, var(--tl-acc) 42%, transparent); }
.lamp.warn { color: var(--tl-on-warn); background: var(--tl-warn); border-color: var(--tl-warn); }
.lamp.bad { color: var(--tl-on-bad); background: var(--tl-bad); border-color: var(--tl-bad); }
/* not known looks different from off */
.lamp.unknown { border-style: dashed; border-color: var(--tl-line); }
/* Eight blinks, then steady: an endless one redraws the window at the monitor's full rate. */
.lamp.blink { animation: tl-blink 1s steps(2, start) 8; }
@keyframes tl-blink { 50% { opacity: 0.35; } }
@container w (max-height: 88px) { .lamp em { display: none; } }
@container w (min-width: 400px) and (min-height: 130px) { .lamp .name { display: block; } }
/* very small: only icon and short name, one over the other */
@container w (max-width: 299px) {
  .lamps { gap: 2px; }
  .id { flex-direction: column; gap: 0; font-size: clamp(9px, min(13cqh, 4.6cqw), 13px); line-height: 1; }
  .lamp b { letter-spacing: 0; }
}
@container w (max-aspect-ratio: 4/5) { .lamps { grid-template-columns: repeat(2, minmax(0, 1fr)); } .id { flex-direction: row; } }
@container w (max-height: 60px) and (min-width: 420px) { .lamps { grid-template-columns: repeat(10, minmax(0, 1fr)); } }
</style>
