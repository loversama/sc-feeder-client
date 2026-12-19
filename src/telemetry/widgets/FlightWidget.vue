<script setup lang="ts">
/** Speed first, then altitude, heading, g and climb, with the flight mode on top. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import TripLine from '../parts/TripLine.vue';
import { fmt } from '../../../shared/telemetry/live-model';
import { lightText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { ship, trend, local, now } = useTelemetry();
const trip = computed(() => local.value?.trip ?? null);
/** In NAV the mode area turns into the trip. */
const showTrip = computed(() => !!trip.value && trip.value.stage !== 'none');
/** The game reports 0 m/s during a quantum jump; the trip has the real speed. */
const jumping = computed(() => trip.value?.stage === 'travelling');
const speed = computed(() => (ship.value?.speed == null ? null : Math.abs(ship.value.speed) < 0.5 ? 0 : ship.value.speed));
/** Quantum speeds run to eight figures: switch to km/s. */
const speedText = computed(() => (jumping.value ? (trip.value!.speed ? [lightText(trip.value!.speed).replace(' c', ''), 'c'] : ['—', '']) : speed.value === null ? ['—', ''] : speed.value >= 10_000 ? [fmt(speed.value / 1000), 'km/s'] : [fmt(speed.value), 'm/s']));
/** Always the same four, so nothing jumps when the game drops a reading (no altitude in deep space). */
const cells = computed(() => {
  const got = new Map((ship.value?.readouts ?? []).map((r) => [r.label, r]));
  return ['Altitude', 'Heading', 'G-force', 'Climb'].map((label) => {
    const r = got.get(label) ?? (label === 'Climb' ? { label, value: '0', unit: 'm/s' } : { label, value: '—', unit: '' });
    return r.value === '-0' ? { ...r, value: '0' } : r;
  });
});
const gear = computed(() => {
  const s = ship.value;
  if (!s?.flight) return [];
  return [
    { k: 'Gear', v: s.gear || '—', on: s.gear === 'deployed' },
    ...(s.vtol ? [{ k: 'VTOL', v: s.vtol, on: s.vtol === 'deployed' }] : []),
  ];
});
const points = computed(() => trend.value.slice(-180).map((t) => t[1]));
</script>

<template>
  <TlPanel title="Flight" :tag="jumping ? 'In quantum' : (ship?.flight?.label ?? '')">
    <div v-if="ship?.flight" class="fw">
      <div class="top" :class="{ trip: showTrip }">
        <div v-if="ship.mode" class="modes" role="img" :aria-label="`Master mode ${ship.modeLabel}`">
          <span class="scm" :class="{ on: ship.mode === 'scm' }">SCM</span>
          <span :class="{ on: ship.mode === 'navigation' }">NAV</span>
          <span v-if="ship.mode !== 'scm' && ship.mode !== 'navigation'" class="on">{{ ship.modeLabel }}</span>
        </div>
        <Transition name="swap" mode="out-in">
          <TripLine v-if="showTrip && trip" class="line" :trip="trip" :now="now" :spool="local?.quantum?.spool ?? 0" :calibration="local?.quantum?.calibration ?? 0" />
          <div v-else class="gears"><div v-for="g in gear" :key="g.k" class="gear" :class="{ on: g.on }"><i /><span>{{ g.k }}</span> {{ g.v }}</div></div>
        </Transition>
      </div>
      <div class="hero">
        <TlSpark class="bg" :points="points" />
        <div class="spd"><span class="tl-k">Speed</span><b class="tl-v">{{ speedText[0] }}<small>{{ speedText[1] }}</small></b></div>
      </div>
      <div class="cells">
        <div v-for="c in cells" :key="c.label" class="c">
          <span class="tl-k">{{ c.label }}</span>
          <b class="tl-v">{{ c.value }}<small>{{ c.unit }}</small></b>
        </div>
      </div>
    </div>
    <div v-else class="none"><p class="tl-empty">Speed, altitude and heading show here once you are at the controls of a ship.</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.fw { height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 10px; }
.top { height: 38px; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 16px; align-items: center; min-width: 0; }
.gears { display: flex; gap: 14px; min-width: 0; overflow: hidden; }
/* Same height either way: switching modes moves nothing else. */
.swap-enter-active, .swap-leave-active { transition: opacity 0.16s ease; }
.swap-enter-from, .swap-leave-to { opacity: 0; }
.modes { display: flex; gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.modes span { padding: 3px 13px; background: var(--tl-panel); font-size: 12px; font-weight: 800; letter-spacing: 0.12em; color: var(--tl-faint); }
.modes span.on { color: var(--tl-on-acc); background: var(--tl-acc); }
.gear { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.gear span { color: var(--tl-faint); }
.gear i { width: 7px; height: 7px; box-shadow: inset 0 0 0 1.5px var(--tl-faint); }
.gear.on { color: var(--tl-strong); }
.gear.on i { background: var(--tl-acc); box-shadow: none; }
.hero { position: relative; min-height: 0; display: flex; align-items: center; border-bottom: 1px solid var(--tl-line-soft); }
.bg { position: absolute; inset: 0; opacity: 0.55; }
.spd { position: relative; line-height: 1; }
.spd .tl-v { display: block; margin-top: 2px; font-size: clamp(26px, min(26cqh, 17cqw), 120px); letter-spacing: -0.02em; line-height: 1; text-shadow: 0 0 12px var(--tl-panel), 0 0 4px var(--tl-panel); }
.spd small { font-size: max(12px, 0.28em); letter-spacing: 0; }
.cells { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.c { display: flex; flex-direction: column; gap: 1px; padding: clamp(4px, 2cqh, 12px) clamp(6px, 2cqw, 14px); background: var(--tl-panel); min-width: 0; }
.c .tl-v { font-size: clamp(16px, min(9cqh, 5.6cqw), 38px); line-height: 1.1; }

@container w (max-width: 400px) {
  .trip .scm { display: none; }
  .top { gap: 12px; }
  .cells { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .c { padding: 3px 8px; }
  .c .tl-v { font-size: clamp(15px, 7cqw, 24px); }
}
/* wide and low: speed beside the cells */
@container w (max-height: 170px) and (min-width: 420px) {
  .fw { grid-template-columns: minmax(0, 1fr) minmax(0, 2.3fr); grid-template-rows: auto minmax(0, 1fr); }
  .top { grid-column: 1 / -1; }
  .hero { border: 0; }
  .spd .tl-v { font-size: clamp(26px, 34cqh, 60px); }
  .cells { align-self: stretch; }
  .c { justify-content: center; padding-inline: 8px; }
  .c .tl-k { letter-spacing: 0.04em; }
}
@container w (max-height: 130px) { .top:not(.trip) { display: none; } .fw:not(:has(.trip)) { grid-template-rows: minmax(0, 1fr); } .fw:has(.trip) { gap: 4px; } .fw:has(.trip) .tl-k { display: none; } }
</style>
