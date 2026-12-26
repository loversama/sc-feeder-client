<script setup lang="ts">
/**
 * The guns somebody shares, under their readings: a picture of the real model and its name, as many whole rows as
 * there is room for. It takes only what is left over; the readings never move for it.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { gearBuilt, stillBare, waits } from '../figure/built';
import GunShot from './GunShot.vue';
import { itemName, type ItemNames } from '../../../shared/item-names';
import { gunName, gunsOf } from './rules';

const props = defineProps<{ gear: unknown; columns?: number }>();
/** One list line of the card. A scaled display draws the line above the list thicker than 1px: that takes no gun away. */
const ROW = 28, SLACK = 2;

/** The game's names, loaded when the first gun is shown. */
const names = shallowRef<ItemNames | null>(null);
void import('../../../shared/data/item-names.json').then((m) => (names.value = m.default as ItemNames));

const guns = computed(() => gunsOf(props.gear));
const parts = (cls: string) => gunName(itemName(cls, names.value!));
const bare = ref(new Set<string>());
watch(gearBuilt, ({ classes }) => (bare.value = stillBare(bare.value, classes)));
const without = (cls: string) => (bare.value = new Set([...bare.value, cls]));

const box = ref<HTMLElement | null>(null);
const height = ref(0);
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (!box.value || typeof ResizeObserver !== 'function') return;
  (sized = new ResizeObserver(([e]) => (height.value = e.contentRect.height))).observe(box.value);
});
onBeforeUnmount(() => sized?.disconnect());

const room = computed(() => Math.floor((height.value + SLACK) / ROW) * (props.columns ?? 1));
const shown = computed(() => guns.value.slice(0, room.value));
</script>

<template>
  <div ref="box" class="guns" data-test="ov-guns">
    <template v-if="shown.length && names">
      <!-- two to a line stand in the card's own two columns -->
      <ul :class="{ two: columns === 2 }" :style="{ gridTemplateColumns: columns === 2 ? 'var(--cols, minmax(0, 1fr) minmax(0, 1fr))' : 'minmax(0, 1fr)' }">
        <li v-for="(g, i) in shown" :key="`${i}:${g.cls}`" :title="itemName(g.cls, names)">
          <span class="pic"><GunShot v-if="!bare.has(g.cls)" :cls="g.cls" @none="without(g.cls)" /><svg v-else viewBox="0 0 72 26" aria-hidden="true"><path d="M4 9h44v-2h16v5H48l-2 3H32l-3 7h-6l2-7H16l-6 5H4z" /></svg></span>
          <b><span>{{ parts(g.cls).name }}</span><i v-if="parts(g.cls).kind">{{ parts(g.cls).kind }}</i></b>
          <em v-if="waits(g.cls)" class="unbuilt">not built yet</em><em v-if="g.inHand">In hand</em><em v-if="i === shown.length - 1 && guns.length > shown.length" class="plus">+{{ guns.length - shown.length }} more</em>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
/* no height of its own: it gets what the readings leave */
.guns { flex: 1 1 0; min-height: 0; overflow: hidden; container-type: inline-size; }
ul { display: grid; gap: 0 14px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; gap: 8px; min-width: 0; height: 28px; }
/* as wide with a picture as without one, so the names stand in one line */
.pic { flex: none; width: 72px; height: 26px; }
.two .pic { width: 52px; height: 22px; } /* 3 px of air under the line above */
/* a narrow card still says the whole name: "In hand" goes under it, inside the same line of the list */
@container (max-width: 440px) {
  .two li:has(em:not(.plus)) { display: grid; grid-template-columns: 52px minmax(0, 1fr); grid-template-rows: 16px 11px; align-content: center; gap: 0 8px; }
  .two li:has(em:not(.plus)) .pic { grid-row: 1 / 3; }
  .two li:has(em:not(.plus)) em { line-height: 11px; }
}
.pic svg { width: 100%; height: 100%; fill: none; stroke: var(--tl-faint); stroke-width: 1.5; }
/* one line high: a kind that does not fit beside the name wraps out of sight as a whole */
b { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; column-gap: 0.28em; height: 16px; overflow: hidden; font-size: 12.5px; line-height: 16px; font-weight: 600; color: var(--tl-strong); white-space: nowrap; }
b span { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
i { font-style: normal; }
em { flex: none; font-style: normal; font-size: 9.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc); }
.unbuilt { color: var(--tl-faint); font-weight: 400; letter-spacing: 0; text-transform: none; font-size: 11px; }
.plus { color: var(--tl-dim); letter-spacing: 0; text-transform: none; font-size: 11px; }
</style>
