<script setup lang="ts">
/** What is worn and carried, and the injuries the game reported. Readable from 220 x 160 px. */
import { computed, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import WeaponShot from '../figure/WeaponShot.vue';
import { gearRows, injuryRows, PICTURED, TIER_COLOURS, TIER_NOTE, wornLabel } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { kit, wornAt, now, wikiPaths, openWiki } = useTelemetry();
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
const pictured = (r: { slot: (typeof rows.value)[number]['slot']; cls?: string }) => !!r.cls && PICTURED.has(r.slot) && !bare.value.has(r.cls);
const without = (cls: string) => (bare.value = new Set([...bare.value, cls]));
const pageOf = (cls?: string) => (cls ? pages.value[cls] : undefined);
function open(cls?: string): void {
  const page = pageOf(cls);
  if (page) openWiki(page);
}
</script>

<template>
  <TlPanel title="Gear" :tag="hurt.length ? `${hurt.length} ${hurt.length > 1 ? 'injuries' : 'injury'}` : wornAt ? wornLabel(wornAt, now) : ''" :tone="hurt.length ? 'warn' : 'acc'">
    <div class="gw">
      <dl>
        <div
          v-for="r in rows"
          :key="r.slot"
          :class="[r.state, { link: pageOf(r.cls), arm: pictured(r), long: r.slot === 'primary1' || r.slot === 'primary2' }]"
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
          <span v-if="pictured(r)" class="pic"><WeaponShot :cls="r.cls!" :turning="over === r.slot" @none="without(r.cls!)" /></span>
          <em class="tl-state" :class="{ off: r.state === 'lost' }">{{ r.note }}</em>
        </div>
      </dl>
      <template v-if="hurt.length">
        <h4 class="tl-sub">Injuries</h4>
        <dl>
          <div v-for="i in hurt" :key="i.part" :style="{ '--tier': TIER_COLOURS[i.tier] }">
            <dt class="tl-k tier" :title="TIER_NOTE">Tier {{ i.tier }}</dt>
            <dd><span>{{ i.name }}</span></dd>
            <small v-if="i.when">{{ i.when }}</small>
          </div>
        </dl>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.gw { container: g / inline-size; height: 100%; overflow: hidden auto; }
dl { margin: 0; }
dl > div { display: grid; grid-template-columns: 86px minmax(0, 1fr) auto; grid-template-areas: 'k n w'; align-items: center; column-gap: 8px; min-height: 25px; border-bottom: 1px solid var(--tl-line-soft); }
dt { grid-area: k; margin: 0; }
dd { grid-area: n; margin: 0; min-width: 0; font-size: 12.5px; font-weight: 600; color: var(--tl-strong); overflow-wrap: anywhere; }
em { grid-area: w; }
small { grid-area: w; font-size: 11.5px; color: var(--tl-faint); white-space: nowrap; }
/* a weapon or tool: its model at the right, beside the name */
dl > div.arm { grid-template-columns: 86px minmax(0, 1fr) 80px auto; grid-template-areas: 'k n p w'; min-height: 48px; }
dl > div.arm.long { grid-template-columns: 86px minmax(0, 1fr) 150px auto; min-height: 60px; }
.pic { grid-area: p; height: 44px; min-width: 0; }
.long .pic { height: 56px; }
.link { cursor: pointer; }
.link:hover, .link:focus-visible { background: color-mix(in srgb, var(--tl-acc) 16%, transparent); }
[tabindex]:focus-visible { outline: 2px solid var(--tl-acc); outline-offset: -2px; }
.link dd span::after { content: '›'; margin-left: 6px; color: var(--tl-acc); }
@media (pointer: coarse) { .link { min-height: 44px; } }
.empty dd, .unknown dd, .lost dd { color: var(--tl-faint); font-weight: 400; }
.tier { color: var(--tier); }
h4 { margin: 12px 0 2px; }
/* a narrow panel: the model under the name */
@container g (max-width: 339px) {
  dl > div.arm, dl > div.arm.long { grid-template-columns: 86px minmax(0, 1fr) auto; grid-template-areas: 'k n w' 'p p p'; padding: 4px 0; }
  .pic, .long .pic { width: 150px; justify-self: end; }
}
</style>
