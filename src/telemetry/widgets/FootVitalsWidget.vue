<script setup lang="ts">
/**
 * Your body while on foot: health, oxygen, water and food as four rings that never move, heart rate with its trace
 * and the body temperature under them. One that runs low takes its colour where it stands. In a low box the rings are
 * four lines with bars. Wherever it is low, the heart, its trace and the temperature share one row: the trace is
 * never left out, and nothing here ever scrolls.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import HeartLine from '../parts/HeartLine.vue';
import VitalMark from '../parts/VitalMark.vue';
import { lvlTemp } from '../../../shared/telemetry/live-model';
import { heartState, panelTone, vitalList } from '../../../shared/telemetry/vitals';
import { useTelemetry } from '../useTelemetry';

const { row, own, looking, state } = useTelemetry();
const box = ref<HTMLElement | null>(null);
/** Under the height the rings are whole in. */
const low = ref(false);
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (!box.value || typeof ResizeObserver !== 'function') return;
  (sized = new ResizeObserver(([e]) => (low.value = e.contentRect.height > 0 && e.contentRect.height < 136))).observe(box.value);
});
onBeforeUnmount(() => sized?.disconnect());
// with your game closed nothing is read: a death from earlier says nothing about now
const off = computed(() => own.value && state.value !== 'live');
const heart = computed(() => (off.value ? { mode: 'none' as const, bpm: null, level: 'na' as const } : heartState(row.value)));
const vitals = computed(() => vitalList(off.value ? { health: null, oxygen: null, hunger: null, thirst: null } : row.value));
const temp = computed(() => {
  const c = off.value ? 0 : row.value.bodyTemp;
  return { c, level: lvlTemp(c) };
});
const tone = computed(() => (off.value ? 'acc' : panelTone(row.value, heart.value, vitals.value)));
/** The worst of them in words, and how many more: "Water 12% +2", "Heart rate 128". */
const worst = computed(() => {
  const low = vitals.value.filter((v) => v.level === 'warn' || v.level === 'bad').sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  const all = low.map((v) => `${v.label} ${v.pct}%`);
  if (heart.value.level === 'warn' || heart.value.level === 'bad') all.push(`Heart rate ${heart.value.bpm}`);
  return all.length ? `${all[0]}${all.length > 1 ? ` +${all.length - 1}` : ''}` : '';
});
const tag = computed(() => worst.value || (own.value ? '' : row.value.name));
</script>

<template>
  <TlPanel title="Vitals" :tag="tag" :tone="tone">
    <div ref="box" class="fv" :class="{ low }">
      <div class="rings">
        <VitalMark v-for="v in vitals" :key="v.key" :kind="v.key" :value="v.pct" :level="v.level" :shape="low ? 'row' : 'ring'" />
      </div>
      <div class="tl-cells under">
        <div class="pulse" :class="heart.level">
          <VitalMark kind="heart" :value="heart.bpm" :level="heart.level" />
          <HeartLine class="line" :heart="heart" :running="looking" />
        </div>
        <div class="temp" data-vital="temperature">
          <span class="tl-k">Body temp</span>
          <b class="tl-v v-cell" :class="temp.level">{{ temp.c ? temp.c.toFixed(1) : '—' }}<small v-if="temp.c">°C</small></b>
        </div>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.fv { height: 100%; display: flex; flex-direction: column; gap: var(--tl-block, 11px); min-height: 0; overflow: hidden; }
/* the rings grow with the room up to 110 px, then it ends: nothing here is stretched */
.rings { --vm-size: clamp(62px, min(21cqw, max(34cqh, 72px), 100cqh - 96px), 110px); flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.under { flex: none; grid-template-columns: minmax(0, 1fr) 116px; }
.pulse { --vm-size: 20px; --vm-font: 32px; --c: var(--tl-heart); --hi: var(--tl-heart-hi); display: flex; flex-direction: column; gap: 4px; }
.pulse.warn { --c: var(--tl-warn); --hi: var(--tl-warn); }
.pulse.bad { --c: var(--tl-bad); --hi: var(--tl-bad); }
.line { height: clamp(30px, 24cqh, 90px); color: var(--c); }
.temp { display: flex; flex-direction: column; gap: 4px; }
/* little height: a smaller number, and the trace runs beside it */
@container w (max-height: 220px) {
  .pulse { --vm-font: 20px; flex-direction: row; align-items: center; gap: 10px; }
  .pulse :deep(.vm) { flex: none; }
  .fv { gap: 6px; }
  .line { flex: 1; min-width: 74px; height: 28px; }
  .under { grid-template-columns: minmax(0, 1fr) auto; }
}
/* the low form */
.fv.low { gap: 4px; }
.low .under > div { padding-block: 3px; }
.low .rings :deep(.vm-row) { gap: 1px 8px; }
.low .rings { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 14px; --vm-size: 16px; }
.low .under { grid-template-columns: minmax(0, 1fr) auto; }
.low .temp { justify-content: center; gap: 0; white-space: nowrap; }
/* room for it all on one line */
@container w (min-width: 440px) { .low .temp { flex-direction: row; align-items: center; gap: 8px; } }
/* too narrow for the trace beside the word: the icon alone says which number it is */
@container w (max-width: 280px) { .pulse :deep(.w) { display: none; } }
/* narrow: the temperature takes what its words need */
@container w (max-width: 340px) { .under { grid-template-columns: minmax(0, 1fr) auto; } .low .under > div, .under > div { padding-inline: 8px; } .pulse { gap: 8px; } }
@container w (max-width: 300px) { .rings :deep(.w) { letter-spacing: 0; } }
</style>
