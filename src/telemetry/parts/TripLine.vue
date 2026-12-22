<script setup lang="ts">
/**
 * A quantum trip as a line: where from, a moving dot, where to. Before the jump the line charges up (spool,
 * then calibration); after it, it says how it ended. `big` is the widget of its own; the small one sits in
 * the Flight panel and is always the same height.
 */
import { computed } from 'vue';
import { clockTime } from '../../../shared/telemetry/live-model';
import type { Trip } from '../../../shared/telemetry/trip';
import PlaceName from './PlaceName.vue';
import { etaText, farText, lightText, tripText } from '../widgets/local-format';

const props = defineProps<{ trip: Trip; now: number; spool: number; calibration: number; big?: boolean; /** all four readings at every size (2 x 2 when narrow); the ones not known are left out */ all?: boolean }>();
const text = computed(() => tripText(props.trip, props.spool, props.calibration));
const far = computed(() => farText(props.trip.distance));
const moving = computed(() => props.trip.stage === 'travelling');
/** Share of the line that is solid: the way done, or the charge before it. */
const fill = computed(() => {
  const t = props.trip;
  if (t.stage === 'arrived') return 1;
  if (t.stage === 'travelling' || t.stage === 'interrupted') return t.progress ?? 0;
  return t.charge;
});
const dot = computed(() => (props.trip.stage === 'arrived' ? 1 : moving.value || props.trip.stage === 'interrupted' ? props.trip.progress : 0));
const arrives = computed(() => (props.trip.eta !== null ? clockTime(props.now + props.trip.eta * 1000) : ''));
</script>

<template>
  <div class="tp" :class="[`s-${trip.stage}`, { big, all, joined: trip.joined }]" :style="{ '--f': fill, '--d': dot ?? 0 }">
    <div v-if="big && moving" class="nums">
      <div v-if="!all || trip.eta !== null" class="eta"><span class="tl-k">Arriving in</span><b class="tl-v">{{ etaText(trip.eta) }}</b></div>
      <div v-if="!all || trip.distance !== null"><span class="tl-k">Distance left</span><b class="tl-v">{{ far[0] }}<small>{{ far[1] }}</small></b></div>
      <div v-if="!all || trip.speed" class="spd"><span class="tl-k">Speed</span><b class="tl-v">{{ lightText(trip.speed) }}</b></div>
      <div v-if="!all || arrives" class="opt"><span class="tl-k">At</span><b class="tl-v">{{ arrives || '—' }}</b></div>
    </div>
    <div v-else-if="big" class="say"><b class="tl-v">{{ text.title }}</b><span v-if="text.hint">{{ text.hint }}</span></div>

    <div class="row">
      <span class="from"><PlaceName v-if="!trip.joined && trip.origin" :id="trip.origin.id" :name="trip.origin.name" /></span>
      <span v-if="!big" class="mid">{{ moving ? `${etaText(trip.eta)}${trip.distance ? `, ${far.join(' ')}` : ''}` : text.short }}</span>
      <span class="to"><PlaceName v-if="trip.target && text.to" :id="trip.target.id" :name="text.to" /><template v-else>{{ all && !trip.target && moving ? 'Destination not known' : text.to }}</template></span>
    </div>
    <div class="way" role="img" :aria-label="text.spoken">
      <div class="track"><i /></div>
      <div v-if="dot !== null" class="mover"><i /></div>
      <svg class="flag" viewBox="0 0 16 16" aria-hidden="true"><path class="pole" d="M3.5 14.5v-13" /><path class="cloth" d="M3.5 2h9l-2.4 3 2.4 3h-9z" /></svg>
    </div>
  </div>
</template>

<style scoped>
.tp { --c: var(--tl-acc); min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 5px; }
.s-interrupted { --c: var(--tl-warn); }
.row { display: flex; align-items: baseline; gap: 10px; font-size: 12.5px; line-height: 1.2; white-space: nowrap; }
.row span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.from { flex: 1 1 0; color: var(--tl-dim); }
.mid { flex: 0 1 auto; font-weight: 600; color: var(--tl-strong); }
.to { flex: 1 1 0; text-align: right; color: var(--tl-text); font-weight: 600; }
.s-interrupted .mid { color: var(--tl-warn); }

