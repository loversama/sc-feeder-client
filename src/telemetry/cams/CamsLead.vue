<script setup lang="ts">
/** The panel that follows what the ship is doing: flight, fight, jump, landing or damage. Same place, only its inside swaps. */
import { computed } from 'vue';
import CamsPanel from './CamsPanel.vue';
import TlSpark from '../parts/TlSpark.vue';
import { clockTime, lvlTank, type Ship } from '../../../shared/telemetry/live-model';
import { etaText, jumpSpeed, type Trend, type Trip } from './rules/ship-trip';
import type { Problem, Situation } from '../../../shared/telemetry/situation';

const props = withDefaults(defineProps<{ ship: Ship; now: Situation; clock: number; list: Problem[]; trip?: Trip | null; trend?: Trend | null }>(), { trip: null, trend: null });
const GUN = { ready: 'Ready', powered: 'Not ready', off: 'No power', locked: 'Locked' } as const;
const get = (k: string) => props.ship.readouts.find((r) => r.label === k);
const cells = (...ks: string[]) => ks.flatMap((k) => get(k) ?? []);
/** Too few points say nothing yet. */
const points = computed(() => {
  const t = props.trend;
  const p = !t ? [] : props.now === 'fight' ? t.shields : props.now === 'landing' ? t.altitude : t.speed;
  const known = p.filter((x): x is number => x !== null);
  return known.length >= 10 ? known : [];
});
const fire = computed(() => props.ship.lamps.some((l) => l.key === 'hit' && l.level === 'bad'));
/** A fight with no line to draw, no guns and nothing to count: no panel at all. */
const empty = computed(() => props.now === 'fight' && !points.value.length && !props.ship.weapons.length && !counts.value.length);
const title = computed(() => ({ cruise: 'Flight', fight: 'Fight', jump: 'Jump', damage: 'Damage', landing: props.ship.landed ? 'On the ground' : 'Landing' })[props.now]);
const tone = computed(() => (props.now === 'fight' ? (fire.value ? 'bad' : 'acc') : props.now === 'damage' ? (props.list.some((p) => p.level === 'bad') ? 'bad' : props.list.length ? 'warn' : 'acc') : 'acc'));
const tag = computed(() => (props.now === 'fight' && fire.value ? 'Taking hits' : props.now === 'damage' && props.list.length ? `${props.list.length} to fix` : ''));
const counts = computed(() => [...props.ship.cms.map((c) => ({ k: c.label === 'Decoy' ? 'Decoys' : c.label, v: c.amount, u: '', l: c.amount === 0 ? 'bad' : c.amount <= 5 ? 'warn' : '' })), ...(props.ship.boost === null ? [] : [{ k: 'Boost', v: props.ship.boost, u: '%', l: props.ship.boost < 10 ? 'warn' : '' }])]);
const sink = computed(() => get('Climb'));
const tanks = computed(() => ([['Hydrogen', props.ship.h2], ['Quantum fuel', props.ship.qt]] as const).filter((t) => t[1] !== null).map(([k, p]) => ({ k, p: p as number, l: lvlTank(p) })));
const power = computed(() => props.ship.power.filter((p) => p.label !== 'Shield emit'));
</script>

