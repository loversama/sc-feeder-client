<script setup lang="ts">
/** What is worn and carried, and the injuries the game reported. It never scrolls: a small box gets a smaller form. */
import { computed, inject, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import MoreList from '../parts/MoreList.vue';
import TlPanel from '../parts/TlPanel.vue';
import WeightTag from '../../components/WeightTag.vue';
import WeaponShot from '../figure/WeaponShot.vue';
import { gearFit, gearRows, injuryRows, PICTURED, TIER_COLOURS, TIER_NOTE, wornLabel, type GearForm, type GearRow } from './gear-format';
import { useTelemetry } from '../useTelemetry';
import { gearBuilt, local3d, stillBare, waits } from '../figure/built';

const { kit, wornAt, now, body, wikiPaths, openWiki } = useTelemetry();
const rows = computed(() => (kit.value ? gearRows(kit.value) : []));
const hurt = computed(() => injuryRows(kit.value?.injuries, now.value));

/** The rows whose thing has a page on the website, by class. */
const pages = ref<Record<string, string>>({});
watch(
  () => rows.value.flatMap((r) => (r.cls ? [r.cls] : [])).join(),
  async (classes) => {
    pages.value = classes ? (await wikiPaths(classes.split(','))) : {};
  },
  { immediate: true },
);
/** The row pointed at or focused: its weapon turns. */
const over = ref('');
/** Classes without a model: their rows are plain, as high as any other. */
const bare = ref(new Set<string>());
watch(gearBuilt, ({ classes }) => (bare.value = stillBare(bare.value, classes)));
const pictured = (r: { slot: (typeof rows.value)[number]['slot']; cls?: string }) => !!r.cls && PICTURED.has(r.slot) && !bare.value.has(r.cls);
/** Armour is shown by name in 2D, and until its model is built. */
const modelled = (cls?: string) => !!cls && local3d.value.on && !waits(cls, body.value) && !bare.value.has(cls);
const without = (cls: string) => (bare.value = new Set([...bare.value, cls]));
const pageOf = (cls?: string) => (cls ? pages.value[cls] : undefined);

const weapons = computed(() => rows.value.filter((r) => PICTURED.has(r.slot)));
const worn = computed(() => rows.value.filter((r) => !PICTURED.has(r.slot)));
/** The pieces there really are, and the one set they are all from, if they are. */
const armour = computed(() => worn.value.filter((r) => r.state === 'worn' || r.state === 'lost'));
const setName = computed(() => {
  const [first, ...rest] = armour.value.filter((r) => r.slot !== 'undersuit' && r.slot !== 'backpack').map((r) => r.name.split(' ')[0]);
  return first && rest.length && rest.every((n) => n === first) ? first : '';
});

const box = ref<HTMLElement | null>(null);
const room = ref({ w: 0, h: 0 });
let sized: ResizeObserver | undefined;
onMounted(() => {
  if (!box.value || typeof ResizeObserver !== 'function') return;
  (sized = new ResizeObserver(([e]) => (room.value = { w: e.contentRect.width, h: e.contentRect.height }))).observe(box.value);
});
onBeforeUnmount(() => sized?.disconnect());
/** The page is one with room for the large form (WidgetGrid). */
const large = inject<Ref<boolean> | null>('tlLarge', null);
let before: GearForm = 1;
const fit = computed(() => {
  const shape = { weapons: weapons.value.map((r) => (!pictured(r) ? 'plain' : r.slot === 'primary1' || r.slot === 'primary2' ? 'long' : 'short') as 'plain' | 'long' | 'short'), worn: worn.value.length, injuries: hurt.value.length };
  const now = gearFit(shape, room.value.h, room.value.w, before, !!large?.value);
  before = now.form;
  return now;
});
const shown = computed(() => weapons.value.slice(0, fit.value.weapons));
const hidden = computed(() => weapons.value.length - shown.value.length);
const note = (r: GearRow) => (r.note ? `, ${r.note.toLowerCase()}` : '');
function open(cls?: string): void {
  const page = pageOf(cls);
  if (page) openWiki(page);
}
</script>

<template>
  <TlPanel title="Gear" :tag="hurt.length ? `${hurt.length} ${hurt.length > 1 ? 'injuries' : 'injury'}` : wornAt ? wornLabel(wornAt, now) : ''" :tone="hurt.length ? 'warn' : 'acc'">
    <div ref="box" class="gw" :class="[`f${fit.form}`, { roomy: large && fit.form === 1 }]">
      <dl class="arms">
        <div
          v-for="r in shown"
          :key="r.slot"
          :class="[r.state, { link: pageOf(r.cls), arm: pictured(r) && fit.form < 3, long: r.slot === 'primary1' || r.slot === 'primary2' }]"
          :role="pageOf(r.cls) ? 'link' : undefined"
          :tabindex="pageOf(r.cls) || pictured(r) ? 0 : undefined"
          :title="pageOf(r.cls) ? `${r.name}: open its page` : r.name"
          @click="open(r.cls)"
          @keydown.enter.prevent="open(r.cls)"
          @keydown.space.prevent="open(r.cls)"
          @pointerenter="over = r.slot"
          @pointerleave="over = ''"
          @focus="over = r.slot"
          @blur="over = ''"
        >
          <dt class="tl-k">{{ r.label }}</dt>
          <dd><span>{{ r.name }}</span></dd>
          <span v-if="pictured(r) && fit.form < 3" class="pic">
            <WeaponShot :cls="r.cls!" :size="fit.form ? 'row' : 'large'" :turning="over === r.slot" @none="without(r.cls!)" />
          </span>
          <em class="tl-state" :class="{ off: r.state === 'lost' }">{{ r.note }}</em>
        </div>
      </dl>
      <MoreList v-if="hidden" class="rest" :label="`+${hidden} more`" title="All weapons">
        <p v-for="r in weapons" :key="r.slot" class="line"><span class="tl-k">{{ r.label }}</span> {{ r.name }}{{ note(r) }}</p>
      </MoreList>
      <!-- the injuries come before what is worn -->
      <template v-if="hurt.length">
        <p v-if="fit.form === 3" class="worst" :style="{ '--tier': TIER_COLOURS[hurt[0].tier] }" :title="TIER_NOTE">{{ hurt.length }} {{ hurt.length > 1 ? 'injuries' : 'injury' }} <span>worst: {{ hurt[0].name.toLowerCase() }}, tier {{ hurt[0].tier }}</span></p>
        <template v-else>
          <h4 v-if="fit.form <= 1" class="tl-sub">Injuries</h4>
          <dl class="hurt">
            <div v-for="i in hurt" :key="i.part" :style="{ '--tier': TIER_COLOURS[i.tier] }">
              <dt class="tl-k tier" :title="TIER_NOTE">Tier {{ i.tier }}</dt>
              <dd><span>{{ i.name }}</span></dd>
              <small v-if="i.when">{{ i.when }}</small>
            </div>
          </dl>
        </template>
      </template>
      <dl v-if="fit.form < 3" class="worn">
        <div
          v-for="r in worn"
          :key="r.slot"
          :class="[r.state, { link: pageOf(r.cls) }]"
          :role="pageOf(r.cls) ? 'link' : undefined"
          :tabindex="pageOf(r.cls) ? 0 : undefined"
          :title="pageOf(r.cls) ? `${r.name}: open its page` : r.name"
          @click="open(r.cls)"
          @keydown.enter.prevent="open(r.cls)"
          @keydown.space.prevent="open(r.cls)"
        >
          <span v-if="!fit.form && modelled(r.cls)" class="pic"><WeaponShot :cls="r.cls!" size="worn" @none="without(r.cls!)" /></span>
          <dt class="tl-k">{{ r.label }}</dt>
          <dd><WeightTag :cls="r.cls" /><span class="nm">{{ r.name }}</span></dd>
          <em class="tl-state" :class="{ off: r.state === 'lost' }">{{ r.note }}</em>
        </div>
      </dl>
      <MoreList v-else-if="worn.length" class="pieces" label="" title="Armour and pack">
        <template #line><b class="tl-k">Armour</b> {{ armour.length ? `${armour.length} ${armour.length > 1 ? 'pieces' : 'piece'}` : 'not known' }}<span v-if="setName">, {{ setName }}</span></template>
        <p v-for="r in worn" :key="r.slot" class="line"><span class="tl-k">{{ r.label }}</span> <WeightTag :cls="r.cls" /> <a v-if="pageOf(r.cls)" href="#" @click.prevent="open(r.cls)">{{ r.name }}</a><template v-else>{{ r.name }}</template>{{ note(r) }}</p>
      </MoreList>
    </div>
  </TlPanel>
</template>

<style scoped>
.gw { container: g / inline-size; height: 100%; overflow: hidden; }
p { margin: 0; }
dl { margin: 0; }
dl > div { display: grid; grid-template-columns: 86px minmax(0, 1fr) auto; grid-template-areas: 'k n w'; align-items: center; column-gap: 8px; min-height: 25px; border-bottom: 1px solid var(--tl-line-soft); }
dt { grid-area: k; margin: 0; }
/* the weight stands directly before the name, in the room after the slot's word, so the name keeps its place and width */
.worn dd { position: relative; }
.worn dd :deep(.wt) { position: absolute; left: -20px; top: calc(50% - 7px); }
/* a little less space between letters: the longest word here (Backpack) stays clear of its tag */
.gw dt.tl-k { letter-spacing: 0.08em; }
.lost :deep(.wt) { opacity: 0.55; }
dd { grid-area: n; margin: 0; min-width: 0; font-size: 12.5px; font-weight: 600; color: var(--tl-strong); overflow-wrap: anywhere; }
em { grid-area: w; }
small { grid-area: w; font-size: 11.5px; color: var(--tl-faint); white-space: nowrap; }
/* a weapon or tool: its model at the right, beside the name */
/* the name first: the picture takes what it leaves */
dl > div.arm { grid-template-columns: 86px minmax(0, max-content) minmax(72px, 1fr) auto; grid-template-areas: 'k n p w'; min-height: 48px; }
dl > div.arm.long { min-height: 60px; }
.pic { grid-area: p; justify-self: end; width: 100%; max-width: 80px; height: 44px; min-width: 0; }
.long .pic { max-width: 150px; height: 56px; }
.link { cursor: pointer; }
.link:hover, .link:focus-visible { background: color-mix(in srgb, var(--tl-acc) 16%, transparent); }
[tabindex]:focus-visible { outline: 2px solid var(--tl-acc); outline-offset: -2px; }
.link dd span:not(.wt)::after { content: '›'; margin-left: 6px; color: var(--tl-acc); }
@media (pointer: coarse) { .link { min-height: 44px; } }
.empty dd, .unknown dd, .lost dd { color: var(--tl-faint); font-weight: 400; }
.tier { color: var(--tier); }
h4 { margin: 12px 0 2px; }
/* large: the rows share the whole height, a weapon's picture under its name */
.f0 { display: flex; flex-direction: column; }
.f0 > * { flex: none; }
.f0 > dl.arms { flex: 3 0 auto; display: flex; flex-direction: column; }
.f0 > dl.arms > div { flex: none; min-height: 33px; }
.f0 > dl.arms > div.arm, .f0 > dl.arms > div.arm.long { flex: 1 0 84px; grid-template-columns: 86px minmax(0, 1fr) auto; grid-template-rows: auto minmax(0, 1fr); grid-template-areas: 'k n w' 'p p p'; padding-block: 6px 4px; row-gap: 2px; }
.f0 dl.arms dd { font-size: 14px; }
.f0 dl.arms .pic, .f0 dl.arms .long .pic { position: relative; align-self: stretch; justify-self: stretch; max-width: none; height: auto; min-height: 0; }
.f0 dl.arms .pic :deep(.shot) { position: absolute; inset: 0; max-height: 170px; margin: auto; object-position: center; }
.f0 > dl.worn { flex: 2 0 auto; display: grid; grid-auto-rows: minmax(42px, 1fr); column-gap: 14px; }
.f0 > dl.worn > div { grid-template-columns: 64px minmax(0, 1fr) auto; grid-template-rows: 1fr auto auto 1fr; grid-template-areas: 'p . .' 'p k w' 'p n w' 'p . .'; column-gap: 10px; }
.f0 dl.worn dt { line-height: 14px; }
/* the word above its name: the tags make a column of their own before the names */
.f0 dl.worn dd { padding-left: 20px; }
.f0 dl.worn dd :deep(.wt) { left: 0; }
.f0 dl.worn dd { line-height: 16px; }
.f0 dl.worn em { grid-area: w; }
.f0 dl.worn .pic { position: relative; min-height: 42px; align-self: stretch; justify-self: stretch; max-width: none; height: auto; min-height: 0; }
.f0 dl.worn .pic :deep(.shot) { position: absolute; inset: 2px 0; height: calc(100% - 4px); max-height: 76px; margin: auto; object-position: center; }
@container g (min-width: 430px) { .f0 > dl.worn { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container g (max-width: 559px) { .f0 > dl.worn > div { grid-template-columns: 44px minmax(0, 1fr) auto; column-gap: 6px; } }
/* the large page in a box too small for that: the lines share what would be left empty */
.roomy { display: flex; flex-direction: column; }
.roomy > * { flex: none; }
.roomy > dl { flex: 1 0 auto; display: flex; flex-direction: column; }
.roomy > dl > div { flex: 1 0 auto; max-height: 76px; }
/* compact: small pictures, the armour two side by side, its word above the name */
.f2 dl > div { min-height: 22px; }
.f2 dl > div.arm, .f2 dl > div.arm.long { min-height: 40px; }
.f2 .pic, .f2 .long .pic { max-width: 96px; height: 34px; }
.f2 dl.hurt > div, .f2 dl.worn > div { min-height: 20px; }
.f2 dl.hurt dd, .f3 dd { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* the name is what shortens, never the tag */
.f2 dl.worn dd .nm { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* a weapon's name stays whole, on two lines if it has to */
.f2 .arms dd { line-height: 15px; }
@container g (min-width: 460px) {
  .f2 dl.worn { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 14px; }
  .f2 dl.worn > div { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: 'k k' 'n w'; align-content: center; min-height: 34px; }
  .f2 dl.worn dt { line-height: 12px; }
  .f2 dl.worn dd { padding-left: 20px; }
  .f2 dl.worn dd :deep(.wt) { left: 0; }
}
/* smallest: words only */
.f3 dl > div { min-height: 22px; }
.worst, .pieces :deep(.more), .rest :deep(.more) { min-height: 26px; line-height: 26px; }
.worst { border-bottom: 1px solid var(--tl-line-soft); font-size: 11px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tier); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.worst span { margin-left: 6px; font-weight: 600; letter-spacing: 0; text-transform: none; font-size: 12px; }
.line { min-height: 25px; line-height: 25px; font-size: 12.5px; } .line a { color: inherit; }
/* a narrow panel: the model under the name */
@container g (max-width: 299px) {
  .f1 dl > div.arm, .f1 dl > div.arm.long, .f2 dl > div.arm, .f2 dl > div.arm.long { grid-template-columns: 70px minmax(0, max-content) minmax(56px, 1fr) auto; }
  .f1 .pic, .f2 .pic { height: 28px; }
}
</style>
