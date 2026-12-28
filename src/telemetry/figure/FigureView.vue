<template>
  <div ref="box" class="figure">
    <canvas
      ref="canvas"
      tabindex="0"
      aria-label="The character in the gear worn. Drag or use the arrow keys to turn."
      @pointerdown="grab"
      @pointermove="turn"
      @pointerup="drop"
      @pointercancel="drop"
      @keydown.left.prevent="turnBy(-0.2)"
      @keydown.right.prevent="turnBy(0.2)"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The dressed figure. three and the drawing code are loaded only when this is first shown, and the graphics
 * context is given back when it goes. It stands still: it is drawn when the gear, the injuries, the size or the
 * angle (dragging) change.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { KitView } from '../../../shared/telemetry/kit';
import type { GearBody, GearSet } from '../../../shared/telemetry/gear-set';
import type { Figure, Injuries, Zone } from './figure.js';
import { gearBuilt, waits } from './built';

const props = defineProps<{ kit: KitView; body: GearBody; injuries?: Injuries; real?: boolean; tight?: boolean; /** Your own figure: built ahead of others'. */ mine?: boolean }>();
const emit = defineEmits<{
  /** false: there are no models to draw from. */
  (e: 'available', yes: boolean): void;
  /** Where each injured part is in the box, in pixels, after every drawing. */
  (e: 'points', points: Partial<Record<Zone, [number, number]>>): void;
}>();

const box = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
let code: typeof import('./figure.js') | null = null;
let figure: Figure | null = null;
let gone = false;
let watcher: ResizeObserver | null = null;
let dragFrom: number | null = null;
let latest = 0;

const api = () => window.voidlogTelemetry!;

/** After the figure's own drawing, which is queued first. */
function report(): void {
  requestAnimationFrame(() => {
    if (gone || !figure || !code) return;
    const points: Partial<Record<Zone, [number, number]>> = {};
    for (const hurt of code.fromInjuries(props.injuries)) {
      const at = figure.injuryPoint(hurt.zone);
      if (at) points[hurt.zone] = at;
    }
    emit('points', points);
  });
}

async function dress(): Promise<void> {
  const run = ++latest;
  const classes = Object.values(props.kit.slots).flatMap((item) => (item?.cls ? [item.cls] : []));
  try {
    let set: GearSet = await api().gear(classes, props.body, !!props.mine);
    // a helmet that is worn but not built yet: the plain head, so that nobody reads it as "no helmet"
    const helmet = props.kit.slots.helmet;
    if (helmet && !helmet.lost && waits(helmet.cls, props.body) && !['hand', 'belt'].includes(props.kit.helmetAt ?? '')) set = { items: set.items, bodies: set.bodies };
    code ??= await import('./figure.js');
    if (gone || run !== latest) return;
    if (!set.bodies[props.body]) return emit('available', false);
    if (!figure) {
      figure = new code.Figure(canvas.value!, set, { read: (name, again) => api().gearFile(name, again) });
      figure.look(!!props.real);
      fit();
    }
    figure.man = set;
    figure.injuries(code.fromInjuries(props.injuries));
    const model = (cls: string) => !!set.items[cls.toLowerCase()] && cls.toLowerCase();
    const { list, pose } = code.outfit(code.fromKit(props.kit), set, model);
    await figure.show(list, props.body, pose);
    if (gone || run !== latest) return;
    figure.trim(40);
    emit('available', true);
    report();
  } catch (err) {
    console.warn('[figure] not drawn', err);
    if (!gone && run === latest) emit('available', false);
  }
}

function fit(): void {
  const el = box.value;
  if (!figure || !el?.clientWidth || !el.clientHeight) return;
  // 1.05 m across: in a narrow box the figure keeps its height, and only the air beside the arms goes
  // tight: a box made to the figure's width (On foot, large); the hand out is brought inside by looking a bit right
  if (props.tight) figure.resize(el.clientWidth, el.clientHeight, 0.92, 0.0345);
  else figure.resize(el.clientWidth, el.clientHeight, 1.05);
  report();
}

function turnBy(angle: number): void {
  if (!figure) return;
  figure.yaw += angle;
  figure.draw();
  report();
}

function grab(e: PointerEvent): void {
  dragFrom = e.clientX;
  canvas.value?.setPointerCapture(e.pointerId);
}
function turn(e: PointerEvent): void {
  if (dragFrom === null) return;
  turnBy((e.clientX - dragFrom) * 0.01);
  dragFrom = e.clientX;
}
function drop(): void {
  dragFrom = null;
}

// the kit is sent again for every change of the log: draw only when something visible differs
watch(() => JSON.stringify([props.kit.slots, props.kit.helmetAt, props.body]), () => void dress());
watch(
  () => JSON.stringify(props.injuries ?? {}),
  () => {
    if (!figure || !code) return;
    figure.injuries(code.fromInjuries(props.injuries));
    report();
  },
);

watch(() => props.tight, fit);
// a model arrived: the figure on show stays until the fuller one is ready
watch(gearBuilt, () => void dress());

watch(
  () => props.real,
  (real) => figure?.look(!!real),
);

onMounted(() => {
  watcher = new ResizeObserver(fit);
  watcher.observe(box.value!);
  void dress();
});
const recolour = () => figure?.recolour();
window.addEventListener('voidlog:theme', recolour);
onBeforeUnmount(() => {
  window.removeEventListener('voidlog:theme', recolour);
  gone = true;
  watcher?.disconnect();
  figure?.dispose();
  figure = null;
});
</script>

<style scoped>
.figure {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: pan-y;
}
canvas:active {
  cursor: grabbing;
}
</style>
