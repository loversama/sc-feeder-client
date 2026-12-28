<script setup lang="ts">
/**
 * The 3D button of a figure, with the status at its left while something of the figure isn't built. It says one thing:
 * 2D or 3D. The first press asks the one question; after the yes it only switches.
 */
import { computed, ref, watch } from 'vue';
import { local3d, gearWaiting, waits } from '../telemetry/figure/built';
import { figureStatus } from '../../shared/local3d';
import { STAND_IN, type GearBody } from '../../shared/telemetry/gear-set';

const props = defineProps<{ classes: string[]; body: GearBody; own: boolean }>();

/** Each piece of this figure once, with the undersuit that brings the body. */
const pieces = computed(() => [...new Set([STAND_IN, ...props.classes.map((c) => c.toLowerCase())])]);
const pending = computed(() => pieces.value.filter((c) => waits(c, props.body)).length);
const status = computed(() => figureStatus({ ...local3d.value, why: gearWaiting.value }, { total: pieces.value.length, pending: pending.value, own: props.own }));
/** The words are read out when they change, so they stand in an element that is always there. */
const words = ref('');
watch(() => status.value?.words ?? '', (w) => (words.value = w), { flush: 'post', immediate: true });

const pause = (paused: boolean) => void window.voidlogLocal3d?.pause(paused);
function press(): void {
  if (!local3d.value.yes) void window.voidlogLocal3d?.ask();
  else void window.voidlogLocal3d?.setOn(!local3d.value.on);
}
</script>

<template>
  <div v-if="local3d.offered" class="x3" :class="[status?.kind, { quiet: !status }]">
    <div class="say">
      <span role="status">{{ words }}</span>
      <em v-if="status?.number" aria-hidden="true">{{ status.number }}</em>
      <i
        v-if="status?.done !== undefined"
        role="progressbar"
        aria-label="Built"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(status.done * 100)"
        :aria-valuetext="status.number"
        :style="{ '--done': `${Math.round(status.done * 100)}%` }"
      />
    </div>
    <button v-if="status?.kind === 'building'" type="button" class="p" aria-label="Pause building" title="Pause" @click="pause(true)">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2h3v10H3zM8 2h3v10H8z" /></svg>
    </button>
    <button v-else-if="status?.kind === 'paused'" type="button" class="p" aria-label="Resume building" title="Resume" @click="pause(false)">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2l9 5-9 5z" /></svg>
    </button>
    <button type="button" class="b" :aria-pressed="local3d.on" :aria-haspopup="local3d.yes ? undefined : 'dialog'" aria-label="3D" :title="local3d.on ? 'Show in 2D' : 'Show in 3D'" @click="press">3D</button>
  </div>
</template>

<style scoped>
.x3 { position: absolute; top: 12px; right: 12px; z-index: 5; display: flex; max-width: calc(100% - 24px); height: 40px; border: 1px solid var(--tl-line); border-radius: 2px; background: var(--tl-panel); font-variant-numeric: tabular-nums; }
button { flex: none; height: 38px; display: grid; place-items: center; margin: 0; padding: 0; border: 0; background: none; font: inherit; color: var(--tl-text); cursor: pointer; }
.b { width: 40px; font-size: 13px; font-weight: 800; letter-spacing: 0.03em; }
.b:hover { color: var(--tl-strong); background: var(--th-raise, #1b1b21); }
/* on: filled, with the cut corner of a chosen button (not clip-path: that would cut the focus ring away) */
.b[aria-pressed='true'] { --fill: var(--tl-acc); color: var(--tl-on-acc, #0b0b0e); background: linear-gradient(-45deg, transparent 6.4px, var(--fill) 6.9px); }
.b[aria-pressed='true']:hover { --fill: var(--th-acc-hi, #a5a5ff); }
button:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
.say { position: relative; min-width: 0; display: flex; align-items: center; border-right: 1px solid var(--tl-line-soft); }
.quiet .say { display: none; }
.say span { min-width: 0; padding: 0 12px; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; font-weight: 600; line-height: 1.2; white-space: nowrap; }
.say em { flex: none; margin-left: -2px; padding-right: 12px; font-size: 12.5px; font-style: normal; color: var(--tl-dim); white-space: nowrap; }
.say i { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--tl-line); }
.say i::after { content: ''; display: block; height: 100%; width: var(--done, 0%); background: var(--tl-acc); transition: width 0.3s; }
.waits .say i::after, .paused .say i::after { background: var(--tl-faint); }
.waits .say span { color: var(--tl-dim); }
.wrong .say span { color: #fbbf24; }
.p { width: 32px; border-right: 1px solid var(--tl-line-soft); color: var(--tl-dim); }
.p:hover { color: var(--tl-strong); background: var(--th-raise, #1b1b21); }
svg { width: 14px; height: 14px; fill: currentColor; }
@media (pointer: coarse) { .x3 { height: 46px; } button { height: 44px; } .b, .p { width: 44px; } }
@media (prefers-reduced-motion: reduce) { .say i::after { transition: none; } }
</style>
