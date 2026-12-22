<template>
  <div ref="box" class="figure">
    <!-- low resources: a flat copy of one drawing, no 3D view behind it -->
    <canvas v-if="still" ref="flat" class="still" role="img" aria-label="Your character in the gear worn." />
    <canvas
      v-else
      ref="canvas"
      tabindex="0"
      aria-label="Your character in the gear worn. Drag or use the arrow keys to turn."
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
 * angle (dragging) change. With `still` (low resources) it is a picture: drawn when the gear, the injuries or the
 * size change, and the graphics context is given back a few seconds later.
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { KitView } from '../../../shared/telemetry/kit';
import type { GearBody, GearSet } from '../../../shared/telemetry/gear-set';
import type { Figure, Injuries, Zone } from './figure.js';
import { useTelemetry } from '../useTelemetry';

const props = defineProps<{ kit: KitView; body: GearBody; injuries?: Injuries; real?: boolean; still?: boolean }>();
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
let idle = 0;
let settle = 0;
const flat = ref<HTMLCanvasElement>();

function release(): void {
  clearTimeout(idle);
  figure?.dispose();
  figure = null;
}

const { gearSource } = useTelemetry();

function sendPoints(): void {
  if (gone || !figure || !code) return;
  const points: Partial<Record<Zone, [number, number]>> = {};
  for (const hurt of code.fromInjuries(props.injuries)) {
    const at = figure.injuryPoint(hurt.zone);
    if (at) points[hurt.zone] = at;
  }
  emit('points', points);
}

/** After the figure's own drawing, which is queued first. */
const report = () => requestAnimationFrame(sendPoints);

async function dress(): Promise<void> {
  const run = ++latest;
  clearTimeout(idle);
  const classes = Object.values(props.kit.slots).flatMap((item) => (item?.cls ? [item.cls] : []));
  try {
    const set: GearSet = await gearSource.set(classes);
    code ??= await import('./figure.js');
    if (gone || run !== latest) return;
    if (!set.bodies[props.body]) return emit('available', false);
    const still = !!props.still;
    if (!figure) {
      // a picture is drawn on a canvas of its own, out of sight, and copied
      figure = new code.Figure(still ? document.createElement('canvas') : canvas.value!, set, { read: gearSource.file, live: !still });
    }
    figure.look(!!props.real);
    const drawn = figure;
    if (!fit()) return; // not on screen: the size watcher draws it
    figure.man = set;
    figure.injuries(code.fromInjuries(props.injuries));
    const model = (cls: string) => !!set.items[cls.toLowerCase()] && cls.toLowerCase();
    const { list, pose } = code.outfit(code.fromKit(props.kit), set, model);
    await figure.show(list, props.body, pose);
    if (gone || run !== latest) return;
    figure.trim(40);
    emit('available', true);
    if (!still) return void report();
    if (drawn !== figure || !flat.value) return;
    drawn.render();
    flat.value.width = drawn.canvas.width;
    flat.value.height = drawn.canvas.height;
    flat.value.getContext('2d')!.drawImage(drawn.canvas, 0, 0);
    sendPoints();
    idle = window.setTimeout(release, 5000);
  } catch (err) {
    console.warn('[figure] not drawn', err);
    if (!gone && run === latest) emit('available', false);
  }
}

function fit(): boolean {
  const el = box.value;
  if (!figure || !el?.clientWidth || !el.clientHeight) return false;
  figure.resize(el.clientWidth, el.clientHeight);
  return true;
}

let sized = '';
function resized(): void {
  const el = box.value;
  const size = `${el?.clientWidth}x${el?.clientHeight}`;
  if (size === sized) return;
  sized = size;
  if (!props.still) {
    if (fit()) report();
    else if (!figure) void dress();
    return;
  }
  clearTimeout(settle);
  settle = window.setTimeout(dress, 150);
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
    if (props.still) return void dress();
    if (!figure || !code) return;
    figure.injuries(code.fromInjuries(props.injuries));
    report();
  },
);

watch(
  () => props.real,
  (real) => (props.still ? void dress() : figure?.look(!!real)),
);
watch(
  () => props.still,
  async () => {
    latest++;
    release(); // the other kind of canvas takes its place
    await nextTick();
    void dress();
  },
);

onMounted(() => {
  watcher = new ResizeObserver(resized);
  watcher.observe(box.value!);
  void dress();
});
onBeforeUnmount(() => {
  gone = true;
  watcher?.disconnect();
  clearTimeout(settle);
  release();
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
.still { cursor: default; }
canvas:not(.still):active {
  cursor: grabbing;
}
</style>
