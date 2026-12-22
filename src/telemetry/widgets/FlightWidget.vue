<script setup lang="ts">
/**
 * Flight: one skeleton in every state (switch row, big reading, bars, cells), so switching moves nothing.
 * Coming in with the gear out the reading splits: speed and height above ground. During a jump the panel is the
 * trip itself. Readable from 260 x 170.
 */
import { computed, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import TlBar from '../parts/TlBar.vue';
import PlaceName from '../parts/PlaceName.vue';
import { flightCells, flightMode, heightText, modeTitle, quantumState, speedText } from './flight-format';
import { etaText, farText, lightText, tripText } from './local-format';
import { clockTime } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { ship, trend, local, trip, now, situation, own } = useTelemetry();
const s = computed(() => (ship.value?.flight ? ship.value : null));
const quantum = computed(() => local.value?.quantum ?? null);
// a jump is shown even when nothing else of the ship is known
const mode = computed(() => flightMode(s.value ?? { mode: '', landed: false }, trip.value?.stage ?? null, s.value ? situation.value : null));
const jumping = computed(() => mode.value === 'quantum' && !!trip.value);
const title = computed(() => modeTitle(mode.value, s.value));
/** No height, no split. */
const split = computed(() => mode.value === 'landing' && s.value?.altitude != null);

// a ship that is off sends no mode: the last one it said stays lit, else SCM
const last = ref('');
watch(() => [s.value?.vehicleKey, s.value?.mode] as const, ([key, m], before) => {
  if (key !== before?.[0]) last.value = '';
  if (m) last.value = m;
}, { immediate: true });
const master = computed(() => s.value?.mode || last.value || 'scm');
const other = computed(() => (master.value === 'scm' || master.value === 'navigation' ? '' : (s.value?.modeLabel ?? '')));

// the drive is only known from your own game; another player's page shows a state only when they share one
const state = computed(() => (trip.value || (own.value && local.value) ? quantumState(trip.value, quantum.value) : null));
const charging = computed(() => ['charging', 'ready', 'aligning'].includes(trip.value?.stage ?? ''));
const words = computed(() => (trip.value ? tripText(trip.value, quantum.value?.spool ?? 0, quantum.value?.calibration ?? 0) : null));
/** Where to (or where from, while charging), under the switch row. */
const route = computed(() => {
  const t = trip.value;
  if (!t || t.stage === 'none' || (!t.target && !(t.origin && charging.value))) return null;
  return { from: t.stage === 'interrupted' ? null : t.origin, to: t.target ? words.value!.to : '', id: t.target?.id, far: t.distance ? farText(t.distance).join(' ') : '' };
});

const speed = computed(() => speedText(s.value?.speed ?? null));
const height = computed(() => heightText(s.value?.altitude ?? null));
const line = computed(() => trend.value.slice(-180).map((t) => t[1]));
const cells = computed(() => (s.value ? flightCells(s.value, { split: split.value, ground: mode.value === 'landing' || s.value.landed }) : []));

const jump = computed(() => {
  const t = trip.value;
  if (!t || !jumping.value) return null;
  const [far, unit] = farText(t.distance);
  return {
    big: [
      ...(t.eta === null ? [] : [{ key: 'eta', name: 'Arriving in', value: etaText(t.eta), unit: '' }]),
      ...(t.distance === null ? [] : [{ key: 'far', name: 'Distance left', value: far, unit }]),
    ],
    cells: [
      ...(t.speed ? [{ key: 'speed', name: 'Speed', value: lightText(t.speed).replace(' c', ''), unit: 'c' }] : []),
      ...(t.eta === null ? [] : [{ key: 'at', name: 'At', value: clockTime(now.value + t.eta * 1000), unit: '' }]),
    ],
    way: t.progress,
    from: t.joined ? null : t.origin,
    to: t.target ? words.value!.to : '',
    spoken: words.value!.spoken,
  };
});
</script>

<template>
  <TlPanel title="Flight" :tag="title">
    <div v-if="jump" class="fw jump">
      <div v-if="jump.big.length" class="heroes" :class="{ two: jump.big.length > 1 }">
        <div v-for="b in jump.big" :key="b.key" class="hero" :data-cell="b.key">
          <span class="tl-k">{{ b.name }}</span>
          <b class="tl-v">{{ b.value }}<small v-if="b.unit"><span class="long">{{ b.unit }}</span><span class="short">{{ b.unit.replace('million', 'M') }}</span></small></b>
        </div>
      </div>
      <div class="course" role="img" :aria-label="jump.spoken">
        <div class="way" :class="{ unknown: jump.way === null }" :style="{ '--p': jump.way ?? 0 }"><i /><u v-if="jump.way !== null" /></div>
        <div class="ends">
          <span><PlaceName v-if="jump.from" :id="jump.from.id" :name="jump.from.name" /></span>
          <b :class="{ no: !jump.to }"><PlaceName v-if="jump.to && trip?.target" :id="trip.target.id" :name="jump.to" /><template v-else>Destination not known</template><i class="flag" /></b>
        </div>
      </div>
      <dl v-if="jump.cells.length" class="cells">
        <div v-for="c in jump.cells" :key="c.key" :data-cell="c.key"><dt class="tl-k">{{ c.name }}</dt><dd class="tl-v">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></dd></div>
      </dl>
    </div>
    <div v-else-if="s" class="fw" :class="{ charging }">
      <div class="modes">
        <span :class="{ on: master === 'scm' }" :aria-current="master === 'scm' || undefined">SCM</span>
        <span :class="{ on: master === 'navigation' }" :aria-current="master === 'navigation' || undefined">NAV</span>
        <span v-if="other" class="on">{{ other }}</span>
        <em v-if="state" :class="{ lit: state.lit, warn: trip?.stage === 'interrupted' }"><i />{{ state.word }}<q v-if="state.hint">{{ state.hint }}</q></em>
      </div>
      <div v-if="route" class="route">
        <b><i class="flag" /><PlaceName v-if="route.id && route.to" :id="route.id" :name="route.to" /><template v-else>{{ route.to || 'No destination' }}</template></b>
        <span v-if="route.from" class="from">from <PlaceName :id="route.from.id" :name="route.from.name" /></span>
        <span class="far">{{ route.far }}</span>
      </div>
      <div class="heroes" :class="{ split }">
        <div class="hero" data-cell="speed">
          <TlSpark class="bg" :points="line" />
          <span class="tl-k">Speed</span>
          <b class="tl-v">{{ speed[0] }}<small>{{ speed[1] }}</small></b>
        </div>
        <div class="hero ground" data-cell="ground" :aria-hidden="!split">
          <span class="tl-k">Above ground</span>
          <b class="tl-v">{{ height[0] }}<small>{{ height[1] }}</small></b>
        </div>
      </div>
      <div v-if="charging && quantum" class="bars drive">
        <div class="g"><span>Spool</span><TlBar :pct="quantum.spool" /><b>{{ Math.round(quantum.spool) }}%</b></div>
        <div class="g"><span>Calibration</span><TlBar :pct="quantum.calibration" /><b>{{ Math.round(quantum.calibration) }}%</b></div>
      </div>
      <div class="bars flying">
        <div class="g"><span>G-force</span><TlBar :pct="s.g !== null && s.gPeak ? (100 * s.g) / s.gPeak : null" /><b>{{ s.g === null ? '—' : `${s.g.toFixed(1)} g` }}</b></div>
        <div class="g"><span>{{ s.boosting ? 'Boosting' : 'Boost' }}</span><TlBar :pct="s.boost" :tone="s.boost !== null && s.boost < 10 ? 'warn' : ''" /><b>{{ s.boost === null ? '—' : `${s.boost}%` }}</b></div>
      </div>
      <dl class="cells">
        <div v-for="c in cells" :key="c.key" :data-cell="c.key"><dt class="tl-k">{{ c.name }}</dt><dd class="tl-v" :class="{ unknown: c.value === '—' }">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></dd></div>
      </dl>
    </div>
    <div v-else class="none"><p class="tl-empty">{{ own ? 'Speed, altitude and heading show here once you are at the controls of a ship.' : 'No flight data right now.' }}</p></div>
  </TlPanel>
</template>

<style scoped>
.none { height: 100%; display: grid; }
dl, dd { margin: 0; }
.fw { height: 100%; display: flex; flex-direction: column; gap: clamp(6px, 3cqh, 14px); }

.modes { display: flex; gap: 1px; flex: none; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.modes > * { background: var(--tl-panel); padding: 6px 14px; font-size: 12px; font-weight: 800; letter-spacing: 0.16em; color: var(--tl-faint); text-transform: uppercase; }
.modes .on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
.modes em { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; font-style: normal; font-size: 10px; letter-spacing: 0.14em; white-space: nowrap; overflow: hidden; }
.modes em i { flex: none; width: 6px; height: 6px; background: var(--tl-track); }
.modes em.lit { color: var(--tl-acc-hi); }
.modes em.lit i { background: var(--tl-acc); }
.modes em.warn { color: var(--tl-warn); }
.modes em.warn i { background: var(--tl-warn); }
.modes q { quotes: none; margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; text-transform: none; letter-spacing: 0; font-size: 12.5px; font-weight: 600; color: var(--tl-text); }

.route { display: flex; align-items: center; gap: 10px; margin-top: -4px; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.route b { display: flex; align-items: center; gap: 7px; min-width: 0; color: var(--tl-strong); }
.route .from { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.route .far { margin-left: auto; }
.flag { flex: none; width: 9px; height: 11px; background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, 70% 32%, 100% 64%, 18% 64%, 18% 100%, 0 100%); }

/* one reading, or two halves: the second grows in without moving anything else */
.heroes { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 0fr); border-bottom: 1px solid var(--tl-line-soft); transition: grid-template-columns 0.2s ease; }
.heroes.split, .heroes.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.hero { position: relative; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
.hero > * { position: relative; }
.hero .bg { position: absolute; inset: 0 0 0 auto; width: 66%; height: 100%; opacity: 0.6; }
.hero .tl-v { font-size: clamp(30px, min(24cqh, 16cqw), 72px); line-height: 1; letter-spacing: -0.02em; }
.hero .tl-v small { font-size: max(11px, 0.3em); letter-spacing: 0; }
.ground { visibility: hidden; opacity: 0; transition: opacity 0.2s ease, visibility 0.2s; }
.split .ground, .two .hero + .hero { border-left: 1px solid var(--tl-line-soft); padding-left: clamp(8px, 3cqw, 22px); }
.split .ground { visibility: visible; opacity: 1; }
.split .hero .tl-v, .two .hero .tl-v { font-size: clamp(24px, min(24cqh, 11cqw), 72px); }
.split .bg { width: 45%; }
.jump .heroes { border: 0; }
.short { display: none; }

.bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 22px; }
.g { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(36px, auto); gap: 8px; align-items: center; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.g b { text-align: right; color: var(--tl-strong); }

.course { display: flex; flex-direction: column; gap: 4px; }
.way { position: relative; height: 18px; margin: 0 7px; }
.way::before { content: ''; position: absolute; inset: 7px 0 auto; height: 4px; background: var(--tl-track); }
.way.unknown::before { background: repeating-linear-gradient(90deg, var(--tl-line) 0 6px, transparent 6px 12px); }
.way i { position: absolute; left: 0; right: 0; top: 7px; height: 4px; background: var(--tl-acc); transform-origin: left; transform: scaleX(var(--p)); }
.way u { position: absolute; left: calc(100% * var(--p)); top: 2px; width: 14px; height: 14px; margin-left: -7px; border: 3px solid var(--tl-acc); border-radius: 50%; background: var(--tl-strong); }
.ends { display: flex; justify-content: space-between; gap: 10px; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.ends > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ends b { flex: none; max-width: 100%; display: flex; align-items: center; gap: 6px; color: var(--tl-strong); }
.ends b.no { font-weight: 400; color: var(--tl-faint); }

.cells { flex: none; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.cells > div { min-width: 0; padding: clamp(4px, 1.6cqh, 8px) 11px; overflow: hidden; background: var(--tl-panel); }
.cells dd { margin-top: 2px; font-size: 21px; overflow: hidden; text-overflow: ellipsis; }
.cells dd small { font-size: 11px; margin-left: 0.2em; }
.cells dd.unknown { color: var(--tl-faint); }

@container w (max-width: 479px) {
  .cells > div { padding-inline: 7px; }
  .cells dt { letter-spacing: 0.06em; }
  .cells dd { font-size: 19px; }
  .bars { gap: 4px 14px; }
  .g { font-size: 11.5px; gap: 6px; }
  .modes > * { padding-inline: 10px; }
  .long { display: none; }
  .short { display: inline; }
}
@container w (max-width: 439px) { .modes q, .route .from { display: none; } .split .bg { display: none; } }
@container w (max-width: 340px) {
  .cells > div { padding-inline: 5px; }
  .cells dt { font-size: 9px; letter-spacing: 0; }
  .cells dd { font-size: 14px; }
  .cells > div:nth-child(n + 5) { display: none; }
  .bars { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .modes > * { padding: 4px 8px; font-size: 10.5px; letter-spacing: 0.08em; }
}
/* low: the spool bars first, then G-force and Boost give way; the big numbers never */
@container w (max-height: 339px) { .charging .flying { display: none; } }
@container w (max-height: 229px) { .route, .bars { display: none; } .fw { gap: 6px; } }
@container w (max-height: 169px) {
  .modes { display: none; }
  .cells > div { padding-block: 2px; }
  .cells dd { font-size: 14px; }
  .heroes:not(.split) .hero .tl-k { display: none; }
  .split .hero .tl-v { font-size: clamp(18px, 8cqw, 40px); }
  .jump .hero .tl-v { font-size: clamp(20px, 11cqw, 34px); }
}
/* low and wide: a jump's four readings in one row, the line under them */
@container w (max-height: 169px) and (min-width: 480px) {
  .jump { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: space-between; gap: 6px 12px; }
  .jump .heroes { display: contents; }
  .jump .hero { border: 0; padding: 0; }
  .jump .cells { grid-column: 3 / 5; grid-row: 1; background: none; border: 0; }
  .jump .cells > div { padding: 0; }
  .jump .hero .tl-v, .jump .cells dd { font-size: 24px; line-height: 1.1; }
  .jump .course { grid-column: 1 / -1; }
}
/* low and wide: the reading left, the cells right of it */
@container w (max-height: 169px) and (min-width: 480px) {
  .fw:not(.jump) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); align-items: center; }
  .fw:not(.jump) .heroes { height: 100%; border: 0; }
}
@container w (max-height: 89px) { .fw:not(.jump) .cells { display: none; } }
</style>
