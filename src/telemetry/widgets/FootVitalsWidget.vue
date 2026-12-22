<script setup lang="ts">
/**
 * Your body while on foot: health, oxygen, water and food as four rings that never move, heart rate with its trace
 * and the body temperature under them. One that runs low takes its colour where it stands.
 */
import { computed, ref } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import HeartLine from '../parts/HeartLine.vue';
import { IC, lvlTemp } from '../../../shared/telemetry/live-model';
import { heartState, panelTone, vitalList } from '../../../shared/telemetry/vitals';
import { useTelemetry } from '../useTelemetry';

const { row, own, looking, state } = useTelemetry();
// with your game closed nothing is read: a death from earlier says nothing about now
const off = computed(() => own.value && state.value !== 'live');
const heart = computed(() => (off.value ? { mode: 'none' as const, bpm: null, level: 'na' as const } : heartState(row.value)));
const vitals = computed(() => vitalList(off.value ? { health: null, oxygen: null, hunger: null, thirst: null } : row.value));
const temp = computed(() => {
  const c = off.value ? 0 : row.value.bodyTemp;
  return { c, level: lvlTemp(c) };
});
const tone = computed(() => (off.value ? 'acc' : panelTone(row.value, heart.value, vitals.value)));
/** The worst of them in words, and how many more: "Water 12% +2". */
const worst = computed(() => {
  const low = vitals.value.filter((v) => v.level === 'warn' || v.level === 'bad').sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  return low.length ? `${low[0].label} ${low[0].pct}%${low.length > 1 ? ` +${low.length - 1}` : ''}` : '';
});
const tag = computed(() => worst.value || (own.value ? '' : row.value.name));

// three quarters of a circle of radius 42
const LEN = 2 * Math.PI * 42;
const dash = (pct: number) => `${(LEN * 0.75 * Math.max(0, Math.min(100, pct))) / 100} ${LEN}`;

const icon = ref<SVGElement | null>(null);
const beat = (scale: number) => {
  if (icon.value) icon.value.style.transform = `scale(${scale})`;
};
</script>

<template>
  <TlPanel title="Vitals" :tag="tag" :tone="tone">
    <div class="fv">
      <ul class="rings">
        <li v-for="v in vitals" :key="v.key" :class="v.level" :data-vital="v.key">
          <div class="dial">
            <svg class="arc" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="42" class="trk" :stroke-dasharray="dash(100)" transform="rotate(135 50 50)" />
              <circle v-if="v.pct" cx="50" cy="50" r="42" class="lit" :stroke-dasharray="dash(v.pct)" transform="rotate(135 50 50)" />
            </svg>
            <div class="mid">
              <svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[v.icon]" /></svg>
              <b>{{ v.pct ?? '—' }}<small v-if="v.pct !== null">%</small></b>
            </div>
          </div>
          <span class="tl-k">{{ v.label }}</span>
        </li>
      </ul>
      <div class="tl-cells under">
        <div class="heart" :class="heart.level" data-vital="heart">
          <span class="tl-k">Heart rate</span>
          <b class="tl-v v-total" :class="heart.level"><svg ref="icon" class="tl-ic ht" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC.heart" /></svg>{{ heart.bpm ?? '—' }}<small v-if="heart.bpm !== null">bpm</small></b>
          <HeartLine class="line" :heart="heart" :running="looking" @pulse="beat" />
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
.fv { height: 100%; display: flex; flex-direction: column; gap: var(--tl-block, 11px); min-height: 0; overflow: hidden auto; }
.rings { flex: none; list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.rings li { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; --c: var(--tl-data); }
.rings li.warn { --c: var(--tl-warn); }
.rings li.bad { --c: var(--tl-bad); }
.dial { position: relative; width: min(100%, 84px); aspect-ratio: 1; }
.arc { display: block; width: 100%; height: 100%; }
.trk, .lit { fill: none; stroke-width: 7; }
.trk { stroke: var(--tl-track); }
.lit { stroke: var(--c); }
.mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; gap: 3px; }
.mid .tl-ic { width: 14px; height: 14px; color: var(--tl-dim); }
.mid b { font-size: 19px; color: var(--tl-strong); }
.mid small { font-size: 11px; color: var(--tl-dim); }
.warn .mid b, .bad .mid b { color: var(--c); }
.under { flex: 1; min-height: 62px; grid-template-columns: minmax(0, 1fr) 116px; }
.heart { display: flex; flex-direction: column; gap: 4px; --c: var(--tl-acc); --hi: var(--tl-acc-hi); }
.heart.warn { --c: var(--tl-warn); --hi: var(--tl-warn); }
.heart.bad { --c: var(--tl-bad); --hi: var(--tl-bad); }
.heart .tl-v { display: flex; align-items: center; }
.heart .tl-v .ht { color: var(--c); }
.heart.warn .tl-v { color: var(--tl-warn); }
.heart.bad .tl-v { color: var(--tl-bad); }
.heart small { align-self: flex-end; margin-bottom: 3px; }
.ht { width: 20px; height: 20px; margin-right: 8px; fill: currentColor; color: var(--c); will-change: transform; }
.line { flex: 1; min-height: 0; max-height: 56px; color: var(--c); }
.temp { display: flex; flex-direction: column; gap: 4px; }
/* a small window: smaller rings, then no trace */
@container w (max-height: 190px) { .dial { width: min(100%, 62px); } .mid b { font-size: 15px; } .mid .tl-ic { display: none; } .fv { gap: 6px; } }
@container w (max-height: 150px) { .line { display: none; } }
@container w (max-width: 300px) { .under { grid-template-columns: minmax(0, 1fr) 84px; } .rings .tl-k { letter-spacing: 0; } }
</style>
