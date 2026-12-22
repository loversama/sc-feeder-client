<template>
  <canvas v-show="drawn" ref="canvas" class="shot" aria-hidden="true" />
</template>

<script setup lang="ts">
/** The picture of one weapon or tool. Nothing shows when there is no model of it. */
import { ref, watch } from 'vue';
import { weaponShot } from './weapon-shot';
import { useTelemetry } from '../useTelemetry';

const props = defineProps<{ cls: string }>();
const canvas = ref<HTMLCanvasElement>();
const drawn = ref(false);
const { gearSource } = useTelemetry();

watch(
  () => [props.cls, canvas.value] as const,
  async ([cls, el]) => {
    if (!el) return;
    drawn.value = false;
    const shot = await weaponShot(cls, gearSource);
    if (!shot || cls !== props.cls) return;
    // the picture has the item's own shape, drawn at twice the size it is shown
    el.width = shot.width;
    el.height = shot.height;
    el.style.width = `${shot.width / 2}px`;
    el.getContext('2d')!.drawImage(shot, 0, 0);
    drawn.value = true;
  },
  { immediate: true },
);
</script>

<style scoped>
.shot {
  display: block;
  max-width: 100%;
  margin-top: 2px;
  height: auto;
}
</style>
