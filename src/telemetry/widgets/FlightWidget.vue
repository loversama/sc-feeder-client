<script setup lang="ts">
/**
 * Flight: one panel, one size, four contents (SCM, NAV, quantum jump, landing: speed and height side by side). The big reading, the cells and the
 * assists keep their places.
 * During a jump the panel is the quantum trip itself (four readings and the line), readable from 260 x 170. Readable from 260 x 170 (cells beside the reading from 600 wide when low); the second row of cells from a box 230 px high, assists from 290.
 */
import { computed, shallowRef, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import TlBar from '../parts/TlBar.vue';
import TripLine from '../parts/TripLine.vue';
import { assistName, flightCells, flightMode, heightText, modeTitle, speedText, stepFuel, type FuelState } from './flight-format';
import { farText, tripText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { ship, trend, local, trip, now, situation, own } = useTelemetry();
const s = computed(() => (ship.value?.flight ? ship.value : null));
const quantum = computed(() => local.value?.quantum ?? null);
// a jump is shown even when nothing else of the ship is known
const mode = computed(() => flightMode(s.value ?? { mode: '', landed: false }, trip.value?.stage ?? null, s.value ? situation.value : null));
const title = computed(() => (s.value || mode.value === 'quantum' ? modeTitle(mode.value, s.value ?? { mode: '', modeLabel: '' }, trip.value?.stage ?? null) : ''));

const fuel = shallowRef<FuelState | null>(null);
watch([ship, () => trip.value?.stage], () => (fuel.value = ship.value ? stepFuel(fuel.value, { stage: trip.value?.stage ?? null, joined: !!trip.value?.joined, qt: ship.value.qt }) : null), { immediate: true });

const cells = computed(() => (s.value ? flightCells(mode.value, s.value, fuel.value?.from ?? null) : []));
const speed = computed(() => speedText(s.value?.speed ?? null));
const height = computed(() => heightText(s.value?.altitude ?? null));
const column = (i: 1 | 6) => trend.value.slice(-180).map((t) => t[i]);
const line = computed(() => (mode.value === 'quantum' ? [] : column(1)));
const heights = computed(() => (mode.value === 'landing' ? column(6) : []));
const text = computed(() => (trip.value ? tripText(trip.value, quantum.value?.spool ?? 0, quantum.value?.calibration ?? 0) : null));
const far = computed(() => farText(trip.value?.distance ?? null).join(' '));
const plan = computed(() => mode.value === 'nav' && !!quantum.value && !!text.value?.title);
</script>

<template>
  <TlPanel title="Flight" :tag="title" :tone="mode === 'quantum' && trip?.stage === 'interrupted' ? 'warn' : 'acc'">
    <div v-if="s || mode === 'quantum'" class="fw" :class="mode">
      <Transition name="swap" mode="out-in">
        <div v-if="mode === 'quantum' && trip" key="quantum" class="top jump">
          <TripLine big all :trip="trip" :now="now" :spool="0" :calibration="0" />
        </div>
        <div v-else-if="s" :key="mode" class="top" :class="{ plan, split: mode === 'landing' }">
          <div class="big">
            <TlSpark class="bg" :points="line" />
            <span class="tl-k">Speed</span>
            <b class="tl-v">{{ speed[0] }}<small>{{ speed[1] }}</small></b>
          </div>
          <div v-if="mode === 'landing'" class="big ground">
            <TlSpark class="bg" :points="heights" />
            <span class="tl-k">Above ground</span>
            <b class="tl-v">{{ height[0] }}<small>{{ height[1] }}</small></b>
          </div>
          <div v-if="plan && trip && text && quantum" class="drive">
            <b class="say">{{ text.title }}</b>
            <span v-if="trip.target" class="dest"><span>{{ trip.target.name }}</span><b v-if="trip.distance !== null">{{ far }}</b></span>
            <div class="g"><span>Spool</span><TlBar :pct="quantum.spool" /><b>{{ Math.round(quantum.spool) }}%</b></div>
            <div class="g"><span>Calibration</span><TlBar :pct="quantum.calibration" /><b>{{ Math.round(quantum.calibration) }}%</b></div>
          </div>
          <div v-else-if="mode === 'scm'" class="two">
            <div class="g"><span>G-force</span><TlBar :pct="s.g !== null && s.gPeak ? (100 * s.g) / s.gPeak : null" /><b>{{ s.g === null ? '—' : s.g.toFixed(1) }}</b></div>
            <div class="g"><span>{{ s.boosting ? 'Boosting' : 'Boost' }}</span><TlBar :pct="s.boost" :tone="s.boost !== null && s.boost < 10 ? 'warn' : ''" /><b>{{ s.boost === null ? '—' : `${s.boost}%` }}</b></div>
          </div>
        </div>
      </Transition>
      <dl v-if="cells.length" class="cells">
        <div v-for="c in cells" :key="c.key" :class="c.level" :data-cell="c.key">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="c.icon" /></svg><dt>{{ c.name }}</dt>
          <dd class="tl-v">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></dd>
        </div>
      </dl>
      <ul v-if="s?.ifcs.length" class="assists" aria-label="Flight assists">
        <li v-for="a in s!.ifcs" :key="a.label" :class="a.state" :title="`${a.label}: ${a.state === 'on' ? 'active' : a.state === 'armed' ? 'armed' : 'off'}`"><i /><span>{{ assistName(a.label) }}</span></li>
      </ul>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ own ? 'Speed, altitude and heading show here once you are at the controls of a ship.' : 'No flight data right now.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
dl, dd, ul { margin: 0; padding: 0; list-style: none; }
.fw { height: 100%; display: flex; flex-direction: column; gap: clamp(5px, 2.4cqh, 10px); }
/* Same height in every mode: switching moves nothing else. */
.swap-enter-active, .swap-leave-active { transition: opacity 0.16s ease; }
.swap-enter-from, .swap-leave-to { opacity: 0; }
.top { flex: 1; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: inherit; }
.big { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; border-bottom: 1px solid var(--tl-line-soft); }
.bg { position: absolute; inset: 0; opacity: 0.5; }
.big .tl-k, .big .tl-v { position: relative; }
.big .tl-v { font-size: clamp(28px, min(27cqh, 19cqw), 150px); line-height: 1; letter-spacing: -0.02em; text-shadow: 0 0 12px var(--tl-panel), 0 0 4px var(--tl-panel); }
.big small { font-size: max(12px, 0.28em); letter-spacing: 0; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.g { display: grid; grid-template-columns: 70px minmax(0, 1fr) 38px; gap: 8px; align-items: center; font-size: 12.5px; color: var(--tl-dim); }
.g b { text-align: right; color: var(--tl-text); font-variant-numeric: tabular-nums; }

.plan { grid-template: minmax(0, 1fr) / minmax(0, 1.1fr) minmax(0, 1fr); gap: 14px; }
.plan .big .tl-v { font-size: clamp(28px, min(27cqh, 12cqw), 104px); }
/* coming in: speed left, height right */
.split { grid-template: minmax(0, 1fr) / repeat(2, minmax(0, 1fr)); gap: 14px; }
.split .big .tl-v { font-size: clamp(24px, min(27cqh, 10cqw), 104px); white-space: nowrap; }
.drive { min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: clamp(3px, 2cqh, 9px); }
.say { font-size: clamp(14px, 6cqh, 22px); line-height: 1.15; color: var(--tl-strong); }
.dest { display: flex; gap: 8px; font-size: 13px; color: var(--tl-text); }
.dest span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dest b { margin-left: auto; white-space: nowrap; color: var(--tl-strong); }

.jump { min-width: 0; min-height: 0; }
.quantum .cells { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.quantum .assists { display: none; }
.cells { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.cells > div { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 0 6px; min-width: 0; padding: clamp(3px, 1.3cqh, 9px) clamp(6px, 1.8cqw, 12px); background: var(--tl-panel); }
.cells .tl-ic { width: 14px; height: 14px; color: var(--tl-dim); }
.cells dt { font-size: 11.5px; color: var(--tl-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cells dd { grid-column: 1 / -1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: clamp(15px, min(6.5cqh, 4.2cqw), 28px); line-height: 1.15; }
.cells .acc dd, .cells .acc .tl-ic { color: var(--tl-acc-hi); }
.cells .warn dd { color: var(--tl-warn); }
.cells .bad dd { color: var(--tl-bad); }
.assists { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 3px 6px; font-size: 11.5px; font-weight: 600; color: var(--tl-text); }
.assists li { display: flex; align-items: center; gap: 5px; min-width: 0; }
.assists span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.assists i { flex: none; width: 7px; height: 7px; background: var(--tl-acc); }
.assists .armed i { background: none; box-shadow: inset 0 0 0 1.5px var(--tl-acc); }
.assists .off { color: var(--tl-faint); }
.assists .off i { background: none; box-shadow: inset 0 0 0 1.5px var(--tl-faint); }

@container w (min-width: 600px) { .assists { font-size: 13px; } }
@container w (max-height: 289px) { .assists { display: none; } }
@container w (max-height: 229px) { .cells > div:nth-child(n + 5) { display: none; } }
@container w (max-width: 400px) {
  .cells .tl-ic { display: none; }
  .cells > div { display: block; padding-inline: 6px; }
  .cells small { font-size: 11px; }
  .assists { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .two { gap: 12px; }
  .g { grid-template-columns: 58px minmax(0, 1fr) 32px; gap: 5px; font-size: 11.5px; }
}
/* narrow: the drive under the speed, two cells a row when there is height for it */
@container w (max-width: 340px) {
  .cells { grid-template-columns: repeat(4, minmax(max-content, 1fr)); }
  .cells dt { font-size: 10.5px; letter-spacing: -0.02em; }
  .cells > div { padding-inline: 4px; }
  .cells dd { font-size: 13px; letter-spacing: -0.02em; }
  .cells small { margin-left: 1px; font-size: 10px; }
  .plan { grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); gap: 4px; }
  .two { grid-template-columns: minmax(0, 1fr); gap: 3px; }
}
@container w (max-width: 340px) and (max-height: 399px) { .assists { display: none; } }
@container w (max-width: 340px) and (min-height: 460px) { .cells { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cells dd { font-size: 16px; } .cells > div { padding-inline: 8px; } }
/* low and wide: the cells beside the big reading */
@container w (max-height: 169px) and (min-width: 570px) {
  .fw { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); gap: 14px; }
  .cells .tl-ic { display: none; }
  .two { display: none; }
  .big { border: 0; }
  .plan { grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); gap: 2px; }
  .plan .g, .plan .dest { display: none; }
  .cells { grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: stretch; }
  .cells > div { align-content: center; padding-inline: 7px; }
  .cells small { font-size: 10px; }
}
/* very low: only the reading itself */
/* during a jump the readings below come only with room to spare */
@container w (max-height: 249px) { .quantum .cells { display: none; } }
@container w (max-height: 169px) and (min-width: 570px) { .fw.quantum { display: flex; } }
@container w (max-height: 129px) and (max-width: 569px) { .two, .drive { display: none; } .plan { grid-template: minmax(0, 1fr) / minmax(0, 1fr); } }
</style>
