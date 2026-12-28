<script setup lang="ts">
/**
 * Flight: one skeleton in every state (switch row, big reading, bars, cells), so switching moves nothing.
 * Coming in with the gear out the reading splits: speed and height above ground. During a jump the panel is the
 * trip itself. Readable from 260 x 170.
 */
import { gaugesOf } from '../../../shared/themes/charts';
import { themeId } from '../parts/theme-id';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import SectionHead from '../parts/SectionHead.vue';
import TlSpark from '../parts/TlSpark.vue';
import TlBar from '../parts/TlBar.vue';
import PlaceName from '../parts/PlaceName.vue';
import LandingView from '../parts/LandingView.vue';
import { flies } from '../../../shared/telemetry/ship-side';
import { NO_HEIGHTS, QUIET_MS, stepHeights, STOOD_MS, standing } from './landing-view';
import ReadingIcon from '../parts/ReadingIcon.vue';
import { flightCells, flightMode, gearOut, heightText, modeTitle, quantumState, speedText } from './flight-format';
import { etaText, farText, lightText, tripText } from './local-format';
import { clockTime } from '../../../shared/telemetry/live-model';
import type { Trip } from '../../../shared/telemetry/trip';
import { useTelemetry } from '../useTelemetry';

/** `brief`: a part of somebody's panel: shorter words, and a section head where the Pilot page has a panel. */
const { brief } = defineProps<{ brief?: boolean }>();
const { heard, ship, highestG, trend, local, trip, now, own } = useTelemetry();
const s = computed(() => (ship.value?.flight ? ship.value : null));
const quantum = computed(() => local.value?.quantum ?? null);
// the second big reading comes and goes once the new gear state has held for a second, so a waver never flickers
const out = ref(!!s.value && gearOut(s.value));
let settle: ReturnType<typeof setTimeout> | undefined;
watch([() => s.value?.vehicleKey, () => !!s.value && gearOut(s.value)], ([key, o], [before]) => {
  clearTimeout(settle);
  if (key !== before) out.value = o;
  else if (o !== out.value) settle = setTimeout(() => (out.value = o), 1000);
});

// "interrupted" stands until the drive is used again or half a minute has passed; the game drops it after seconds
const cut = shallowRef<Trip | null>(null);
let forget: ReturnType<typeof setTimeout> | undefined;
const drop = () => {
  clearTimeout(forget);
  cut.value = null;
};
watch(() => trip.value?.stage, (stage) => {
  if (stage === 'interrupted') {
    drop();
    cut.value = trip.value;
    forget = setTimeout(drop, 30_000);
  } else if (stage && ['charging', 'ready', 'aligning', 'travelling', 'arrived'].includes(stage)) drop();
}, { immediate: true });
watch(() => s.value?.vehicleKey, (key, before) => key && before && key !== before && drop());
onBeforeUnmount(() => (clearTimeout(settle), clearTimeout(forget)));
// coming in to land ends it too: the split has the panel to itself
watch(out, (o) => o && drop());
const shown = computed(() => {
  const t = cut.value ?? trip.value;
  return out.value && t?.stage === 'interrupted' ? null : t;
});

// a jump is shown even when nothing else of the ship is known
const mode = computed(() => flightMode(s.value ?? { mode: '' }, trip.value?.stage ?? null, out.value));
const jumping = computed(() => mode.value === 'quantum' && !!trip.value);
const title = computed(() => modeTitle(mode.value, s.value));
const interrupted = computed(() => !jumping.value && shown.value?.stage === 'interrupted');
/** No height, no split. */
const split = computed(() => mode.value === 'landing' && s.value?.altitude != null);

/** On the ground for some seconds: only then is the height it stands at worth remembering. */
const stood = ref(false);
let standsStill: ReturnType<typeof setTimeout> | undefined;
watch([() => s.value?.vehicleKey, () => !!s.value?.landed], ([, down]) => {
  clearTimeout(standsStill);
  stood.value = false;
  if (down) standsStill = setTimeout(() => (stood.value = true), STOOD_MS);
}, { immediate: true });
onBeforeUnmount(() => clearTimeout(standsStill));

