<script setup lang="ts">
/**
 * The little ship panel's head: dial (top view + shield ring), model, crew count, hull and shields.
 * Used by the in-game overlay and by the Telemetry page's Org and Party views, which sets the --sh-* colours.
 */
import { computed } from 'vue';
import type { Fx } from '../../../shared/overlay/overlay-effects';
import { LOW_HULL, farAt, wayAt } from '../../../shared/overlay/overlay-effects';
import { shipLabel } from '../../../shared/overlay/overlay-format';
import { etaText, farText, jumpText } from '../../telemetry/widgets/local-format';
import type { OverlayShip } from '../../../shared/overlay/overlay-resolve';
import ShipDial from './ShipDial.vue';
import MissileRing from './MissileRing.vue';

const props = withDefaults(defineProps<{ /** one is coming, and the crew rows are not shown */ missile?: boolean; ship: OverlayShip; crew: number; /** crew names on one line, when the crew is folded away */ names?: string; compact?: boolean; /** in-game overlays only, with effects on */ fx?: Fx; calm?: boolean; now?: number; /** your own ship: no crew count */ own?: boolean }>(), { names: '', compact: false, fx: undefined, calm: false, now: 0, own: false });
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n)}%`);

/** NAV in one word, where the crew count stands. A number only when the game gives one (your own drive). */
const drive = computed(() => {
  const j = props.fx?.jump;
  if (!j) return '';
  if (j.trip.stage === 'idle') return 'NAV';
  if (j.trip.stage === 'ready') return 'Ready';
  if (j.trip.stage === 'aligning') return 'Aligning';
  if (j.trip.stage !== 'charging') return '';
  const [word, at] = (j.spool ?? 100) < 100 ? ['Spool', j.spool] : ['Cal', j.calibration];
  return at === undefined ? word : `${word} ${Math.round(at)}%`;
});

/** During a jump the panel is the trip itself, in the same box. */
const trip = computed(() => {
  const j = props.fx?.jump;
  const t = j?.trip;
  if (!t || (t.stage !== 'travelling' && t.stage !== 'arrived' && t.stage !== 'interrupted')) return null;
  const left = farAt(j!, props.now ?? j!.at);
  const [far, unit] = farText(left);
  const distance = left ? `${far} ${unit.replace('million', 'M')}` : '';
  const goal = t.target ? `${t.near ? 'near ' : ''}${t.target.name}` : '';
  // hull trouble is said during a jump too: the numbers it stands in for are covered
  const hurt = props.ship.hull !== null && props.ship.hull < LOW_HULL ? `Hull ${pct(props.ship.hull)}` : '';
  if (t.stage === 'arrived') return { stage: t.stage, title: 'Arrived', clock: '', way: 1, line: goal, hurt };
  if (t.stage === 'interrupted') return { stage: t.stage, title: 'Jump interrupted', clock: '', way: t.progress, line: distance ? `${distance} short${goal ? ` of ${goal}` : ''}` : goal, hurt };
  return {
    stage: t.stage,
    title: goal || 'Quantum travel',
    clock: t.eta === null ? '' : etaText(t.eta - Math.max(0, props.now - j!.at) / 1000),
    way: wayAt(j!, props.now),
    line: [distance, jumpText(t.speed)].filter(Boolean).join(' · '),
    hurt,
  };
});
</script>

<template>
  <div class="ship-head" :class="{ compact }">
    <ShipDial :class-name="ship.className" :faces="ship.faces" :shields="ship.shields" :hull="ship.hull" :size="compact ? 40 : 64" :fx="fx" :calm="calm" />
    <div class="ship-info" :class="{ jumping: trip }">
      <div class="ship-name">
        <span class="model" :title="shipLabel(ship.className).model">{{ shipLabel(ship.className).model }}</span>
        <span v-if="!drive" class="maker">{{ shipLabel(ship.className).maker }}</span>
        <span v-if="drive" class="crew-count drive" :class="{ away: missile }" data-test="drive">{{ drive }}</span>
        <span v-else-if="!own" class="crew-count" :class="{ away: missile }">{{ crew }} crew</span>
        <!-- the crew is folded away: on the ship, where the count stands -->
        <MissileRing v-if="missile" :calm="calm" class="on-count" />
      </div>
      <div class="ship-stats">
        <span><b>Hull</b> <em :class="{ bad: ship.hull !== null && ship.hull < 25 }">{{ pct(ship.hull) }}</em></span>
        <span><b>Shld</b> <em :class="{ bad: ship.shields !== null && ship.shields <= 0 && !fx?.quiet, off: ship.shields !== null && ship.shields <= 0 && fx?.quiet }">{{ pct(ship.shields) }}</em></span>
      </div>
      <div v-if="names" class="crew-inline">{{ names }}</div>
      <div v-if="trip" class="trip" :class="trip.stage" data-test="trip">
        <div class="t-top"><span class="t-to">{{ trip.stage === 'travelling' ? '→ ' : '' }}{{ trip.title }}</span><b v-if="trip.clock">{{ trip.clock }}</b></div>
        <div class="t-way" :class="{ unknown: trip.way === null }"><i :style="{ transform: `scaleX(${trip.way ?? 0})` }" /></div>
        <div class="t-line"><em v-if="trip.hurt">{{ trip.hurt }}</em><span>{{ trip.line }}</span></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ship-head { display: flex; gap: 10px; align-items: center; padding: 6px 10px 6px 6px; }
.ship-head.compact { padding: 3px 8px 3px 4px; gap: 8px; }
.ship-info { flex: 1; min-width: 0; position: relative; }
/* The trip lies over the model and numbers, centred on the dial: the box keeps its height. */
.ship-info.jumping > :not(.trip) { visibility: hidden; }
.trip { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 4px; white-space: nowrap; }
.t-top { display: flex; align-items: baseline; gap: 6px; font-size: 13px; font-weight: 700; }
.t-to { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.t-top b { flex: none; font-size: 17px; line-height: 17px; color: var(--sh-text, #fff); }
.t-way { height: 4px; background: rgba(255, 255, 255, 0.12); }
.t-way.unknown { background: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.2) 0 6px, transparent 6px 12px); }
.t-way i { display: block; height: 100%; background: var(--th-acc, #8484fc); transform-origin: left; }
.t-line { display: flex; gap: 8px; overflow: hidden; font-size: 11px; line-height: 13px; color: var(--sh-dim, #a1a1ae); }
.t-line span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.t-line em { font-style: normal; font-weight: 700; color: var(--sh-bad, #f87171); }
.arrived .t-to { color: #b4b4ff; }
.arrived .t-way i { background: #b4b4ff; }
.interrupted .t-to { color: #fbbf24; }
.interrupted .t-way i { background: #fbbf24; }
.compact .trip { gap: 2px; }
.compact .t-top { font-size: 11.5px; }
.compact .t-top b { font-size: 13px; line-height: 14px; }
.compact .t-way { height: 3px; }
.compact .t-line { font-size: 10px; line-height: 12px; }
.drive { color: #b4b4ff; }
.ship-name { display: flex; align-items: baseline; gap: 6px; }
.ship-stats b,
.maker,
.crew-count { font-size: 9.5px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; }
.model { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.maker { color: var(--sh-faint, #6c6c7a); }
.crew-count { margin-left: auto; color: var(--sh-dim, #a1a1ae); white-space: nowrap; }
.ship-stats { display: flex; gap: 10px; margin-top: 3px; }
.ship-stats span { white-space: nowrap; }
.ship-stats b { color: var(--sh-faint, #6c6c7a); margin-right: 2px; }
.ship-stats em { font-style: normal; font-size: 12px; font-weight: 600; color: var(--sh-text, #ececf1); }
.ship-stats em.bad { color: var(--sh-bad, #f87171); }
.ship-stats em.off { color: var(--sh-dim, #a1a1ae); }
.compact .ship-stats { margin-top: 1px; }
.crew-inline { margin-top: 3px; font-size: 11px; color: var(--sh-dim, #a1a1ae); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ship-name { position: relative; }
.away { visibility: hidden; }
.on-count { position: absolute; right: 0; top: 50%; margin-top: -8px; }
</style>
