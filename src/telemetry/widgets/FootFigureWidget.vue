<script setup lang="ts">
/** The figure, its body switch, and a label at each injured part. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import InjuryFigure from '../figure/InjuryFigure.vue';
import CamsShape from '../cams/CamsShape.vue';
import { kitKnown, wornLabel } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { own, kit, wornAt, now, body, setBody, realColours, figureMissing } = useTelemetry();
/** The weight of the armour worn, read from the chest piece's class; '' = not known. */
const armour = computed(() => {
  const m = /_(light|medium|heavy)_/.exec(kit.value?.slots.core?.cls.toLowerCase() ?? '');
  return m ? `${m[1]} armour` : '';
});
</script>

<template>
  <TlPanel :title="own ? 'Your character' : 'Character'" :tag="wornAt ? wornLabel(wornAt, now) : ''" flush>
    <template #actions>
      <span v-if="!wornAt && armour" class="tl-k weight">{{ armour }}</span>
      <div class="sw" role="group" aria-label="Body">
        <button v-for="b in (['m', 'f'] as const)" :key="b" type="button" :class="{ on: body === b }" :aria-pressed="body === b" @click="setBody(b)">{{ b === 'm' ? 'Male' : 'Female' }}</button>
      </div>
    </template>
    <div v-if="!kitKnown(kit)" class="unknown"><CamsShape /><p class="tl-k">Gear not known</p></div>
    <InjuryFigure v-else :kit="kit" :body="body" :real="realColours" :now="now" @available="(yes) => (figureMissing = !yes)" />
  </TlPanel>
</template>

<style scoped>
.unknown { height: 100%; min-height: 0; display: flex; flex-direction: column; padding: 8px 0; gap: 6px; }
.unknown > :first-child { flex: 1; min-height: 0; }
.unknown p { margin: 0; text-align: center; }
/* no room for it beside the title and the switch */
@container p (max-width: 479px) { .weight { display: none; } }
.sw { flex: none; display: flex; align-self: stretch; gap: 2px; }
.sw button { border: 0; background: none; padding: 0 8px; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); cursor: pointer; }
.sw button:hover { color: var(--tl-strong); }
.sw button.on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
@media (pointer: coarse) { .sw button { min-height: 44px; min-width: 56px; } }
</style>