<template>
  <CamsPanel v-if="!empty" :title="title" :tag="tag" :tone="tone">
    <div class="lead" :class="`is-${now}`">
      <template v-if="now === 'cruise'">
        <div v-if="ship.mode" class="modes" role="img" :aria-label="`${ship.modeLabel} mode`"><span :class="{ on: ship.mode === 'scm' }">SCM</span><span :class="{ on: ship.mode === 'navigation' }">NAV</span></div>
        <div class="hero"><TlSpark v-if="points.length" class="bg" :points="points" /><p v-for="r in cells('Speed')" :key="r.label"><small>Speed</small><b>{{ r.value }}<u>{{ r.unit }}</u></b></p></div>
        <div class="cells"><span v-for="r in cells('Altitude', 'Climb', 'G-force')" :key="r.label"><small>{{ r.label }}</small><b>{{ r.value }}<u>{{ r.unit }}</u></b></span></div>
      </template>

      <template v-else-if="now === 'fight'">
        <div v-if="points.length" class="hero top"><small>Shields, last 2 min</small><TlSpark class="bg" :points="points" :max="100" tone="shield" /></div>
        <div class="guns"><div v-for="g in ship.weapons" :key="g.name + g.state" :class="g.state"><b>{{ g.count }}<u>x</u></b><span>{{ g.name }}</span><em>{{ GUN[g.state] }}</em></div></div>
        <div v-if="counts.length" class="cells large"><span v-for="c in counts" :key="c.k"><small>{{ c.k }}</small><b :class="c.l">{{ c.v }}<u>{{ c.u }}</u></b></span></div>
      </template>

      <template v-else-if="now === 'jump' && trip">
        <p class="goal"><small>Jumping to</small><b>{{ trip.to }}</b></p>
        <p class="eta"><b v-if="trip.eta !== null">{{ etaText(trip.eta) }}</b><span v-if="trip.eta !== null">left, there at {{ clockTime(clock + trip.eta * 1000) }}</span></p>
        <div v-if="trip.progress !== null" class="way"><i :style="{ width: `${trip.progress * 100}%` }" /><em :style="{ left: `${trip.progress * 100}%` }" /></div>
        <div v-if="jumpSpeed(trip)" class="cells"><span><small>Speed</small><b>{{ jumpSpeed(trip) }}<u>c</u></b></span></div>
      </template>

      <template v-else-if="now === 'landing' && !ship.landed">
        <div class="hero"><TlSpark v-if="points.length" class="bg" :points="points" /><p v-for="r in cells('Altitude')" :key="r.label"><small>Height above ground</small><b>{{ r.value }}<u>{{ r.unit }}</u></b></p></div>
        <div class="cells"><span v-if="sink"><small>{{ sink.value.startsWith('-') ? 'Sinking' : 'Climbing' }}</small><b>{{ sink.value.replace('-', '') }}<u>{{ sink.unit }}</u></b></span><span v-for="r in cells('Speed')" :key="r.label"><small>Speed</small><b>{{ r.value }}<u>{{ r.unit }}</u></b></span><span><small>Gear</small><b>{{ ship.gear === 'deployed' ? 'Down' : ship.gear === 'deploying' ? 'Going down' : 'Up' }}</b></span></div>
      </template>

      <template v-else-if="now === 'landing'">
        <div class="fuel"><div v-for="t in tanks" :key="t.k"><span>{{ t.k }}</span><i :class="t.l"><u :style="{ width: `${t.p}%` }" /></i><b :class="t.l">{{ t.p }}%</b></div></div>
        <div v-if="ship.cms.length" class="cells"><span v-for="c in ship.cms" :key="c.label"><small>{{ c.label === 'Decoy' ? 'Decoys' : c.label }}</small><b>{{ c.amount }}</b></span></div>
      </template>

      <template v-else-if="now === 'damage'">
        <div class="ps"><div v-for="p in list.slice(0, 5)" :key="p.title" :class="p.level">{{ p.title }}</div></div>
        <div v-if="power.length" class="sys"><div v-for="p in power" :key="p.label" :class="{ off: !p.on }"><i />{{ p.label.replace('Shield gen', 'Shield generator') }}<em>{{ p.on ? 'On' : 'Off' }}</em></div></div>
      </template>
    </div>
  </CamsPanel>
</template>

