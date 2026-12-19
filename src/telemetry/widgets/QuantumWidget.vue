<script setup lang="ts">
/** Quantum drive: spool and calibration before a jump; time, distance and progress during it. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { clockTime, pc } from '../../../shared/telemetry/live-model';
import { driveText, etaText, farText, lightText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { local, ship, now } = useTelemetry();
const q = computed(() => local.value?.quantum ?? null);
const jumping = computed(() => q.value?.phase === 'travelling');
const text = computed(() => (q.value ? driveText(q.value) : { title: '', hint: '' }));
const far = computed(() => farText(q.value?.distance ?? null));
const arrival = computed(() => (q.value?.eta != null ? clockTime(now.value + q.value.eta * 1000) : '—'));
const TAG = { travelling: 'In transit', aligning: 'Aligning', cooldown: 'Cooldown', idle: 'NAV', off: 'Off', unknown: '' } as const;
</script>

<template>
  <TlPanel title="Quantum" :tag="q ? TAG[q.phase] : ''">
    <div v-if="q && jumping" class="qj">
      <div class="eta"><span class="tl-k">Arriving in</span><b class="tl-v">{{ etaText(q.eta) }}</b></div>
      <div class="side">
        <div class="c"><span class="tl-k">Distance left</span><b class="tl-v">{{ far[0] }}<small>{{ far[1] }}</small></b></div>
        <div class="c"><span class="tl-k">Speed</span><b class="tl-v">{{ lightText(q.speed) }}</b></div>
        <div class="c opt"><span class="tl-k">At</span><b class="tl-v">{{ arrival }}</b></div>
      </div>
      <div class="way" role="img" :aria-label="`${Math.round(q.progress ?? 0)} percent of the way`">
        <div class="rail"><i :style="{ transform: `scaleX(${(q.progress ?? 0) / 100})` }" /></div>
        <svg viewBox="0 0 24 24" :style="{ left: `${q.progress ?? 0}%` }"><path d="M21 12 5 19l3.4-7L5 5z" /></svg>
        <div class="ends"><span>{{ Math.round(q.progress ?? 0) }}%</span><b>{{ q.target || 'Destination not reported' }}</b></div>
      </div>
    </div>
    <div v-else-if="q" class="qi" :class="{ off: q.phase === 'off' }">
      <div class="say"><b class="tl-v">{{ text.title }}</b><span v-if="text.hint">{{ text.hint }}</span></div>
      <div class="g"><span class="tl-k">Spool</span><TlBar :pct="q.spool" /><b class="tl-v">{{ pc(q.spool) }}</b></div>
      <div class="g"><span class="tl-k">Calibration</span><TlBar :pct="q.calibration" /><b class="tl-v">{{ pc(q.calibration) }}</b></div>
    </div>
    <NeedsOwnGame v-else :text="ship ? 'This ship reports no quantum drive.' : 'Jump time, distance and spool show here in a ship.'" />
  </TlPanel>
</template>

<style scoped>
.qj { height: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; gap: clamp(6px, 5cqh, 20px) clamp(14px, 5cqw, 48px); align-items: center; }
.eta { display: flex; flex-direction: column; }
.eta .tl-v { font-size: clamp(30px, min(38cqh, 15cqw), 104px); line-height: 0.98; letter-spacing: -0.03em; }
.side { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 8px 16px; min-width: 0; }
.c { display: flex; flex-direction: column; min-width: 0; }
.c .tl-v { font-size: clamp(15px, min(14cqh, 4.6cqw), 32px); line-height: 1.15; }
.way { position: relative; grid-column: 1 / -1; padding-top: 12px; }
.rail { height: 4px; background: var(--tl-track); }
.rail i { display: block; height: 100%; background: var(--tl-acc); transform-origin: 0 50%; }
.way svg { position: absolute; top: 4px; width: 20px; height: 20px; margin-left: -10px; fill: var(--tl-strong); stroke: var(--tl-panel); stroke-width: 2; paint-order: stroke; }
.ends { display: flex; justify-content: space-between; gap: 12px; margin-top: 8px; font-size: 12.5px; color: var(--tl-dim); }
.ends b { font-weight: 600; color: var(--tl-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.qi { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto auto; gap: clamp(4px, 5cqh, 18px); }
.say { display: flex; flex-direction: column; justify-content: center; min-height: 0; }
.say .tl-v { font-size: clamp(18px, min(20cqh, 8cqw), 42px); line-height: 1.1; }
.say span { color: var(--tl-dim); font-size: clamp(12.5px, 8cqh, 16px); }
.g { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; align-items: center; gap: 10px; }
.g .tl-v { min-width: 4.1ch; text-align: right; font-size: clamp(13px, 10cqh, 20px); line-height: 1.15; }
.g :deep(.tl-bar) { height: clamp(6px, 7cqh, 14px); }
.off .say .tl-v { color: var(--tl-dim); }

@container w (max-width: 420px) { .opt { display: none; } .side { grid-template-columns: minmax(0, 1fr); } }
@container w (max-height: 92px) { .ends { display: none; } .say span { display: none; } .eta .tl-v { font-size: clamp(26px, 50cqh, 46px); } }
/* low and wide: words beside the bars */
@container w (max-height: 100px) and (min-width: 380px) { .qi { grid-template-columns: auto minmax(0, 1fr); grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 2px 24px; } .say { grid-row: 1 / -1; } }
</style>
