<script setup lang="ts">
/**
 * One person's body on a crew card: heart line and the four vitals as icons, in three sizes.
 * `row`: one line. `card`: heart line above the icons. `large`: a taller line and a bar for each vital.
 * The card around it sets the width, and `--trace-bg` if its background is not the usual panel colour.
 */
import { computed, ref } from 'vue';
import HeartLine from './HeartLine.vue';
import TlBar from './TlBar.vue';
import { IC, type Row } from '../../../shared/telemetry/live-model';
import { heartState, vitalList } from '../../../shared/telemetry/vitals';

const props = defineProps<{
  row: Pick<Row, 'heartRate' | 'condition' | 'signal' | 'health' | 'oxygen' | 'hunger' | 'thirst'>;
  size: 'row' | 'card' | 'large';
  /** Someone can see it. */
  running: boolean;
}>();

const heart = computed(() => heartState(props.row));
const vitals = computed(() => vitalList(props.row));
const said = computed(() => (heart.value.mode === 'flat' ? 'Heart rate 0, dead' : heart.value.bpm === null ? 'Heart rate: no reading' : `Heart rate ${heart.value.bpm} beats a minute`));

const icon = ref<SVGElement | null>(null);
const beat = (scale: number) => {
  if (icon.value) icon.value.style.transform = `scale(${scale})`;
};
</script>

<template>
  <div class="cv" :class="size">
    <div class="pulse" :class="[heart.level, heart.mode]" role="img" :aria-label="said">
      <span class="num">
        <svg ref="icon" class="tl-ic ht" viewBox="0 0 24 24"><path :d="IC.heart" /></svg>
        <b>{{ heart.bpm ?? '—' }}</b>
      </span>
      <HeartLine class="line" :heart="heart" :running="running" @pulse="beat" />
    </div>
    <ul>
      <li v-for="v in vitals" :key="v.key" :class="v.level" :data-vital="v.key" :title="v.label">
        <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[v.icon]" /></svg>
        <span class="sr">{{ v.label }}</span>
        <TlBar v-if="size === 'large'" :pct="v.pct" :tone="v.level" />
        <b>{{ v.pct === null ? '—' : `${v.pct}%` }}</b>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.cv { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cv.row { flex-direction: row; align-items: center; gap: 10px; }
ul { list-style: none; margin: 0; padding: 0; min-width: 0; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.pulse { --c: var(--tl-acc); display: flex; align-items: center; gap: 4px; min-width: 0; }
.row .pulse { flex: 1; }
.pulse.warn { --c: var(--tl-warn); }
.pulse.bad { --c: var(--tl-bad); }
.pulse.na { --c: var(--tl-faint); }
/* room for three digits, so that the line never moves */
.num { flex: none; display: flex; align-items: center; gap: 4px; width: 6.2ch; font-size: 13px; line-height: 1; }
.num b { font-weight: 700; color: var(--tl-strong); }
.warn .num b, .bad .num b, .na .num b { color: var(--c); }
.ht { width: 12px; height: 12px; color: var(--c); fill: currentColor; will-change: transform; }
.na .ht { fill: none; }
.line { flex: 1; height: 22px; color: var(--c); }
.card .num { font-size: 18px; }
.card .ht { width: 15px; height: 15px; }
.card .line { height: 30px; }
.large .num { font-size: 28px; gap: 6px; }
.large .ht { width: 22px; height: 22px; }
.large .line { height: 56px; }

li { display: flex; align-items: center; gap: 3px; min-width: 0; color: var(--tl-dim); }
li b { font-size: 11.5px; font-weight: 600; color: var(--tl-text); font-variant-numeric: tabular-nums; }
li .tl-ic { flex: none; width: 13px; height: 13px; }
li.warn, li.warn b { color: var(--tl-warn); }
li.bad, li.bad b { color: var(--tl-bad); }
.row ul { flex: none; display: flex; gap: 8px; }
/* room for "100%", so that nothing moves as the numbers change */
.row li b { width: 4.2ch; }
.card ul { display: flex; justify-content: space-between; gap: 6px; }
.card li .tl-ic { width: 15px; height: 15px; }
.card li b { font-size: 12.5px; }
.large ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 18px; }
.large li { gap: 8px; }
.large li .tl-ic { width: 17px; height: 17px; }
.large li .tl-bar { flex: 1; height: 6px; }
.large li b { width: 5ch; text-align: right; font-size: 13px; }
</style>
