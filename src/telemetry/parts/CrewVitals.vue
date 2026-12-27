<script setup lang="ts">
/**
 * One person's body on a crew card: pulse with its short line, and the vitals as icon and number.
 * It fills the box the card gives it and lays itself out by that box (give it a height):
 *   from 150 x 34   two lines, numbers without %
 *   from 250 x 40   the same, larger
 *   from 340 wide   one line, when it is lower than 40
 *   from 250 x 80   large: a taller line and a bar for each vital
 * A value that is not known is left out. The card sets `--trace-bg` if its background is not the panel colour.
 */
import { computed, ref } from 'vue';
import HeartLine from './HeartLine.vue';
import TlBar from './TlBar.vue';
import { IC, type Row } from '../../../shared/telemetry/live-model';
import { heartState, vitalList } from '../../../shared/telemetry/vitals';

const props = defineProps<{
  row: Pick<Row, 'heartRate' | 'condition' | 'signal' | 'health' | 'oxygen' | 'hunger' | 'thirst'>;
  /** Someone can see it. */
  running: boolean;
}>();

const heart = computed(() => heartState(props.row));
const vitals = computed(() => vitalList(props.row).filter((v) => v.pct !== null));
const said = computed(() => (heart.value.mode === 'flat' ? 'Heart rate 0, dead' : heart.value.bpm === null ? 'Heart rate: no reading' : `Heart rate ${heart.value.bpm} beats a minute`));

const icon = ref<SVGElement | null>(null);
const beat = (scale: number) => {
  if (icon.value) icon.value.style.transform = `scale(${scale})`;
};
</script>

<template>
  <div class="cv">
    <div class="in">
      <div class="pulse" :class="[heart.level, heart.mode]" role="img" :aria-label="said">
        <span class="num">
          <svg ref="icon" class="tl-ic ht" viewBox="0 0 24 24"><path :d="IC.heart" /></svg>
          <b>{{ heart.bpm }}</b>
        </span>
        <HeartLine class="line" :heart="heart" :running="running" @pulse="beat" />
      </div>
      <ul>
        <li v-for="v in vitals" :key="v.key" :class="v.level" :data-vital="v.key" :title="v.label">
          <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[v.icon]" /></svg>
          <span class="sr">{{ v.label }}</span>
          <TlBar :pct="v.pct" :tone="v.level" />
          <b>{{ v.pct }}<i>%</i></b>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.cv { container: cv / size; width: 100%; height: 100%; min-width: 0; min-height: 34px; }
.in { height: 100%; display: flex; flex-direction: column; justify-content: center; gap: 2px; min-width: 0; }
ul { list-style: none; margin: 0; padding: 0; min-width: 0; display: flex; justify-content: space-between; gap: 3px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.pulse { --c: var(--tl-heart); display: flex; align-items: center; gap: 4px; min-width: 0; }
.pulse.warn { --c: var(--tl-warn); }
.pulse.bad { --c: var(--tl-bad); }
.pulse.na { --c: var(--tl-faint); }
/* room for three digits, so that the line never moves */
.num { flex: none; display: flex; align-items: center; gap: 4px; width: 5.6ch; font-size: 12px; line-height: 1; }
.num b { font-weight: 700; color: var(--tl-strong); font-variant-numeric: tabular-nums; }
.warn .num b, .bad .num b { color: var(--c); }
.ht { width: 11px; height: 11px; color: var(--c); fill: currentColor; will-change: transform; }
.na .ht { fill: none; }
.line { flex: 1; height: 18px; color: var(--c); }

li { display: flex; align-items: center; gap: 2px; min-width: 0; color: var(--tl-dim); line-height: 1; }
li b { font-size: 10.5px; font-weight: 600; color: var(--tl-text); font-variant-numeric: tabular-nums; }
li i { display: none; font-style: normal; }
li .tl-ic { flex: none; width: 11px; height: 11px; }
li .tl-bar { display: none; }
li.warn, li.warn b { color: var(--tl-warn); }
li.bad, li.bad b { color: var(--tl-bad); }

@container cv (min-width: 250px) and (min-height: 40px) {
  .in { gap: 3px; }
  .num { font-size: 15px; }
  .ht { width: 13px; height: 13px; }
  .line { height: 22px; }
  li { gap: 3px; }
  li b { font-size: 12px; }
  li i { display: inline; }
  li .tl-ic { width: 14px; height: 14px; }
}
/* wide and low: one line */
@container cv (min-width: 340px) and (max-height: 39px) {
  .in { flex-direction: row; align-items: center; gap: 10px; }
  .pulse { flex: 1; }
  .line { height: 22px; }
  ul { flex: none; gap: 8px; }
  li i { display: inline; }
  /* room for "100%", so that nothing moves as the numbers change */
  li b { width: 4.2ch; font-size: 11.5px; }
}
@container cv (min-width: 250px) and (min-height: 80px) {
  .in { gap: 6px; }
  .num { font-size: 22px; gap: 6px; }
  .ht { width: 18px; height: 18px; }
  .line { height: 30px; }
  ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 16px; }
  li { gap: 6px; }
  li .tl-ic { width: 15px; height: 15px; }
  li .tl-bar { display: block; flex: 1; height: 5px; }
  li b { width: 4.6ch; text-align: right; }
}
</style>
