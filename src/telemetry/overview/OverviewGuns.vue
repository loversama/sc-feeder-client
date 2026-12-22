<script setup lang="ts">
/**
 * The guns somebody shares, under their readings: a picture of the real model and its name, as many whole rows as
 * there is room for. It takes only what is left over; the readings never move for it.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import GunShot from './GunShot.vue';
import { itemName, type ItemNames } from '../../../shared/item-names';
import { gunName, gunsOf } from './rules';

const props = defineProps<{ gear: unknown; columns?: number }>();
const HEAD = 20, ROW = 32, GAP = 2; // no gap after the last row

/** The game's names, loaded when the first gun is shown. */
const names = shallowRef<ItemNames | null>(null);
void import('../../../shared/data/item-names.json').then((m) => (names.value = m.default as ItemNames));

const guns = computed(() => gunsOf(props.gear));
const parts = (cls: string) => gunName(itemName(cls, names.value!));
const bare = ref(new Set<string>());
const without = (cls: string) => (bare.value = new Set([...bare.value, cls]));

const box = ref<HTMLElement | null>(null);
const height = ref(0);
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (!box.value || typeof ResizeObserver !== 'function') return;
  (sized = new ResizeObserver(([e]) => (height.value = e.contentRect.height))).observe(box.value);
});
onBeforeUnmount(() => sized?.disconnect());

const room = computed(() => Math.max(0, Math.floor((height.value - HEAD + GAP) / ROW)) * (props.columns ?? 1));
const shown = computed(() => guns.value.slice(0, room.value));
</script>

<template>
  <div ref="box" class="guns" data-test="ov-guns">
    <template v-if="shown.length && names">
      <h4>Guns<span v-if="guns.length > shown.length">+{{ guns.length - shown.length }}</span></h4>
      <ul :style="{ gridTemplateColumns: `repeat(${columns ?? 1}, minmax(0, 1fr))` }">
        <li v-for="(g, i) in shown" :key="`${i}:${g.cls}`" :title="itemName(g.cls, names)">
          <span v-if="!bare.has(g.cls)" class="pic"><GunShot :cls="g.cls" @none="without(g.cls)" /></span>
          <b><span>{{ parts(g.cls).name }}</span><i v-if="parts(g.cls).kind">{{ parts(g.cls).kind }}</i></b>
          <em v-if="g.inHand">In hand</em>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
/* no height of its own: it gets what the readings leave */
.guns { flex: 1 1 0; min-height: 0; overflow: hidden; container-type: inline-size; }
h4 { display: flex; gap: 8px; height: 20px; margin: 0; align-items: center; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); }
h4 span { color: var(--tl-dim); }
ul { display: grid; gap: 2px 10px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; gap: 8px; min-width: 0; height: 30px; }
.pic { flex: none; width: 72px; height: 26px; }
/* a narrow column: the name comes first */
@container (max-width: 229px) { .pic { width: 52px; } li { gap: 6px; } }
/* one line high: a kind that does not fit beside the name wraps out of sight as a whole */
b { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; column-gap: 0.28em; height: 16px; overflow: hidden; font-size: 12.5px; line-height: 16px; font-weight: 600; color: var(--tl-strong); white-space: nowrap; }
b span { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
i { font-style: normal; }
em { flex: none; font-style: normal; font-size: 9.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc); }
</style>