<style scoped>
.lead { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; container-type: size; font-variant-numeric: tabular-nums; }
p { margin: 0; } small { display: block; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); } b { color: var(--tl-text); font-weight: 750; white-space: nowrap; } u { text-decoration: none; margin-left: 0.2em; font-size: max(12px, 0.42em); font-weight: 600; color: var(--tl-dim); } b.warn { color: var(--tl-warn); } b.bad { color: var(--tl-bad); }
.modes { flex: none; align-self: flex-start; display: flex; border: 1px solid var(--tl-line-soft); } .modes span { padding: 4px 13px; font-size: 12px; font-weight: 800; letter-spacing: 0.1em; color: var(--tl-dim); } .modes .on { background: var(--tl-acc); color: #0b0b0e; }
.hero { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; } .hero.top { flex-direction: column; align-items: stretch; gap: 6px; } .hero.top { flex: 1; min-height: 40px; } .hero.top .bg { position: static; flex: 1; min-height: 0; opacity: 1; } .hero.top .bg :deep(.area) { opacity: 0.06; } .is-fight .guns > div { min-height: clamp(30px, 11cqh, 72px); } .bg { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0.55; } .hero p { position: relative; padding: 0 12px; }
.hero p b { display: block; line-height: 1; letter-spacing: -0.02em; font-size: clamp(38px, min(26cqh, 22cqw), 120px); text-shadow: 0 0 12px var(--tl-panel), 0 0 4px var(--tl-panel); } .hero p u { font-size: 0.28em; letter-spacing: 0; }
.cells { flex: none; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); } .cells span { min-width: 0; padding: clamp(4px, 2cqh, 10px) clamp(7px, 2.4cqw, 12px); background: var(--tl-panel); } .cells b { font-size: clamp(16px, 6.4cqw, 28px); line-height: 1.15; } .cells.large b { font-size: clamp(17px, min(9.5cqw, 11cqh), 44px); }
.guns { flex: none; display: grid; gap: 5px; } .guns > div { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: clamp(30px, 9cqh, 46px); padding: 2px 12px; border-left: 3px solid var(--tl-acc); background: linear-gradient(90deg, color-mix(in srgb, var(--tl-acc) 13%, transparent), transparent 75%); } .guns b { font-size: clamp(17px, 5cqh, 25px); } .guns span { font-size: 14px; font-weight: 600; line-height: 1.2; } .guns em { font-style: normal; font-weight: 700; font-size: 12.5px; color: var(--tl-acc-hi); } .guns .powered, .guns .off { border-color: var(--tl-faint); background: none; } .guns .powered em, .guns .off em { color: var(--tl-dim); }
.goal b { font-size: clamp(18px, 6cqh, 28px); line-height: 1.2; white-space: normal; } .eta { flex: 1; min-height: 0; display: flex; flex-wrap: wrap; align-items: baseline; align-content: center; gap: 4px 14px; } .eta b { font-size: clamp(56px, min(40cqh, 34cqw), 180px); line-height: 0.95; letter-spacing: -0.045em; } .eta span { font-size: 15px; color: var(--tl-dim); }
.way { flex: none; position: relative; height: 5px; margin: 12px 8px; background: var(--tl-line); } .way i { display: block; height: 100%; background: var(--tl-acc); } .way em { position: absolute; top: -5px; width: 15px; height: 15px; margin-left: -7px; border-radius: 50%; border: 3px solid var(--tl-acc); background: #fff; }
.fuel { flex: 1; min-height: 0; display: grid; align-content: space-evenly; } .fuel > div { display: grid; grid-template-columns: 90px minmax(0, 1fr) 48px; align-items: center; gap: 12px; } .fuel span { font-size: 14px; color: var(--tl-dim); } .fuel i { --c: var(--tl-data, #ececf1); display: block; height: 7px; background: var(--tl-line-soft); -webkit-mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); } .fuel i u { display: block; height: 100%; margin: 0; background: var(--c); } .fuel i.warn { --c: var(--tl-warn); } .fuel i.bad { --c: var(--tl-bad); } .fuel b { text-align: right; font-size: 17px; }
.ps { flex: none; display: grid; gap: 6px; } .ps div { --c: var(--tl-warn); padding: clamp(6px, 2cqh, 12px) 14px; border-left: 3px solid var(--c); background: linear-gradient(90deg, color-mix(in srgb, var(--c) 18%, transparent), transparent 85%); font-size: clamp(16px, 5cqh, 21px); font-weight: 700; line-height: 1.2; } .ps .bad { --c: var(--tl-bad); }
.sys { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: minmax(0, 1fr); gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); } .sys div { display: flex; align-items: center; gap: 8px; padding: 0 10px; background: var(--tl-panel); font-weight: 600; line-height: 1.15; } .sys i { flex: none; width: 8px; height: 8px; background: var(--tl-acc); } .sys em { margin-left: auto; font-style: normal; font-size: 12px; color: var(--tl-acc-hi); } .sys .off, .sys .off em { color: var(--tl-warn); } .sys .off i { background: none; box-shadow: inset 0 0 0 1.5px var(--tl-warn); } .sys div:last-child:nth-child(odd) { grid-column: 1 / -1; }
/* little height: the guns and counts stay, the line of the last two minutes goes */
@container (max-height: 190px) { .hero.top { display: none; } .guns > div { min-height: 26px; } }
/* a low panel: a smaller number beside its word, never over the switch or the cells */
@container (max-height: 170px) { .lead.is-cruise { gap: 4px; } .is-cruise .modes span { padding-block: 2px; } .is-cruise .hero { overflow: hidden; min-height: 26px; } .is-cruise .hero p { display: flex; align-items: baseline; gap: 8px; } .is-cruise .hero p b { font-size: clamp(22px, 20cqh, 34px); } .is-cruise .cells span { padding-block: 2px; } .is-cruise .cells b { font-size: 16px; } }
/* a low jump panel: the countdown stays clear of the destination */
@container (max-height: 240px) { .is-jump .eta b { font-size: clamp(36px, min(26cqh, 30cqw), 64px); } }
@container (max-width: 270px) { .sys em { display: none; } .sys div { font-size: 12px; } .guns > div { gap: 8px; padding: 2px 8px; } }
</style>
