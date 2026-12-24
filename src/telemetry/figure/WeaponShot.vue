<template>
  <canvas v-show="drawn" ref="canvas" class="shot" aria-hidden="true" />
</template>

<script setup lang="ts">
/** The picture of one weapon, tool or armour piece; it turns while `turning`. Nothing shows when there is no model of it. */
import { onBeforeUnmount, ref, watch } from 'vue';
import { turnWeapon, weaponShot, type ShotSize } from './weapon-shot';
import { useTelemetry } from '../useTelemetry';

const props = withDefaults(defineProps<{ cls: string; turning?: boolean; size?: ShotSize }>(), { size: 'row' });
const emit = defineEmits<{ (e: 'none'): void }>();
const canvas = ref<HTMLCanvasElement>();
const drawn = ref(false);
const { gearSource } = useTelemetry();
let stop: (() => void) | null = null;
const still = () => (stop?.(), (stop = null));

watch(
  () => [props.cls, canvas.value, props.size] as const,
  async ([cls, el, size]) => {
    if (!el) return;
    still();
    drawn.value = false;
    const shot = await weaponShot(cls, gearSource, size);
    if (cls !== props.cls || size !== props.size) return;
    if (!shot) return emit('none');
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
    if (on && canvas.value && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) stop = turnWeapon(props.cls, gearSource, canvas.value, props.size);
  },
);
onBeforeUnmount(still);
</script>

<style scoped>
/* the box the row gives it; the picture keeps its own shape inside */
.shot { display: block; width: 100%; height: 100%; object-fit: contain; object-position: right center; }
</style>
