<template>
  <canvas v-show="drawn" ref="canvas" class="shot" aria-hidden="true" />
</template>

<script setup lang="ts">
/** The picture of one weapon or tool; it turns while `turning`. Nothing shows when there is no model of it. */
import { onBeforeUnmount, ref, watch } from 'vue';
import { turnWeapon, weaponShot } from './weapon-shot';
import { useTelemetry } from '../useTelemetry';

const props = defineProps<{ cls: string; turning?: boolean }>();
const emit = defineEmits<{ (e: 'none'): void }>();
const canvas = ref<HTMLCanvasElement>();
const drawn = ref(false);
const { gearSource } = useTelemetry();
let stop: (() => void) | null = null;
const still = () => (stop?.(), (stop = null));

watch(
  () => [props.cls, canvas.value] as const,
  async ([cls, el]) => {
    if (!el) return;
    still();
    drawn.value = false;
    const shot = await weaponShot(cls, gearSource);
    if (cls !== props.cls) return;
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
    if (on && canvas.value && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) stop = turnWeapon(props.cls, gearSource, canvas.value);
  },
);
onBeforeUnmount(still);
</script>

<style scoped>
/* the box the row gives it; the picture keeps its own shape inside */
.shot { display: block; width: 100%; height: 100%; object-fit: contain; object-position: right center; }
</style>