/** The heights of the last seconds, for a ship that sends no sink rate. */
const heights = shallowRef(NO_HEIGHTS);
watch([() => s.value?.vehicleKey, () => heard.value.at], ([key, at], [before]) => {
  const v = s.value;
  if (key !== before || !v || v.altitude === null || v.climb !== null || !at) heights.value = NO_HEIGHTS;
  if (v && v.altitude !== null && v.climb === null && at) heights.value = stepHeights(heights.value, [at, v.altitude, v.speed]);
});

/**
 * The landing display: with the gear out, and half a minute on after touchdown. Heights in it are under the gear.
 * Only for ships that fly: a ground vehicle or a hoverbike keeps the panel as it is.
 * Your own game only: another player's numbers arrive every few seconds, too late to land by.
 */
const landing = computed(() => {
  const v = s.value;
  if (brief || !own.value || !v || v.altitude === null || jumping.value || !v.gear || !flies(v.className)) return null;
  const rest = standing(v.className, v.landed && stood.value ? v.altitude : undefined) ?? (v.landed ? v.altitude : null);
  const samples = trend.value.slice(-90);
  // the app keeps the last values for a minute when the game goes silent: from the last frame on nothing is known
  const quiet = heard.value.silent > QUIET_MS;
  const end = Math.min(samples[samples.length - 1]?.[0] ?? 0, Math.round((heard.value.at || now.value) / 1000));
  const past = samples.flatMap((p): Array<[number, number]> => (p[6] === null || p[0] > end ? [] : [[end - p[0], Math.max(0, p[6] - (rest ?? 0))]]));
  if (v.landed ? !past.some(([ago, h]) => ago <= 30 && h > 3) : !split.value) return null;
  const worked = v.climb === null;
  const sink = v.climb === null ? heights.value.sink : -v.climb;
  return { height: v.landed ? 0 : Math.max(0, v.altitude - (rest ?? 0)), sink, worked, landed: v.landed, about: rest === null || worked, quiet: quiet && !v.landed, past, className: v.className };
});

// a ship that is off sends no mode: the last one it said stays lit, else SCM
const last = ref('');
watch([() => s.value?.vehicleKey, () => s.value?.mode], ([key, m], [before]) => {
  if (key !== before) last.value = '';
  if (m) last.value = m;
}, { immediate: true });
const master = computed(() => s.value?.mode || last.value || 'scm');
const other = computed(() => (master.value === 'scm' || master.value === 'navigation' ? '' : (s.value?.modeLabel ?? '')));

// the drive is only known from your own game; another player's page shows a state only when they share one
const state = computed(() => (shown.value || (own.value && local.value) ? quantumState(shown.value, quantum.value) : null));
const charging = computed(() => ['charging', 'ready', 'aligning'].includes(trip.value?.stage ?? ''));
const words = computed(() => (shown.value ? tripText(shown.value, quantum.value?.spool ?? 0, quantum.value?.calibration ?? 0) : null));
/** How the jump ended: a sentence and the line, stopped where it stopped. */
const ended = computed(() => {
  const t = shown.value;
  if (!t || (t.stage !== 'arrived' && t.stage !== 'interrupted')) return null;
  const text = t.stage === 'arrived' ? words.value!.title : t.distance ? `${farText(t.distance).join(' ')} short of the destination` : 'Jump interrupted';
  return { text, way: t.stage === 'arrived' ? 1 : t.progress };
});
const short = (unit: string) => unit.replace('million', 'M');
/** Where to and how far: at the right of the switch row, under it in a narrow box. */
const dest = computed(() => {
  const t = shown.value;
  if (!t?.target || t.stage === 'none' || ended.value) return null;
  const [far, unit] = farText(t.distance);
  return { to: words.value!.to, id: t.target.id, far: t.distance ? `${far} ${short(unit)}` : '' };
});
/** What to do: while the drive charges on a dim line under the switch row (with where from), else at its right. */
const from = computed(() => (charging.value && !ended.value ? (shown.value?.origin ?? null) : null));
// the percent stands on the bar already
const hint = computed(() => (ended.value || s.value?.landed ? '' : (state.value?.hint ?? '').replace(/^\d+%, (.)/, (_, c: string) => c.toUpperCase())));