.way { position: relative; height: 14px; margin-right: 20px; container-type: inline-size; }
.track { position: absolute; inset: 6px 0 auto; height: 3px; overflow: hidden; background: var(--tl-track); }
.track i { display: block; height: 100%; background: var(--c); transform: scaleX(var(--f)); transform-origin: 0 50%; }
/* Charging: the same line, not yet travelled. */
.s-charging .track i, .s-ready .track i, .s-aligning .track i, .s-cooldown .track i { background: repeating-linear-gradient(90deg, var(--c) 0 5px, transparent 5px 8px); opacity: 0.75; }
.s-idle .track i { transform: scaleX(0); }
.mover { position: absolute; left: 0; top: 2.5px; transform: translateX(calc(var(--d) * 100cqw)); }
.mover i { display: block; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: var(--tl-strong); border: 2px solid var(--c); }
.s-idle .mover i, .s-charging .mover i, .s-cooldown .mover i { background: var(--tl-panel); }
.s-idle .mover i { border-color: var(--tl-faint); }
/* A new trip starts at the beginning at once: only the way forward glides. */
.s-idle .mover, .s-charging .mover, .s-ready .mover, .s-aligning .mover, .s-cooldown .mover { transition: none; }
.flag { position: absolute; left: calc(100% + 3px); top: -2px; width: 16px; height: 16px; overflow: visible; }
.pole { stroke: var(--tl-faint); stroke-width: 1.6; }
.cloth { fill: var(--tl-faint); }
.s-aligning .cloth, .s-travelling .cloth, .s-ready .cloth, .s-arrived .cloth { fill: var(--c); }
.s-aligning .pole, .s-travelling .pole, .s-ready .pole, .s-arrived .pole { stroke: var(--c); }
.joined .track { background: repeating-linear-gradient(90deg, var(--c) 0 5px, transparent 5px 10px); opacity: 0.6; }

.big { height: 100%; justify-content: space-between; gap: clamp(4px, 4cqh, 18px); }
.nums { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px clamp(12px, 4cqw, 40px); }
.nums > div { display: flex; flex-direction: column; min-width: 0; }
.nums .tl-v { font-size: clamp(15px, min(14cqh, 4.6cqw), 32px); line-height: 1.15; }
.nums .eta .tl-v { font-size: clamp(28px, min(36cqh, 14cqw), 104px); line-height: 0.98; letter-spacing: -0.03em; }
.say { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; }
.say .tl-v { font-size: clamp(18px, min(22cqh, 7.5cqw), 46px); line-height: 1.1; white-space: normal; }
.say span { color: var(--tl-dim); font-size: clamp(12.5px, 8cqh, 16px); }
.s-interrupted .say .tl-v { color: var(--tl-warn); }
.big .row { font-size: clamp(12.5px, 7cqh, 16px); }
.big .way { height: 22px; margin-right: 30px; }
.big .track { top: 9px; height: 5px; }
.big .mover { top: 4px; }
.big .mover i { width: 15px; height: 15px; margin-left: -7.5px; border-width: 3px; }
.big .flag { width: 24px; height: 24px; top: -5px; }
/* the small one in a narrow panel: the goal and the time matter most */
@container w (max-width: 420px) { .tp:not(.big) .from { display: none; } .tp:not(.big) .mid { flex: 1 1 auto; } .tp:not(.big) .to { flex: 0 1 auto; } }
@container w (max-width: 470px) { .nums .opt { display: none; } }
@container w (max-width: 330px) { .nums > div:nth-child(3) { display: none; } }
/* the Flight panel during a jump: four alike in one row, two rows of two when narrow */
.all .nums > div { flex-direction: column; }
.all .nums .tl-v, .all .nums .eta .tl-v { font-size: clamp(18px, min(17cqh, 6.4cqw), 64px); line-height: 1.1; letter-spacing: -0.02em; white-space: nowrap; }
.all .nums small { font-size: max(11px, 0.45em); letter-spacing: 0; margin-left: 3px; }
@container w (max-width: 559px) {
  .tp.all .nums { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: center; gap: clamp(2px, 3cqh, 16px) 10px; }
  .tp.all .nums .tl-v, .tp.all .nums .eta .tl-v { font-size: clamp(18px, min(14cqh, 9.4cqw), 56px); }
}
@container w (max-width: 340px) { .tp.all .row { gap: 6px; } .tp.all .to { flex: 0 0 auto; max-width: 100%; } }
@container w (max-width: 470px) { .tp.all .nums > .opt { display: flex; } }
@container w (max-width: 330px) { .tp.all .nums > .spd { display: flex; } }
@container w (max-height: 92px) { .say span { display: none; } .big .row { display: none; } }
</style>
