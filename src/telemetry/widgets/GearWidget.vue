<script setup lang="ts">
/** What you wear and carry, and the injuries the game reported. From this PC's Game.log. Readable from 220 x 160 px. */
import { computed, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import WeaponShot from '../figure/WeaponShot.vue';
import { gearRows, injuryRows, PICTURED, TIER_COLOURS, TIER_NOTE } from './gear-format';
import { useTelemetry } from '../useTelemetry';

const { kit, now, wikiPaths, openWiki } = useTelemetry();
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
const pageOf = (cls?: string) => (cls ? pages.value[cls] : undefined);
function open(cls?: string): void {
  const page = pageOf(cls);
  if (page) openWiki(page);
}
</script>

<template>
  <TlPanel title="Gear">
    <div class="gw">
      <dl>
        <div
          v-for="r in rows"
          :key="r.slot"
          :class="[r.state, { link: pageOf(r.cls) }]"
          :role="pageOf(r.cls) ? 'link' : undefined"
          :tabindex="pageOf(r.cls) ? 0 : undefined"
          :title="pageOf(r.cls) ? `${r.name}: open its page` : r.name"
          @click="open(r.cls)"
          @keydown.enter.prevent="open(r.cls)"
          @keydown.space.prevent="open(r.cls)"
        >
          <dt class="tl-k">{{ r.label }}</dt>
          <dd>
            <span>{{ r.name }}</span><small v-if="r.note">{{ r.note }}</small>
            <span v-if="r.cls && PICTURED.has(r.slot)" class="pic"><WeaponShot :cls="r.cls" /></span>
          </dd>
        </div>
      </dl>
      <template v-if="hurt.length">
        <h4 class="tl-k">Injuries</h4>
        <dl>
          <div v-for="i in hurt" :key="i.part" :style="{ '--tier': TIER_COLOURS[i.tier] }">
            <dt class="tl-k tier">Tier {{ i.tier }}</dt>
            <dd><span>{{ i.name }}</span><small>{{ i.when }}</small></dd>
          </div>
        </dl>
        <p class="note">{{ TIER_NOTE }}</p>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.gw { height: 100%; overflow: hidden auto; }
dl { margin: 0; }
dl > div { display: grid; grid-template-columns: 86px minmax(0, 1fr); align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--tl-line-soft); }
dt, dd { margin: 0; }
.link { cursor: pointer; }
.link:hover, .link:focus-visible { background: color-mix(in srgb, var(--tl-acc) 16%, transparent); }
.link:focus-visible { outline: 2px solid var(--tl-acc); outline-offset: -2px; }
.link dd span:first-child::after { content: '›'; margin-left: 6px; color: var(--tl-acc); }
.pic { flex-basis: 100%; }
@media (pointer: coarse) { .link { min-height: 44px; } }
dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; font-size: 13px; font-weight: 600; color: var(--tl-strong); }
dd span { min-width: 0; overflow-wrap: anywhere; }
dd small { font-size: 11.5px; font-weight: 500; color: var(--tl-dim); }
.empty dd, .unknown dd, .lost dd { color: var(--tl-dim); font-weight: 500; }
.tier { color: var(--tier); }
.note { margin: 6px 0 0; font-size: 11px; color: var(--tl-dim); }
h4 { margin: 16px 0 2px; color: var(--tl-strong); }
</style>