/** The graph is never scaled to less, m/s: standing still is a flat line, not noise blown up. */
const SPEED_SCALE = 50;
/** A little air over the fastest, so that a steady speed doesn't run along the top. */
const scale = computed(() => Math.max(SPEED_SCALE, ...line.value.map((v) => (v ?? 0) * 1.25)));
const speed = computed(() => speedText(s.value?.speed ?? null));
const zeros = computed(() => (/^\d+$/.test(speed.value[0]) ? '0'.repeat(Math.max(0, (gaugesOf(themeId.value).digits ?? 0) - speed.value[0].length)) : ''));
const height = computed(() => heightText(landing.value?.height ?? s.value?.altitude ?? null));
// from the first speed there is, so little history still fills the width; none before there are ten seconds of it
const line = computed(() => {
  const all = trend.value.slice(-180);
  const t = all.slice(Math.max(0, all.findIndex((p) => p[1] !== null)));
  return t.length && t[0][1] !== null && t[t.length - 1][0] - t[0][0] >= 10 ? t.map((p) => p[1]) : [];
});
const gPct = (g: number) => Math.min(100, (Math.abs(g) / 9) * 100);
/** Marked on the g bar; not while the bar itself stands there. */
const highest = computed(() => (highestG.value !== null && highestG.value > Math.abs(s.value?.g ?? 0) + 0.1 ? highestG.value : null));
const cells = computed(() => (s.value ? flightCells(s.value, { split: split.value || !!landing.value }) : []));

