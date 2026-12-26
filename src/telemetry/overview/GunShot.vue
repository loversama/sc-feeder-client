<script setup lang="ts">
/** The picture of one gun with the empty margins left and right taken off, so that it starts where the bars do. */
import { ref, watch } from 'vue';
import { weaponShot } from '../figure/weapon-shot';
import { useTelemetry } from '../useTelemetry';
import { gearBuilt, local3d, waits } from '../figure/built';
import { itemPicture } from '../figure/item-picture';

const props = defineProps<{ cls: string }>();
const emit = defineEmits<{ (e: 'none'): void }>();
const canvas = ref<HTMLCanvasElement>();
const drawn = ref(false);
const { gearSource } = useTelemetry();

/** The first and the last column with anything in it. */
function sides(shot: HTMLCanvasElement): [number, number] {
  const { width: w, height: h } = shot;
  const data = shot.getContext('2d')?.getImageData(0, 0, w, h).data;
  if (!data) return [0, w];
  const used = (x: number) => {
    for (let y = 0; y < h; y++) if (data[(y * w + x) * 4 + 3] > 8) return true;
    return false;
  };
  let from = 0, to = w;
  while (from < w && !used(from)) from++;
  while (to > from && !used(to - 1)) to--;
  return to > from ? [from, to] : [0, w];
}

let latest = 0;
watch(
  () => [props.cls, canvas.value, local3d.value.on && !waits(props.cls), gearBuilt.value.n] as const,
  async ([cls, el, model]) => {
    if (!el) return;
    const run = ++latest;
    const shot = (model ? await weaponShot(cls, gearSource) : null) ?? (await itemPicture(cls));
    if (run !== latest) return;
    if (!shot) return (drawn.value = false), emit('none');
    const [from, to] = sides(shot);
    el.width = to - from;
    el.height = shot.height;
    el.getContext('2d')!.drawImage(shot, from, 0, el.width, el.height, 0, 0, el.width, el.height);
    drawn.value = true;
  },
  { immediate: true },
);
</script>

<template>
  <canvas v-show="drawn" ref="canvas" class="shot" aria-hidden="true" />
</template>

<style scoped>
.shot { display: block; width: 100%; height: 100%; object-fit: contain; object-position: left center; }
</style>
