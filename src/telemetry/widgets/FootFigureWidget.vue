<script setup lang="ts">
/** The figure, its body switch, and a label at each injured part. */
import { computed, inject, onBeforeUnmount, onMounted, ref, type ComputedRef } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import InjuryFigure from '../figure/InjuryFigure.vue';
import CamsShape from '../cams/CamsShape.vue';
import Local3dButton from '../../local3d/Local3dButton.vue';
import { kitKnown, kitShows } from './gear-format';
import { useTelemetry } from '../useTelemetry';
import { armourWeight, WEIGHT_WORDS } from '../../../shared/telemetry/armour-weight';

const { own, kit, now, body, personBody, setBody, realColours, wornAt } = useTelemetry();
/** THEIR body while you look at somebody, never yours. */
const shownBody = computed(() => (own.value ? body.value : personBody.value));
const classes = computed(() => Object.values(kit.value?.slots ?? {}).flatMap((item) => (item?.cls ? [item.cls] : [])));
/** On the large page: the most the figure's box is high, px. */
const most = inject<ComputedRef<number | undefined>>('tlFigure', computed(() => undefined));
/** The weight of the armour worn, the chest piece's; '' = not known. */
const armour = computed(() => {
  const w = armourWeight(kit.value?.slots.core?.cls);
  return w ? `${WEIGHT_WORDS[w].toLowerCase()} armour` : '';
});
/** Beside the body switch a narrow panel has no room for "Your character". */
const who = ref<HTMLElement | null>(null);
const narrow = ref(false);
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (!who.value || typeof ResizeObserver !== 'function') return;
  (sized = new ResizeObserver(([e]) => (narrow.value = e.contentRect.width > 0 && e.contentRect.width < 360))).observe(who.value);
});
onBeforeUnmount(() => sized?.disconnect());
</script>

<template>
  <TlPanel :title="own && !narrow ? 'Your character' : 'Character'" flush>
    <template #actions>
      <span v-if="!wornAt && armour" class="tl-k weight">{{ armour }}</span>
      <div v-if="own" class="sw" role="group" aria-label="Body" title="Others see this too.">
        <button v-for="b in (['m', 'f'] as const)" :key="b" type="button" :class="{ on: body === b }" :aria-pressed="body === b" @click="setBody(b)">{{ b === 'm' ? 'Male' : 'Female' }}</button>
      </div>
    </template>
    <!-- a hurt limb is coloured on a plain suit when nothing worn is known; without one, the grey shape -->
    <div ref="who" class="who" :class="{ unknown: !kitKnown(kit), capped: most }" :style="most ? { '--most': `${most}px` } : undefined">
      <InjuryFigure v-if="kitShows(kit)" class="man" :kit="kit" :body="shownBody" :mine="own" :real="realColours" :tight="!!most" :now="now" />
      <CamsShape v-else class="man" :body="shownBody" :known="kitKnown(kit)" />
      <p v-if="!kitKnown(kit)" class="tl-k">Gear not known</p>
      <Local3dButton :classes="classes" :body="shownBody" :own="own" />
    </div>
  </TlPanel>
</template>

<style scoped>
.who { position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; }
/* while words stand beside the button the figure starts below them */
.who:has(.x3:not(.quiet)) > .man { margin-top: 62px; }
/* higher than the figure needs: it stands a little below the middle */
.capped { height: min(100%, var(--most)); top: calc((100% - min(100%, var(--most))) * 0.6); }
.unknown { padding: 8px 0; gap: 6px; }
.who > .man { flex: 1; min-height: 0; }
.who p { margin: 0; text-align: center; }
/* no room for it beside the title and the switch */
@container p (max-width: 479px) { .weight { display: none; } }
.sw { flex: none; display: flex; align-self: stretch; gap: 2px; }
.sw button { border: 0; background: none; padding: 0 8px; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); cursor: pointer; }
.sw button:hover { color: var(--tl-strong); }
.sw button.on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
@media (pointer: coarse) { .sw button { min-height: 44px; min-width: 56px; } }
</style>
