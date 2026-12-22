<script setup lang="ts">
/**
 * Your body while on foot: a heart monitor, then health, oxygen, water, food and temperature as small icon rows.
 * One that runs low leaves the rows and becomes large and coloured.
 */
import { computed, ref } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlRing from '../parts/TlRing.vue';
import TlBar from '../parts/TlBar.vue';
import HeartTrace from '../parts/HeartTrace.vue';
import { IC, lvlTemp } from '../../../shared/telemetry/live-model';
import { FPS, heartState, panelTone, vitalList } from '../../../shared/telemetry/vitals';
import { useTelemetry } from '../useTelemetry';

const { row, own, looking } = useTelemetry();
// The slower rate until the app says the graphics card is drawing.
const fps = ref<number>(FPS.software);
void window.voidlogTelemetry?.accelerated?.().then((yes) => yes && (fps.value = FPS.accelerated)).catch(() => {});
const heart = computed(() => heartState(row.value));
const vitals = computed(() => vitalList(row.value));
const low = computed(() => vitals.value.filter((v) => v.level === 'warn' || v.level === 'bad'));
const fine = computed(() => vitals.value.filter((v) => v.level === 'ok' || v.level === 'na'));
const temp = computed(() => ({ c: row.value.bodyTemp, level: lvlTemp(row.value.bodyTemp) }));
const tone = computed(() => panelTone(row.value, heart.value, vitals.value));
</script>

<template>
  <TlPanel title="Vitals" :tag="own ? '' : row.name" :tone="tone">
    <div class="fv" :class="{ alarm: low.length }">
      <HeartTrace class="hb" :heart="heart" :running="looking" :fps="fps" />
      <div class="body">
        <ul v-if="low.length" class="low" :class="`n${low.length}`">
          <li v-for="v in low" :key="v.key" :class="v.level" :data-vital="v.key">
            <TlRing class="ring" :pct="v.pct" :tone="v.level" :label="v.label" aria-hidden="true" />
            <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[v.icon]" /></svg>
            <span class="sr">{{ v.label }}</span><b class="tl-v" :class="v.level">{{ v.pct }}%</b><TlBar :pct="v.pct" :tone="v.level" />
          </li>
        </ul>
        <ul class="fine">
          <li v-for="v in fine" :key="v.key" :class="v.level" :data-vital="v.key" :title="v.label">
            <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[v.icon]" /></svg>
            <span class="sr">{{ v.label }}</span><TlBar :pct="v.pct" /><b class="tl-v">{{ v.pct === null ? '—' : `${v.pct}%` }}</b>
          </li>
          <li class="temp" :class="temp.level" data-vital="temperature" title="Body temperature">
            <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.thermo" /></svg>
            <span class="sr">Body temperature</span><b class="tl-v" :class="temp.level">{{ temp.c ? `${temp.c.toFixed(1)} °C` : '—' }}</b>
          </li>
        </ul>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.fv { height: 100%; display: flex; flex-direction: column; gap: clamp(6px, 3cqh, 18px); min-width: 0; }
.hb { flex: 1; }
.body { flex: none; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
ul { list-style: none; margin: 0; padding: 0; min-width: 0; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* fine: small and quiet */
.fine { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 18px; }
.fine li { display: grid; grid-template-columns: 16px minmax(0, 1fr) 5.2ch; align-items: center; gap: 8px; color: var(--tl-dim); }
.fine .tl-bar { height: 5px; }
.fine .tl-v { font-size: 12.5px; font-weight: 600; color: var(--tl-text); text-align: right; }
.fine .temp { grid-template-columns: 16px minmax(0, 1fr); }
.fine .temp .tl-v { text-align: left; }
.fine .temp.warn, .fine .temp.warn .tl-v { color: var(--tl-warn); }
.fine .temp.bad, .fine .temp.bad .tl-v { color: var(--tl-bad); }
.fine .temp.warn, .fine .temp.bad { grid-column: 1 / -1; }
.fine .temp.warn .tl-v, .fine .temp.bad .tl-v { font-size: 20px; }

/* low: large, coloured, on top */
/* always one row: at most four can be low */
.low { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.low li { min-width: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px 10px; padding: 8px 10px; background: color-mix(in srgb, currentColor 11%, transparent); box-shadow: inset 3px 0 0 currentColor; }
.low li.warn { color: var(--tl-warn); }
.low li.bad { color: var(--tl-bad); }
.low .tl-ic { width: 26px; height: 26px; }
.low .tl-v { font-size: 24px; line-height: 1.1; }
.low .tl-bar { grid-column: 1 / -1; height: 8px; }
.ring { display: none; }

/* room for rings */
@container w (min-height: 330px) and (min-width: 300px) {
  .low li { position: relative; display: flex; justify-content: center; padding: 8px 4px; box-shadow: none; }
  .low { grid-auto-columns: minmax(0, 170px); justify-content: center; }
  .ring { display: flex; flex: 1; --ring: min(100%, clamp(92px, 20cqh, 170px)); }
  .low li > .tl-ic { position: absolute; left: 8px; top: 8px; width: 20px; height: 20px; }
  .low li > .tl-v, .low li > .tl-bar { display: none; }
}
@container w (min-height: 420px) {
  .fine .tl-ic { width: 20px; height: 20px; }
  .fine li { grid-template-columns: 20px minmax(0, 1fr) 5.2ch; gap: 12px; }
  .fine { row-gap: 14px; }
  .fine .tl-bar { height: 7px; }
  .fine .tl-v { font-size: 15px; }
  .fine .temp { grid-template-columns: 20px minmax(0, 1fr); }
}
/* narrow and short: tighter low ones */
@container w (max-height: 329px) {
  .low { gap: 6px; }
  .low li { padding: 4px 6px; gap: 3px 6px; }
  .low .tl-ic { width: 20px; height: 20px; }
  .low .tl-v { font-size: 18px; }
  .low .tl-bar { height: 5px; }
}
/* low and wide: monitor beside the rows */
@container w (max-height: 240px) and (min-width: 460px) {
  .fv { flex-direction: row; gap: 18px; }
  .body { flex: 0 1 46%; justify-content: center; }
}
/* small widget: number, a thin trace, icons with values */
@container w (max-height: 190px) and (max-width: 459px) {
  .fv.alarm .hb :deep(.strip) { min-height: 0; }
  .fv { gap: 6px; }
  .hb { flex-direction: row; align-items: center; gap: 12px; }
  .hb :deep(.strip) { flex: 1; align-self: stretch; height: auto; min-height: 28px; max-height: 90px; }
  .fine { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px 10px; }
  .fine .tl-bar { display: none; }
  .fine li, .fine .temp { grid-template-columns: 16px minmax(0, 1fr); gap: 5px; }
  .fine .tl-v { text-align: left; }
  .low { gap: 4px; }
  .low li { padding: 2px 5px; gap: 2px 4px; }
  .low .tl-ic { width: 16px; height: 16px; }
  .low .tl-v { font-size: 15px; }
  .low .tl-bar { display: none; }
  .body { gap: 4px; }
}
/* three or four low in a narrow box: two by two */
@container w (max-width: 339px) {
  .low.n3, .low.n4 { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container w (min-width: 460px) and (max-width: 759px) and (max-height: 240px) {
  .low.n3, .low.n4 { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
