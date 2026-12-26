<script setup lang="ts">
/** The person in 2D, with the hurt limbs coloured. `unknown`: nothing about their gear is known, so it says so. */
import { computed } from 'vue';
import type { GearBody } from '../../../shared/telemetry/gear-set';
import type { BodyPart, Injuries } from '../../../shared/telemetry/injuries';
import { injuryRows, TIER_COLOURS } from '../widgets/gear-format';
import { OUTLINE } from './person-outline';

const props = defineProps<{ body: GearBody; injuries?: Injuries; unknown?: boolean }>();

/** What each figure's arm and leg on the right of the picture (the person's left) are cut out with; the others mirror it. */
const CUT = {
  m: { neck: 76, arm: [134, 80, 143, 121, 146.5, 143, 150, 151, 156, 300, 200, 300, 200, 80], leg: [100, 250, 160, 224, 160, 480, 100, 480], torso: [66, 80, 134, 80, 143, 121, 146.5, 143, 150, 151, 154, 224, 100, 250, 46, 224, 50, 151, 53.5, 143, 57, 121] },
  f: { neck: 81, arm: [127, 84, 135.4, 122, 138.9, 144, 142.4, 152, 156, 300, 200, 300, 200, 80], leg: [100, 248, 160, 222, 160, 480, 100, 480], torso: [73, 84, 127, 84, 135.4, 122, 138.9, 144, 142.4, 152, 154, 222, 100, 248, 46, 222, 57.6, 152, 61.1, 144, 64.6, 122] },
};
const points = (flat: number[], mirrored = false) => flat.reduce((all, v, i) => all + (i % 2 ? `,${v}` : `${all && ' '}${mirrored ? 200 - v : v}`), '');

let made = 0;
const uid = `person-${(made += 1)}-${Math.random().toString(36).slice(2, 7)}`;
const parts = computed(() => {
  const { neck, arm, leg, torso } = CUT[props.body];
  const cut: Record<BodyPart, string> = {
    head: points([0, 0, 200, 0, 200, neck, 0, neck]),
    torso: points(torso),
    armL: points(arm),
    armR: points(arm, true),
    legL: points(leg),
    legR: points(leg, true),
  };
  return injuryRows(props.injuries, 0).map((i) => ({ part: i.part, cut: cut[i.part], colour: TIER_COLOURS[i.tier] }));
});
</script>

<template>
  <svg class="shape" viewBox="0 0 200 480" role="img" :aria-hidden="unknown ? undefined : 'true'" :aria-label="unknown ? 'A person; gear not known' : undefined">
    <defs>
      <linearGradient :id="`${uid}-g`" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3950" /><stop offset="1" stop-color="#23222d" /></linearGradient>
      <clipPath v-for="p in parts" :id="`${uid}-${p.part}`" :key="p.part"><polygon :points="p.cut" /></clipPath>
    </defs>
    <ellipse cx="100" cy="464" rx="62" ry="9" fill="none" stroke="#8484fc" stroke-opacity=".28" />
    <ellipse cx="100" cy="464" rx="44" ry="6" fill="#8484fc" fill-opacity=".07" />
    <path :d="OUTLINE[body]" :fill="`url(#${uid}-g)`" stroke="#6a6890" stroke-width="1.5" stroke-linejoin="round" />
    <path v-for="p in parts" :key="p.part" :data-part="p.part" :d="OUTLINE[body]" :clip-path="`url(#${uid}-${p.part})`" :fill="p.colour" fill-opacity=".34" :stroke="p.colour" stroke-width="2" stroke-linejoin="round" />
  </svg>
</template>

<style scoped>
.shape { display: block; width: 100%; height: 100%; min-height: 0; object-fit: contain; object-position: var(--fig-at, 50% 50%); }
</style>
