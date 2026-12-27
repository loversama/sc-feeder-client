<template>
  <canvas v-show="drawn" ref="canvas" class="shot" aria-hidden="true" />
</template>

<script setup lang="ts">
/**
 * The picture of one weapon, tool or armour piece: its model, which turns while `turning`, or in 2D and until the
 * model is built the wiki's picture. Nothing shows when there is neither.
 */
import { onBeforeUnmount, ref, watch } from 'vue';
import { gearBuilt, local3d, waits } from './built';
import { itemPicture } from './item-picture';
import { turnWeapon, weaponShot, type ShotSize } from './weapon-shot';
import { useTelemetry } from '../useTelemetry';

const props = withDefaults(defineProps<{ cls: string; turning?: boolean; size?: ShotSize }>(), { size: 'row' });
const emit = defineEmits<{ (e: 'none'): void }>();
const canvas = ref<HTMLCanvasElement>();
const drawn = ref(false);
const { gearSource } = useTelemetry();
/** The model is what shows: only then can it turn. */
let modelled = false;
let stop: (() => void) | null = null;
const still = () => (stop?.(), (stop = null));

let latest = 0;
watch(
  () => [props.cls, canvas.value, props.size, local3d.value.on && !waits(props.cls), gearBuilt.value.n, gearSource.body?.()] as const,
  async ([cls, el, size, model]) => {
    if (!el) return;
    const run = ++latest;
    still();
    let shot: HTMLCanvasElement | null = model ? await weaponShot(cls, gearSource, size) : null;
    const fromModel = !!shot;
    shot ??= await itemPicture(cls);
    if (run !== latest) return;
    modelled = fromModel;
    if (!shot) return (drawn.value = false), emit('none');
    el.width = shot.width;
    el.height = shot.height;
    el.getContext('2d')!.drawImage(shot, 0, 0);
    drawn.value = true;
  },
  { immediate: true },
);
watch(
  () => props.turning && drawn.value,
  (on) => {
    still();
    // not for those who asked for less movement
    if (on && modelled && canvas.value && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) stop = turnWeapon(props.cls, gearSource, canvas.value, props.size);
  },
);
onBeforeUnmount(still);
</script>

<style scoped>
/* the box the row gives it; the picture keeps its own shape inside */
.shot { display: block; width: 100%; height: 100%; object-fit: contain; object-position: right center; }
</style>
