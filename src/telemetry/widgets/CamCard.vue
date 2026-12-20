<script setup lang="ts">
/**
 * One marine head-cam card: the cam picture with the body-cam look (tint, grain, scanlines, vignette, flicker,
 * name and time burned in), and the player's vitals underneath (or beside it, `side`).
 * Dead: static fuzz, a flatline and SIGNAL LOST. Downed: the picture shakes and the vitals flash red.
 * Animation is CSS transform / opacity only (compositor), and off with reduced motion.
 */
import { computed } from 'vue';
import type { CamLive, CamPerson } from '../../../shared/telemetry/bodycam-types';

const props = defineProps<{
  person: CamPerson;
  /** This card's live view, if it is the one being watched. */
  live?: CamLive | null;
  stalled?: boolean;
  /** Vitals beside the picture instead of under it (the expanded live card in a landscape window). */
  side?: boolean;
  expanded?: boolean;
  /** Picture height in px (a tall window gives cards a taller picture, up to 4:3); unset = 16:9. */
  camH?: number;
  now: number;
}>();
defineEmits<{ open: [] }>();

const v = computed(() => props.person.vitals);
const cond = computed(() => v.value?.condition ?? 'ok');
const liveImg = computed(() => (props.live?.status === 'live' && !props.stalled ? props.live.image : null));
const picture = computed(() => (cond.value === 'dead' ? null : liveImg.value ?? props.person.image));
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = computed(() => {
  const t = new Date(liveImg.value ? props.now : props.person.listedAt - props.person.ageMs);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
});
const age = computed(() => {
  const s = Math.max(0, Math.round((props.person.ageMs + props.now - props.person.listedAt) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
});
const camState = computed(() => {
  if (cond.value === 'dead') return 'SIGNAL LOST';
  const l = props.live;
  if (!l) return picture.value ? '' : 'NO PICTURE YET';
  if (l.status === 'connecting') return 'CONNECTING';
  if (props.stalled) return 'NO SIGNAL';
  if (l.status === 'ended' || l.status === 'error') return l.message || 'LIVE ENDED';
  return '';
});
/** One beat per 60/BPM s; the trace holds two beats, so it scrolls one trace width per 2 beats. */
const beatS = computed(() => {
  const bpm = v.value?.heartRate;
  return bpm && bpm > 20 ? (2 * 60) / bpm : 1.8;
});
const where = computed(() => {
  const x = v.value;
  if (!x) return '';
  if (x.ship) return `${x.role ? `${x.role} · ` : ''}${x.ship}`;
  return x.status === 'Unknown' ? '' : x.status;
});
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n)}%`);
const lvl = (n: number | null) => (n === null ? 'na' : n < 25 ? 'bad' : n < 50 ? 'warn' : 'ok');
</script>

<template>
  <div
    class="card"
    :class="[`c-${cond}`, { side, expanded, watching: !!live, nolive: !person.canLive }]"
    :style="{ '--beat': `${beatS}s` }"
    data-test="cam-card"
    :data-cond="cond"
  >
    <div class="cam" role="button" tabindex="0" :style="camH ? { height: `${camH}px`, aspectRatio: 'auto' } : undefined" @keydown.enter="$emit('open')" :title="person.canLive ? (live ? 'Larger / smaller' : `Watch ${person.username} live`) : `${person.username} shares stills only`" @click="$emit('open')">
      <div class="shake">
        <img v-if="picture" :src="picture" alt="" draggable="false" />
        <span class="tint" aria-hidden="true" />
        <span class="grain" aria-hidden="true" />
        <span class="scan" aria-hidden="true" />
        <span class="vig" aria-hidden="true" />
      </div>
      <span v-if="cond === 'dead'" class="static" aria-hidden="true" />
      <span class="flick" aria-hidden="true" />
      <span class="burn tl"><i v-if="liveImg" class="rec" />{{ liveImg ? 'LIVE' : 'CAM' }} · {{ person.username }}</span>
      <span class="burn br">{{ stamp }}</span>
      <span v-if="!liveImg && cond !== 'dead' && person.image" class="burn bl">{{ age }}</span>
      <span v-if="person.canLive && !live && cond !== 'dead'" class="burn trc">LIVE ▸</span>
      <span v-if="camState" class="state" :class="{ lost: cond === 'dead' }" role="status">{{ camState }}</span>
      <span class="corner a" /><span class="corner b" /><span class="corner c" /><span class="corner d" />
    </div>

    <div class="vit" :class="{ flash: cond === 'downed' }">
      <div class="who">
        <b>{{ person.username }}</b>
        <span class="dim">{{ cond === 'dead' ? 'Dead' : cond === 'downed' ? 'Downed' : where }}</span>
      </div>
      <template v-if="v">
        <div class="ecg" :class="{ flat: cond === 'dead' }">
          <!-- the trace has its own clipped box, so it never runs under or above the number -->
          <span class="lane" aria-hidden="true">
            <svg class="trace" viewBox="0 0 200 30" preserveAspectRatio="none">
              <path v-if="cond !== 'dead'" d="M0 15h30l4-3 4 3h8l3-11 4 22 3-11h6l5-4 5 4h28h30l4-3 4 3h8l3-11 4 22 3-11h6l5-4 5 4h28" />
              <path v-else d="M0 15H200" />
            </svg>
            <span v-if="cond === 'dead'" class="blip" />
          </span>
          <span class="bpm" :class="{ na: !v.heartRate }">{{ cond === 'dead' ? '0' : v.heartRate ?? '—' }}<small>BPM</small></span>
        </div>
        <div class="bars">
          <span class="lab">HP</span><span class="bar"><i :class="lvl(v.health)" :style="{ transform: `scaleX(${(v.health ?? 0) / 100})` }" /></span><span class="num">{{ pct(v.health) }}</span>
          <span class="lab">O₂</span><span class="bar"><i :class="lvl(v.oxygen)" :style="{ transform: `scaleX(${(v.oxygen ?? 0) / 100})` }" /></span><span class="num">{{ pct(v.oxygen) }}</span>
        </div>
        <div v-if="v.signal !== 'ok'" class="note">{{ v.signal === 'lost' ? 'Telemetry lost' : 'Telemetry delayed' }}</div>
      </template>
      <div v-else class="none">Vitals not shared</div>
    </div>
  </div>
</template>

<style scoped>
.card { container-type: inline-size; --acc: var(--tl-acc, #8484fc); --bad: #ef4444; --warn: #f59e0b; --ok: #34d399; display: flex; flex-direction: column; background: #0b0b0f; border: 1px solid var(--tl-line, #2c2c34); min-width: 0; contain: layout paint; }
.card.side { flex-direction: row; }
.card.watching { border-color: var(--acc); }
.cam { position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; padding: 0; border: 0; background: #07070a; overflow: hidden; cursor: pointer; color: #fff; font: inherit; flex: none; }
.card.side .cam { width: auto; height: 100%; flex: 1; aspect-ratio: auto; }
.card.nolive .cam { cursor: default; }
/* the expanded card in a portrait window: the picture takes all the height above its vitals */
.card.expanded:not(.side) .cam { aspect-ratio: auto; flex: 1 1 auto; min-height: 0; }
.card .vit { flex: none; }
.shake { position: absolute; inset: 0; }
.shake img { width: 100%; height: 100%; object-fit: cover; display: block; filter: grayscale(1) contrast(1.12) brightness(1.12); }
.card.expanded .shake img { object-fit: contain; }
.tint { position: absolute; inset: 0; background: var(--acc); mix-blend-mode: color; opacity: 0.4; }
.grain { position: absolute; inset: -40px; opacity: 0.12; mix-blend-mode: overlay; will-change: transform; animation: grain 0.6s steps(3) infinite;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)'/%3E%3C/svg%3E"); }
.scan { position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.24) 0 1px, transparent 1px 3px); }
.vig { position: absolute; inset: 0; background: radial-gradient(ellipse at center, transparent 55%, rgba(0, 0, 0, 0.7) 100%); }
.flick { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; will-change: opacity; animation: flick 7s infinite; }
.static { position: absolute; inset: -60px; opacity: 0.85; will-change: transform; animation: grain 0.25s steps(4) infinite;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='90'%3E%3Cfilter id='s'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.6' numOctaves='1' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0'/%3E%3C/filter%3E%3Crect width='90' height='90' fill='%23111'/%3E%3Crect width='90' height='90' filter='url(%23s)'/%3E%3C/svg%3E"); }
.burn { position: absolute; z-index: 2; padding: 2px 6px; background: rgba(7, 7, 10, 0.72); font: 700 10px/1.4 ui-monospace, 'Cascadia Mono', Consolas, monospace; letter-spacing: 0.12em; text-transform: uppercase; white-space: nowrap; max-width: calc(100% - 16px); overflow: hidden; text-overflow: ellipsis; display: inline-flex; align-items: center; gap: 5px; }
.burn.tl { top: 6px; left: 6px; }
.burn.br { bottom: 6px; right: 6px; }
.burn.bl { bottom: 6px; left: 6px; color: #d1d5db; }
.burn.trc { top: 6px; right: 6px; color: #c7c7ff; }
.rec { width: 7px; height: 7px; border-radius: 50%; background: var(--bad); animation: rec 1.2s steps(2) infinite; }
.state { position: absolute; inset: 0; z-index: 3; display: grid; place-items: center; padding: 12px; text-align: center; font: 800 12px/1.4 ui-monospace, Consolas, monospace; letter-spacing: 0.2em; color: #d1d5db; text-shadow: 0 1px 3px #000; }
.state.lost { color: #fff; font-size: 15px; letter-spacing: 0.3em; }
.corner { position: absolute; z-index: 2; width: 10px; height: 10px; border: 0 solid rgba(255, 255, 255, 0.55); }
.corner.a { top: 3px; left: 3px; border-width: 1px 0 0 1px; } .corner.b { top: 3px; right: 3px; border-width: 1px 1px 0 0; }
.corner.c { bottom: 3px; left: 3px; border-width: 0 0 1px 1px; } .corner.d { bottom: 3px; right: 3px; border-width: 0 1px 1px 0; }

.vit { position: relative; display: flex; flex-direction: column; gap: 5px; padding: 7px 9px 8px; font-size: 12px; min-width: 0; }
.vit > * { position: relative; }
.card.side .vit { width: 260px; flex: none; justify-content: center; gap: 10px; }
.who { display: flex; gap: 8px; align-items: baseline; min-width: 0; }
.who b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dim { color: var(--tl-dim, #9aa0a8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.c-dead .who .dim { color: var(--bad); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.c-downed .who .dim { color: var(--warn); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.ecg { height: 28px; display: flex; align-items: center; gap: 8px; }
.lane { position: relative; flex: 1; min-width: 0; height: 100%; overflow: hidden; contain: paint; }
.trace { position: absolute; left: 0; top: 2px; width: 200%; height: calc(100% - 4px); overflow: hidden; fill: none; stroke: var(--ok); stroke-width: 1.6; vector-effect: non-scaling-stroke; will-change: transform; animation: ecg var(--beat) linear infinite; }
.c-downed .trace { stroke: var(--warn); }
.ecg.flat .trace { stroke: var(--bad); animation: none; width: 100%; }
.blip { position: absolute; left: 0; top: 50%; z-index: 1; width: 22%; height: 2px; margin-top: -1px; background: linear-gradient(90deg, transparent, #fff); will-change: transform; animation: flat 2.6s linear infinite; }
/* the number keeps its own room (3 digits + unit), the trace stops before it */
.bpm { flex: none; min-width: 4.6em; text-align: right; font: 700 18px/1 ui-monospace, Consolas, monospace; color: var(--ok); }
.c-downed .bpm { color: var(--warn); }
.c-dead .bpm { color: var(--bad); }
.bpm small { font-size: 9px; letter-spacing: 0.12em; margin-left: 3px; color: var(--tl-dim, #9aa0a8); }
.bpm.na { color: var(--tl-dim, #9aa0a8); }
.bars { display: grid; grid-template-columns: auto 1fr auto; gap: 3px 7px; align-items: center; font-size: 10.5px; }
.lab { color: var(--tl-dim, #9aa0a8); font-weight: 700; letter-spacing: 0.08em; }
.num { font-variant-numeric: tabular-nums; text-align: right; min-width: 3.2em; }
.bar { height: 5px; background: #1d1d24; overflow: hidden; }
.bar i { display: block; height: 100%; transform-origin: left; background: var(--ok); }
.bar i.warn { background: var(--warn); } .bar i.bad { background: var(--bad); } .bar i.na { background: transparent; }
.none, .note { color: var(--tl-dim, #9aa0a8); font-size: 11.5px; }
.none { padding: 6px 0; letter-spacing: 0.04em; }

/* downed: the picture shakes, the vitals flash red */
.c-downed .shake { will-change: transform; animation: shake 0.45s steps(6) infinite; }
.vit.flash::before { content: ''; position: absolute; inset: 0; background: rgba(239, 68, 68, 0.24); opacity: 0; will-change: opacity; animation: flash 1s steps(2) infinite; }

@keyframes grain { 0% { transform: translate(0, 0); } 33% { transform: translate(-23px, 11px); } 66% { transform: translate(17px, -19px); } 100% { transform: translate(0, 0); } }
@keyframes flick { 0%, 96%, 100% { opacity: 0; } 97% { opacity: 0.06; } 98% { opacity: 0; } 99% { opacity: 0.04; } }
@keyframes rec { 50% { opacity: 0.2; } }
@keyframes ecg { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@keyframes flat { from { transform: translateX(-100%); } to { transform: translateX(460%); } }
@keyframes shake { 0% { transform: translate(0, 0); } 20% { transform: translate(-3px, 2px) rotate(-0.4deg); } 40% { transform: translate(3px, -2px); } 60% { transform: translate(-2px, -1px) rotate(0.3deg); } 80% { transform: translate(2px, 2px); } 100% { transform: translate(0, 0); } }
@keyframes flash { 50% { opacity: 1; } }

/* small cards (a strip, or many cams): keep the burned-in name and time, drop the rest */
@container (max-width: 230px) {
  .burn.trc, .burn.bl { display: none; }
  .burn { font-size: 9px; letter-spacing: 0.08em; }
  .state.lost { font-size: 11px; letter-spacing: 0.18em; }
  .bpm { font-size: 15px; }
}

@media (prefers-reduced-motion: reduce) {
  .grain, .static, .flick, .rec, .trace, .blip, .c-downed .shake, .vit.flash::before { animation: none !important; }
  .vit.flash::before { opacity: 0.7; }
}
</style>