const jump = computed(() => {
  const t = trip.value;
  if (!t || !jumping.value) return null;
  const [far, unit] = farText(t.distance);
  return {
    big: [
      ...(t.eta === null ? [] : [{ key: 'eta', name: 'Arriving in', value: etaText(t.eta), unit: '' }]),
      ...(t.distance === null ? [] : [{ key: 'far', name: brief ? 'Distance' : 'Distance left', value: far, unit: short(unit) }]),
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
  <component :is="brief ? SectionHead : TlPanel" title="Flight" :tag="title" :tone="interrupted ? 'warn' : 'acc'">
    <Transition name="swap" mode="out-in">
    <div v-if="jump" key="jump" class="fw jump">
      <div v-if="jump.big.length" class="heroes" :class="{ two: jump.big.length > 1 }">
        <div v-for="b in jump.big" :key="b.key" class="hero" :data-cell="b.key" :style="{ '--chars': b.value.length + b.unit.length * 0.5 }">
          <span class="tl-k"><ReadingIcon :kind="b.key" />{{ b.name }}</span>
          <b class="tl-v">{{ b.value }}<small v-if="b.unit">{{ b.unit }}</small></b>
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
        <div v-for="c in jump.cells" :key="c.key" :data-cell="c.key"><dt class="tl-k"><ReadingIcon :kind="c.key" />{{ c.name }}</dt><dd class="tl-v">{{ c.value }}<small v-if="c.unit">{{ c.unit }}</small></dd></div>
      </dl>
    </div>
    <div v-else-if="s" key="ship" class="fw" :class="{ charging }">
      <div class="modes">
        <span :class="{ on: master === 'scm' }" :aria-current="master === 'scm' || undefined">SCM</span>
        <span :class="{ on: master === 'navigation' }" :aria-current="master === 'navigation' || undefined">NAV</span>
        <span v-if="other" class="on">{{ other }}</span>
        <em v-if="state" :class="{ lit: state.lit, warn: interrupted }" :title="hint || undefined"><i />{{ interrupted ? 'Jump interrupted' : state.word }}<q v-if="hint && !charging && !dest">{{ hint }}</q></em>
        <b v-if="dest" class="dest"><PlaceName v-if="dest.to" :id="dest.id" :name="dest.to" /><template v-if="dest.to && dest.far"> · </template>{{ dest.far }}</b>
      </div>
      <div v-if="ended" class="ended" :class="{ warn: interrupted }">
        <b :title="ended.text"><i class="flag" />{{ ended.text }}</b>
        <div class="way" :class="{ unknown: ended.way === null }" :style="{ '--p': ended.way ?? 0 }"><i /><u v-if="ended.way !== null" /></div>
      </div>
      <div class="main">
      <p v-if="(charging && (hint || from)) || dest" class="sub" :data-idle="!charging || undefined" :class="{ to: dest }" :title="[from ? `from ${from.name}` : '', hint].filter(Boolean).join(' · ')">
        <span class="h"><template v-if="from">from <PlaceName :id="from.id" :name="from.name" /><template v-if="hint"> · </template></template>{{ hint }}</span>
        <span v-if="dest" class="d"><PlaceName v-if="dest.to" :id="dest.id" :name="dest.to" /><template v-if="dest.to && dest.far"> · </template>{{ dest.far }}</span>
      </p>
      <div class="heroes" :class="{ split: split || landing, land: landing }">
        <div class="hero" data-cell="speed">
          <TlSpark v-if="line.length && !landing" class="bg" marked :points="line" :max="scale" :at="trend[trend.length - 1]?.[0]" />
          <span class="tl-k"><ReadingIcon kind="speed" />Speed</span>
          <b class="tl-v" :data-zeros="zeros || undefined">{{ speed[0] }}<small>{{ speed[1] }}</small></b>
        </div>
        <div class="hero ground" data-cell="ground" :aria-hidden="!split && !landing">
          <template v-if="split || landing">
            <span class="tl-k"><ReadingIcon kind="alt" />{{ brief ? 'Height' : 'Above ground' }}</span>
            <b class="tl-v">{{ height[0] }}<small>{{ height[1] }}</small></b>
          </template>
        </div>
        <div v-if="landing" class="pic"><LandingView v-bind="landing" /></div>
      </div>
      </div>
      <div v-if="charging && quantum" class="bars drive">
        <div class="g"><span>Spool</span><TlBar :pct="quantum.spool" /><b>{{ Math.round(quantum.spool) }}%</b></div>
        <div class="g"><span>Calibration</span><TlBar :pct="quantum.calibration" /><b>{{ Math.round(quantum.calibration) }}%</b></div>
      </div>
      <div class="bars flying">
        <div class="g"><span><ReadingIcon kind="g" />G-force</span><div class="gb" :title="highest === null ? undefined : `Highest since you got in: ${highest.toFixed(1)} g`"><TlBar :pct="s.g === null ? null : gPct(s.g)" /><u v-if="highest !== null" class="high" :style="{ left: `${gPct(highest)}%` }" /></div><b>{{ s.g === null ? '—' : s.g.toFixed(1) }}</b></div>
        <div class="g"><span><ReadingIcon kind="boost" />{{ s.boosting ? 'Boosting' : 'Boost' }}</span><TlBar :pct="s.boost" :tone="s.boost !== null && s.boost < 10 ? 'warn' : ''" /><b>{{ s.boost === null ? '—' : `${s.boost}%` }}</b></div>
      </div>
      <dl class="cells">
        <div v-for="c in cells" :key="c.key" :data-cell="c.key" :class="{ wide: c.wide }"><dt class="tl-k"><ReadingIcon :kind="c.key" />{{ c.name }}</dt><dd class="tl-v" :class="{ unknown: c.value === '—' }"><span v-if="c.word" class="word">{{ c.value }}</span><template v-else>{{ c.value }}</template><small v-if="c.unit">{{ c.unit }}</small></dd></div>
      </dl>
    </div>
    <div v-else key="none" class="none"><p class="tl-empty">{{ ship ? 'No flight readings in this seat' : 'No ship' }}</p></div>
    </Transition>
  </component>
</template>

<style scoped>
.none { height: 100%; display: grid; }
/* the jump takes the whole panel over as one */
.swap-enter-active, .swap-leave-active { transition: opacity 0.15s ease; }
.swap-enter-from, .swap-leave-to { opacity: 0; }
.ended { display: flex; flex-direction: column; gap: 2px; margin-top: -4px; min-width: 0; }
.ended b { display: flex; align-items: center; gap: 7px; min-width: 0; font-size: 12.5px; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ended.warn b { color: var(--tl-warn); }
.ended.warn .way i, .ended.warn .flag { background: var(--tl-warn); }
.ended.warn .way u { border-color: var(--tl-warn); }
dl, dd { margin: 0; }
.fw { --big: clamp(34px, min(24cqh, 15cqw), 72px); height: 100%; display: flex; flex-direction: column; gap: clamp(6px, 3cqh, 14px); }

.modes { display: flex; gap: 1px; flex: none; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.modes > * { background: var(--tl-panel); padding: 6px 14px; font-size: 12px; font-weight: 800; letter-spacing: 0.16em; color: var(--tl-faint); text-transform: uppercase; }
.modes .on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
.modes em { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; font-style: normal; font-size: 10px; letter-spacing: 0.14em; white-space: nowrap; overflow: hidden; }
.modes em i { flex: none; width: 6px; height: 6px; background: var(--tl-track); }
.modes em.lit { color: var(--tl-acc-hi); }
.modes em.lit i { background: var(--tl-acc); }
.modes em.warn { color: var(--tl-warn); }
.modes em.warn i { background: var(--tl-warn); }
.modes q { quotes: none; display: none; margin-left: auto; text-transform: none; letter-spacing: 0; font-size: 12.5px; font-weight: 400; color: var(--tl-dim); }
.modes .dest { flex: none; max-width: 55%; margin-left: -1px; overflow: hidden; text-overflow: ellipsis; text-transform: none; letter-spacing: 0; box-shadow: none; font-weight: 600; color: var(--tl-strong); }

/* the dim line lies over the top of the reading, so the speed never moves for it */
.main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sub { position: absolute; inset: -4px 0 auto; z-index: 1; margin: 0; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.sub span { display: block; overflow: hidden; text-overflow: ellipsis; }
.sub .d { display: none; color: var(--tl-strong); }
/* not charging, the line is only there for a narrow box to say where to */
.sub[data-idle] { display: none; }
/* the hint stands in the row only where it fits whole */
@container w (min-width: 600px) { .modes q { display: inline; } }
.sub + .heroes .bg { top: 16px; height: calc(100% - 16px); }

.flag { flex: none; width: 9px; height: 11px; background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, 70% 32%, 100% 64%, 18% 64%, 18% 100%, 0 100%); }

/* one reading, or two halves: the second grows in without moving anything else */
.heroes { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 0fr); border-bottom: 1px solid var(--tl-line-soft); transition: grid-template-columns 0.2s ease; }
.heroes.split, .heroes.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.hero { position: relative; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
.hero > * { position: relative; }
/* from just after the unit to the right edge */
.hero .bg { position: absolute; top: 0; bottom: 0; left: min(55%, calc(var(--big) * var(--spark-from, 2.7))); margin: auto 0; width: calc(100% - min(55%, calc(var(--big) * var(--spark-from, 2.7)))); height: 100%; max-height: 260px; opacity: 0.6; }
.heroes.split { --big: clamp(34px, min(24cqh, 11cqw), 72px); }
.heroes.two { --two: clamp(34px, min(24cqh, 11cqw), 72px); }
.heroes.split .hero .bg { width: calc(100% - min(55%, calc(var(--big) * var(--spark-from, 2.7))) - 16px); }
.hero .bg :deep(.area) { display: none; }
.hero [data-zeros]::before { content: attr(data-zeros); opacity: 0.3; }
/* one size in every state: switching never moves or resizes the speed */
.hero .tl-v { font-size: var(--big); line-height: 1; letter-spacing: -0.02em; }
.hero .tl-v small { font-size: max(11px, 0.3em); letter-spacing: 0; }
.ground { visibility: hidden; opacity: 0; transition: opacity 0.2s ease, visibility 0.2s; }
.split .ground, .two .hero + .hero { border-left: 1px solid var(--tl-line-soft); padding-left: clamp(8px, 3cqw, 22px); }
.split .ground { visibility: visible; opacity: 1; }
/* landing: the speed stays where it is, the height stands under it, the drawing has the graph's place */
.land .pic { display: none; }
@container w (min-width: 345px) and (min-height: 275px) {
.heroes.land { --big: inherit; position: relative; grid-template-columns: minmax(0, 1fr) minmax(0, 0fr); }
.fw:not(.jump) .land .ground { position: absolute; left: 0; bottom: 8px; padding: 0; border: 0; visibility: visible; opacity: 1; }
.fw:not(.jump) .land .ground .tl-v { font-size: min(var(--big), 52px, calc(50cqh - 84px - var(--big) / 2)); }
.land .pic { display: block; position: absolute; top: 0; bottom: 0; right: 0; left: max(118px, calc(var(--big) * 2.9)); }
}
.jump .heroes { border: 0; }
/* two numbers never wider than their half: a digit is about 0.62 of the size. The unit stays whole. */
.jump .hero .tl-v { white-space: nowrap; }
.jump .heroes.two .tl-v { font-size: min(var(--two), calc(var(--room, 44cqw) / (var(--chars) * 0.62))); }
/* the readings hang from the top, so a second row of bars never moves the speed (centred as long as there is none) */
.fw:not(.jump) .hero { justify-content: flex-start; padding-top: max(14px, calc((100cqh - 162px - var(--big)) / 2)); }

.bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 22px; }
.g { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(36px, auto); gap: 8px; align-items: center; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.g b { text-align: right; color: var(--tl-strong); }

.gb { position: relative; min-width: 0; }
.high { position: absolute; top: -2px; bottom: -2px; width: 2px; margin-left: -2px; background: var(--tl-strong); box-shadow: 0 0 0 1px var(--tl-panel); }

.course { display: flex; flex-direction: column; gap: 4px; }
.way { position: relative; height: 18px; }
.way::before { content: ''; position: absolute; inset: 7px 0 auto; height: 4px; background: var(--tl-track); }
.way.unknown::before { background: repeating-linear-gradient(90deg, var(--tl-line) 0 6px, transparent 6px 12px); }
.way i { position: absolute; left: 0; right: 0; top: 7px; height: 4px; background: var(--tl-acc); transform-origin: left; transform: scaleX(var(--p)); }
.way u { position: absolute; left: calc(7px + (100% - 14px) * var(--p)); top: 2px; width: 14px; height: 14px; margin-left: -7px; border: 3px solid var(--tl-acc); border-radius: 50%; background: var(--tl-strong); }
.ends { display: flex; justify-content: space-between; gap: 10px; font-size: 12.5px; color: var(--tl-dim); white-space: nowrap; }
.ends > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ends b { flex: none; max-width: 100%; display: flex; align-items: center; gap: 6px; color: var(--tl-strong); }
.ends b.no { font-weight: 400; color: var(--tl-faint); }

.cells { flex: none; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); }
.cells > div.wide { grid-column: span 2; }
.cells > div { container: cell / inline-size; min-width: 0; padding: clamp(4px, 1.6cqh, 8px) 11px; overflow: hidden; background: var(--tl-panel); }
.cells dd { margin-top: 2px; font-size: 21px; overflow: hidden; text-overflow: ellipsis; }
.cells dd small { font-size: 11px; margin-left: 0.2em; }
.cells dt { white-space: nowrap; }
/* half of a narrow panel: the drawing goes before "Distance left" is cut */
@container w (max-width: 289px) { .jump .hero .ri { display: none; } .hero .tl-k { letter-spacing: 0.06em; } }
/* the name is never cut: in a narrow cell the drawing goes */
@container cell (max-width: 77px) { .cells .ri { display: none; } }
@container w (max-width: 339px) { .bars .ri { display: none; } }
.cells dd.unknown { color: var(--tl-faint); }
/* gear and VTOL: the words of Flight assists (caps, spaced, purple), large enough to read, on the numbers' line */
.cells .word { font-size: 0.72em; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc-hi); }

@container w (max-width: 479px) {
  .cells > div { padding-inline: 7px; }
  .cells dt { letter-spacing: 0.06em; }
  .cells dd { font-size: 19px; }
  .cells .word { letter-spacing: 0.08em; }
  .bars { gap: 4px 14px; }
  .g { font-size: 11.5px; gap: 6px; }
  .modes > * { padding-inline: 10px; }
}
@container w (max-width: 399px) {
  .fw { --big: clamp(30px, min(24cqh, 12.5cqw), 44px); }
  .cells > div { padding-inline: 6px; }
  .cells dt { font-size: 9.5px; letter-spacing: 0.02em; }
  .cells dd { font-size: 15px; }
  .cells .word { font-size: 0.78em; letter-spacing: 0.02em; }
  .modes .dest, .sub.to .h { display: none; }
  .sub[data-idle].to { display: block; }
  .sub .d { display: block; }
}
/* narrower than drawn: smaller, and the cells and bars take more rows; nothing goes */
@container w (max-width: 340px) {
  .fw { --big: clamp(24px, min(24cqh, 11cqw), 34px); }
  .cells { grid-auto-flow: row; grid-template-columns: repeat(auto-fit, minmax(56px, 1fr)); }
  .cells > div { padding-inline: 3px; }
  .cells dt { font-size: 9px; letter-spacing: 0; }
  .cells dd { font-size: 12.5px; }
  .cells dd small { font-size: 9.5px; margin-left: 0.1em; }
  .cells .word { font-size: 0.8em; letter-spacing: 0; }
  .bars { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .modes > * { padding: 4px 8px; font-size: 10.5px; letter-spacing: 0.08em; }
}
/* a large box (Minimal on a big screen): the reading and the graph grow with it */
@container w (min-width: 770px) and (min-height: 480px) {
  .fw { --big: clamp(72px, min(18cqh, 13cqw), 110px); }
  .heroes.split { --big: clamp(72px, min(18cqh, 12.5cqw), 110px); }
  .heroes.two { --two: clamp(72px, min(18cqh, 11.5cqw), 110px); }
  .hero .bg { max-height: max(260px, 45cqh); }
}
/* low: the graph goes first, then things get tighter, and at last the panel scrolls; no reading goes */
@container w (max-height: 229px) {
  .fw { gap: 6px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
  .sub + .heroes .bg { top: 0; height: 100%; }
  .bars { row-gap: 1px; }
  .cells > div { padding-block: 2px; }
  .cells dd { font-size: 14px; }
  .main { flex: 1 0 auto; }
  .sub { position: static; }
  .heroes { flex: 1 0 auto; }
  .fw:not(.jump) .hero { justify-content: center; padding-top: 0; }
  .hero .tl-v { font-size: clamp(22px, 8cqw, 40px); }
  .modes > * { padding-block: 2px; }
}
@container w (max-height: 159px) { .hero .bg { display: none; } }
@container w (max-height: 229px) and (max-width: 419px) { .hero .bg { display: none; } }
/* upright: the number on top, the graph under it over the whole width */
@container w (orientation: portrait) {
  .fw:not(.jump) .hero { justify-content: flex-start; padding-top: 14px; }
  .fw:not(.jump) .hero .bg, .fw:not(.jump) .sub + .heroes .bg { position: relative; order: 1; flex: 1 1 0; left: 0; width: 100%; height: auto; min-height: 0; max-height: none; margin: 12px 0 8px; }
}
/* a high box: a jump's numbers and its course are one group in the middle, the cells stay at the bottom */
@container w (min-height: 330px) {
  .fw.jump { gap: 0; }
  .jump .heroes { flex: 0 0 auto; margin-top: auto; }
  .jump .course { margin: 24px 0 auto; }
  .jump .course:first-child { margin-top: auto; }
}
/* lower still: the word beside the speed, so the cells stand whole without scrolling */
@container w (max-height: 209px) and (min-width: 480px) {
  .fw:not(.jump) { gap: 4px; }
  .fw:not(.jump) .hero { flex-direction: row; justify-content: flex-start; align-items: baseline; align-content: center; gap: 12px; }
  .fw:not(.jump) .hero .tl-v { font-size: 30px; }
}
/* low and wide: a jump's four readings in one row, the line under them */
@container w (max-height: 169px) and (min-width: 480px) {
  .jump { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: space-between; gap: 6px 12px; }
  .jump .heroes { display: contents; }
  .jump .hero { border: 0; padding: 0; }
  .jump .cells { grid-column: 3 / 5; grid-row: 1; background: none; border: 0; }
  .jump .cells > div { padding: 0; }
  .jump .hero .tl-v, .jump .cells dd { font-size: 24px; line-height: 1.1; }
  .jump .heroes.two .tl-v { --two: 24px; --room: calc(25cqw - 34px); }
  .jump .course { grid-column: 1 / -1; }
}
/* landing in a low, wide panel: the two readings in two lines at the left, the drawing beside them */
@container w (min-width: 600px) and (min-height: 190px) and (max-height: 274px) {
  .heroes.land { position: relative; grid-template-columns: minmax(0, 1fr); grid-template-rows: repeat(2, minmax(0, 1fr)); }
  .fw:not(.jump) .land .hero { flex-direction: row; justify-content: flex-start; align-items: center; gap: 12px; padding: 0; border: 0; }
  .fw:not(.jump) .land .hero .tl-k { flex: none; width: 128px; }
  .fw:not(.jump) .land .hero .tl-v { font-size: 30px; }
  .land .pic { display: block; position: absolute; inset: 0 0 0 270px; }
}
/* very low and wide: the reading left, the cells right of it. Any higher, the cells keep the whole width. */
@container w (max-height: 129px) and (min-width: 480px) {
  .fw:not(.jump) > .bars { order: 1; }
  .fw:not(.jump) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); align-content: start; align-items: center; }
  .fw:not(.jump) > :is(.modes, .ended, .bars) { grid-column: 1 / -1; }
  .fw:not(.jump) .heroes { border: 0; }
}
</style>
