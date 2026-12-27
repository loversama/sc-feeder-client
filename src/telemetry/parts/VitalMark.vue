<script setup lang="ts">
/**
 * One vital, the same on every page: its icon (the heart beats with the rate), the word and the value, in the
 * colour of its state. Unknown reads "—", never 0. Readable from 14px of icon; `--vm-size` sets the icon, or
 * the ring's width.
 *
 * ring: a gauge with icon and value inside, the word under it. cell: icon, word over value (side by side they
 * make a strip). row: word and value with a bar under them. icon: the icon alone, the rest on hover.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import TlBar from './TlBar.vue';
import { onBeatClock } from './beat-clock';
import { IC, type Level } from '../../../shared/telemetry/live-model';
import { beatRate, pulseScale } from '../../../shared/telemetry/heart-trace';

const props = withDefaults(
  defineProps<{
    kind: 'health' | 'oxygen' | 'water' | 'food' | 'heart';
    /** Percent, or beats a minute for the heart; null = no reading. */
    value: number | null;
    level: Level;
    shape?: 'ring' | 'cell' | 'row' | 'icon';
    word?: boolean;
  }>(),
  { shape: 'cell', word: true },
);

const WORDS = { health: 'Health', oxygen: 'Oxygen', water: 'Water', food: 'Food', heart: 'Heart' };
const ICONS = { health: 'cross', oxygen: 'o2', water: 'drop', food: 'food', heart: 'heart' };
const heart = computed(() => props.kind === 'heart');
const name = computed(() => WORDS[props.kind]);
const known = computed(() => (props.value === null ? null : Math.round(props.value)));
const unit = computed(() => (known.value === null ? '' : heart.value ? 'bpm' : '%'));
const said = computed(() => `${heart.value ? 'Heart rate' : name.value}: ${known.value === null ? 'no reading' : `${known.value}${heart.value ? ' beats a minute' : ' %'}`}`);

const R = 42;
const LEN = 2 * Math.PI * R;
const track = `${(LEN * 0.75).toFixed(2)} ${LEN.toFixed(2)}`;
const lit = computed(() => `${((LEN * 0.75 * Math.max(0, Math.min(100, known.value ?? 0))) / 100).toFixed(2)} ${LEN.toFixed(2)}`);

const icon = ref<SVGElement | null>(null);
let stop: (() => void) | null = null;
function beat(on: boolean): void {
  stop?.();
  stop = null;
  if (icon.value) icon.value.style.transform = '';
  if (!on || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let phase = 0;
  stop = onBeatClock((seconds) => {
    const rate = beatRate(props.value!);
    const passed = seconds * rate;
    phase = (phase + passed) % 1;
    // a beat that fell between two steps still shows
    if (icon.value) icon.value.style.transform = `scale(${pulseScale(phase < passed ? 0 : phase / rate)})`;
  });
}
watch(() => heart.value && !!props.value && props.value > 0, beat, { immediate: true, flush: 'post' });
onBeforeUnmount(() => stop?.());
</script>

<template>
  <div class="vm" :class="[`vm-${shape}`, level, { heart }]" role="img" :aria-label="said" :title="shape === 'icon' ? said : undefined" :data-vital="kind">
    <template v-if="shape === 'ring'">
      <div class="dial">
        <svg class="arc" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" :r="R" class="trk" :stroke-dasharray="track" transform="rotate(135 50 50)" />
          <circle v-if="!heart && known" cx="50" cy="50" :r="R" class="lit" :stroke-dasharray="lit" transform="rotate(135 50 50)" />
        </svg>
        <div class="mid">
          <svg ref="icon" class="ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[ICONS[kind]]" /></svg>
          <b>{{ known ?? '—' }}<small v-if="unit">{{ unit }}</small></b>
        </div>
      </div>
      <span v-if="word" class="w">{{ name }}</span>
    </template>
    <svg v-else-if="shape === 'icon'" ref="icon" class="ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[ICONS[kind]]" /></svg>
    <template v-else>
      <svg ref="icon" class="ic" viewBox="0 0 24 24" aria-hidden="true"><path :d="IC[ICONS[kind]]" /></svg>
      <span v-if="word" class="w">{{ name }}</span>
      <b class="n">{{ known ?? '—' }}<small v-if="unit">{{ unit }}</small></b>
      <TlBar v-if="shape === 'row' && !heart" class="bar" :pct="known" :tone="level" />
    </template>
  </div>
</template>

<style scoped>
.vm { --vm-col: var(--tl-strong); min-width: 0; color: var(--tl-strong); }
.vm.warn { --vm-col: var(--tl-warn); }
.vm.bad { --vm-col: var(--tl-bad); }
.vm.na { --vm-col: var(--tl-faint); }
.ic { flex: none; width: var(--vm-size, 18px); height: var(--vm-size, 18px); fill: none; stroke: var(--vm-col); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.heart .ic { fill: var(--vm-col); }
/* a calm heart is purple, its number stays white */
.heart.ok .ic { stroke: var(--tl-heart); fill: var(--tl-heart); }
.w { font-size: 10.5px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
b { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; line-height: 1.1; }
.warn b, .bad b { color: var(--vm-col); }
small { margin-left: 2px; font-size: max(10px, 0.58em); font-weight: 600; color: var(--tl-dim); }

.vm-cell { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; align-items: center; }
.vm-cell .ic { grid-row: span 2; }
.vm-cell .n { font-size: var(--vm-font, 17px); }

.vm-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 3px 8px; align-items: center; }
.vm-row .n { grid-column: 3; font-size: var(--vm-font, 15px); }
.vm-row .bar { grid-column: 1 / -1; }
/* too narrow for the word: the icon says it */
.vm.vm-row { container-type: inline-size; }
@container (max-width: 129px) { .vm-row .w { visibility: hidden; } }

.vm-icon { display: inline-flex; }

.vm-ring { display: flex; flex-direction: column; align-items: center; }
.dial { position: relative; width: var(--vm-size, 84px); max-width: 100%; aspect-ratio: 1 / 1; container-type: inline-size; }
.arc { display: block; width: 100%; height: 100%; }
.trk { fill: none; stroke: var(--tl-track); stroke-width: 6; }
.lit { fill: none; stroke: var(--vm-col); stroke-width: 6; }
.mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4cqw; }
.vm-ring .ic { width: 17cqw; height: 17cqw; min-width: 12px; min-height: 12px; }
.mid b { font-size: max(13px, 23cqw); }
.vm-ring .w { margin-top: -6px; max-width: 100%; }
</style>
