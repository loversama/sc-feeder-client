<script setup lang="ts">
/**
 * One member row of the in-game overlay (same rules and look as the website preview's OverlayMemberRow):
 *  - health bar coloured on a ramp: brand violet when healthy, amber, orange, red when critical
 *  - downed: no empty bar; a hatched amber strip and "needs revive" instead (health is unknown)
 *  - dead: greyed name, red label, no bar fill
 *  - "you" marker for the viewer
 */
import { computed, ref } from 'vue';
import { LOW_HEALTH, type Fx } from '../../../shared/overlay/overlay-effects';
import { blink, shake, tint, useReplay } from './useOverlayFx';
import type { OverlayMember } from '../../../shared/overlay/overlay-resolve';
import { healthColor, worn } from '../../../shared/overlay/overlay-format';
import PartyWordTag from './PartyWord.vue';
import MissileRing from './MissileRing.vue';
import type { PartyWord } from '../../../shared/overlay/party-words';

const props = withDefaults(defineProps<{ member: OverlayMember; compact?: boolean; nested?: boolean; self?: boolean; /** in-game overlays only, with effects on */ fx?: Fx; calm?: boolean; /** one is coming at their ship */ missile?: boolean; word?: PartyWord; /** left the party: the row stays for the word, without values */ gone?: boolean }>(), { compact: false, nested: false, self: false, fx: undefined, calm: false, word: undefined, gone: false });

const row = ref<Element | null>(null);
const hurt = ref<Element | null>(null);
const fallen = ref<Element | null>(null);
useReplay(() => props.fx?.health?.n, hurt, (el) => {
  const h = props.fx!.health!;
  if (!props.calm) shake(row.value!, h.strength === 2 ? 3 : 2);
  if (props.calm || !h.blink) tint(el);
  else blink(el, 2, 320, h.strength === 2 ? 1 : 0.8);
});
useReplay(() => props.fx?.down?.n, fallen, (el) => (props.calm || !props.fx!.down!.blink ? tint(el, 0.8) : blink(el, 1, 900, 1)));
const low = computed(() => !!props.fx && props.member.health !== null && props.member.health < LOW_HEALTH && (props.member.status === 'foot' || props.member.status === 'ship'));

const ROLE: Record<string, string> = { PILOT: 'Pilot', COPILOT: 'Co-pilot', TURRET: 'Turret', GUNNER: 'Gunner', ENGINEER: 'Engineer' };
const STATUS: Record<string, { label: string; tone: string }> = {
  foot: { label: 'On foot', tone: 'dim' },
  ship: { label: 'Seated', tone: 'dim' },
  downed: { label: 'Downed', tone: 'warn' },
  dead: { label: 'Dead', tone: 'bad' },
  offline: { label: 'Offline', tone: 'faint' },
};
const m = computed(() => props.member);
const status = computed(() => (m.value.status === 'ship' && m.value.crewRole && ROLE[m.value.crewRole] ? { label: ROLE[m.value.crewRole], tone: 'dim' } : STATUS[m.value.status] ?? STATUS.foot));
const o2 = computed(() => (m.value.o2 === null || m.value.o2 >= 35 ? null : m.value.o2 < 15 ? 'bad' : 'warn'));
const fill = computed(() => {
  if (m.value.status === 'dead' || m.value.status === 'offline' || m.value.health === null) return null;
  return { width: `${m.value.health}%`, background: worn(healthColor(m.value.health)) };
});
</script>

<template>
  <div ref="row" class="mrow" :class="{ compact, nested, self, gone, inactive: m.status === 'offline' || m.status === 'dead' }">
    <div class="line">
      <span v-if="self" class="you">You</span>
      <span class="who"><span class="name">{{ m.name }}</span><PartyWordTag v-if="word" :key="word.id" :word="word" /></span>
      <span v-if="o2" class="lbl" :class="o2">O2 {{ Math.round(m.o2!) }}%</span>
      <!-- in the label's place, so that the row keeps its height and the name its room -->
      <span v-if="!gone" class="slot"><span class="lbl" :class="[status.tone, { away: missile }]">{{ status.label }}</span><MissileRing v-if="missile" :calm="calm" class="on-label" /></span>
    </div>
    <div v-if="m.status === 'downed'" class="downed"><span>Needs revive</span></div>
    <div v-else class="bar"><i v-if="fill" :style="fill" /></div>
    <i v-if="low" class="low fx-beat" :class="{ calm }" data-fx="low" />
    <i v-if="fx?.health" ref="hurt" class="hit" data-fx="health" />
    <i v-if="fx?.down" ref="fallen" class="hit" data-fx="down" />
  </div>
</template>

<style scoped>
.mrow {
  position: relative;
  padding: 6px 10px 7px;
  background: rgba(11, 11, 14, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.mrow.compact {
  padding: 3px 8px 4px;
}
.mrow.self {
  border-left: 2px solid var(--th-acc, rgb(132, 132, 252));
}
/* in a ship's box already: no box or line of its own ("You" says who you are) */
.mrow.nested {
  padding: 3px 10px 5px;
  background: none;
  border: 0;
}
.mrow.nested.compact {
  padding: 2px 8px 3px;
}
.mrow.inactive .name {
  color: #6c6c7a;
}
/* the row keeps its height */
.mrow.gone .bar {
  visibility: hidden;
}
.line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
/* the name gives way, never the word beside it */
.who {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: #ececf1;
}
.compact .name {
  font-size: 12px;
}
.you {
  flex: none;
  padding: 0 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--th-on-acc, #0b0b0e);
  background: var(--th-acc, rgb(132, 132, 252));
  align-self: center;
}
.slot {
  flex: none;
  position: relative;
}
.lbl.away {
  visibility: hidden;
}
.on-label {
  position: absolute;
  right: 0;
  top: 50%;
  margin-top: -8px;
}
.lbl {
  flex: none;
  white-space: nowrap;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #a1a1ae;
}
.lbl.faint {
  color: #6c6c7a;
}
.lbl.warn {
  color: #fbbf24;
}
.lbl.bad {
  color: #f87171;
}
.bar {
  position: relative;
  margin-top: 5px;
  height: 4px;
  background: rgba(255, 255, 255, 0.08);
}
.compact .bar {
  margin-top: 3px;
  height: 3px;
}
.bar i {
  position: absolute;
  inset: 0 auto 0 0;
}
.downed {
  margin-top: 3px;
  height: 8px;
  display: flex;
  align-items: center;
  /* Static hatch (no animation): health is unknown while downed. */
  background: repeating-linear-gradient(-45deg, rgba(251, 191, 36, 0.35) 0 3px, transparent 3px 6px);
}
.downed span {
  margin-left: auto;
  padding-left: 6px;
  background: rgba(11, 11, 14, 0.88);
  font-size: 9px;
  line-height: 8px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #fbbf24;
}
.hit,
.low {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
}
/* over the whole row, the name stays readable through it */
.hit {
  background: rgba(239, 68, 68, 0.42);
  box-shadow: inset 0 0 0 1px #f87171;
}
.low {
  box-shadow: inset 0 0 0 1px #f87171, inset 0 0 14px rgba(239, 68, 68, 0.6);
  opacity: 0.25;
}
:global(html[data-beat='1'] .fx-beat) {
  opacity: 0.55;
}
:global(html[data-beat='2'] .fx-beat) {
  opacity: 0.9;
}
.low.calm {
  opacity: 0.8;
}
</style>
