<script setup lang="ts">
/** The "Appearance" card: the look in a ship and on foot, with a live preview. The main process decides (modules/theme.ts). */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import SettingsCard from './SettingsCard.vue';
import SettingRow from './SettingRow.vue';
import { AUTO_READY, readChoice, START_CHOICE, type ThemeChoice } from '../../../shared/themes/choice';
import { THEME_LIST } from '../../../shared/themes/list';

/**
 * The corner of a real panel in each look. After a change to the themes, with the previews built (scripts/themes/shoot.mjs):
 *   CLIP=770,56,270,80 SCALE=1.5 node scripts/themes/shoot.mjs <telemetry build> <feed build> <css dir> src/components/settings/looks default,aegis,… pilot-1930
 */
const looks = import.meta.glob<string>('./looks/*.webp', { eager: true, query: '?url', import: 'default' });
/** None yet for a new theme: its colours stand there instead. */
const lookOf = (id: string): string | undefined => looks[`./looks/${id}.webp`];

const api = window.voidlogTheme;
const choice = ref<ThemeChoice>({ ...START_CHOICE });
const auto = ref(AUTO_READY);
/** Looked at, not chosen: the pointer or the keyboard is on it. */
const tried = ref('');
/** Which of the two the swatches set. */
const part = ref<'ship' | 'foot'>('ship');

const known = (id: string) => THEME_LIST.some((t) => t.id === id);
const nameOf = (id: string) => THEME_LIST.find((t) => t.id === id)?.name ?? 'Default';
/** Kept from another version, unknown here: it is worn as Default. */
const shipMode = computed(() => (choice.value.ship === 'auto' && auto.value ? 'auto' : known(choice.value.ship) && choice.value.ship !== 'default' ? 'choose' : 'default'));
const footMode = computed(() => (choice.value.foot === 'same' ? 'same' : 'own'));
const worn = computed(() => {
  const own = part.value === 'foot' && choice.value.foot !== 'same' ? choice.value.foot : choice.value.ship;
  return known(own) ? own : 'default';
});
const previewed = computed(() => tried.value || worn.value);
/** Last one chosen by hand, so "Choose" brings it back. */
const last = ref('aegis');

const take = (c: unknown) => {
  choice.value = readChoice(c);
  if (known(choice.value.ship) && choice.value.ship !== 'default') last.value = choice.value.ship;
};
async function choose(patch: Partial<ThemeChoice>): Promise<void> {
  tried.value = '';
  take((await api?.choose(patch)) ?? { ...choice.value, ...patch });
}
function setShip(mode: string): void {
  part.value = 'ship';
  void choose({ ship: mode === 'choose' ? last.value : mode });
}
function setFoot(mode: string): void {
  part.value = mode === 'own' ? 'foot' : 'ship';
  void choose({ foot: mode === 'own' ? (known(choice.value.ship) ? choice.value.ship : 'default') : 'same' });
}
const pick = (id: string) => void choose(part.value === 'foot' ? { foot: id } : { ship: id });
const picking = computed(() => shipMode.value === 'choose' || footMode.value === 'own');
const both = computed(() => shipMode.value === 'choose' && footMode.value === 'own');
const target = computed(() => (both.value ? part.value : footMode.value === 'own' ? 'foot' : 'ship'));
const chosen = computed(() => choice.value[target.value]);
const pickFor = (id: string) => {
  part.value = target.value;
  pick(id);
};

const src = computed(() => `./theme-preview.html#${previewed.value}`);
let off: (() => void) | undefined;
onMounted(async () => {
  const got = await api?.choice();
  if (got) {
    auto.value = got.auto;
    take(got.choice);
  }
  off = api?.onChoice(take);
});
onUnmounted(() => off?.());
</script>

<template>
  <SettingsCard title="Appearance" anchor="appearance">
    <SettingRow label="In a ship" :help="shipMode === 'auto' ? 'Auto needs game telemetry. Only you see it, but it shows if you stream or share your screen.' : undefined">
      <el-radio-group :model-value="shipMode" aria-label="Look in a ship" @change="(v: any) => setShip(String(v))">
        <el-radio value="default">Default</el-radio>
        <el-radio value="choose">Choose</el-radio>
        <el-radio v-if="auto" value="auto">Auto, by ship</el-radio>
      </el-radio-group>
    </SettingRow>
    <SettingRow label="On foot">
      <el-radio-group :model-value="footMode" aria-label="Look on foot" @change="(v: any) => setFoot(String(v))">
        <el-radio value="same">Same as in the ship</el-radio>
        <el-radio value="own">Choose</el-radio>
      </el-radio-group>
    </SettingRow>

    <div class="look">
      <iframe class="live" :src="src" title="Preview of the look" tabindex="-1" />
      <p class="name" aria-live="polite">{{ nameOf(previewed) }}</p>
    </div>

    <template v-if="picking">
      <el-radio-group v-if="both" v-model="part" class="which" size="small" aria-label="The look you choose is for">
        <el-radio-button value="ship">In a ship</el-radio-button>
        <el-radio-button value="foot">On foot</el-radio-button>
      </el-radio-group>
      <div class="swatches" role="group" :aria-label="target === 'foot' ? 'Look on foot' : 'Look in a ship'" @mouseleave="tried = ''">
        <button
          v-for="t in THEME_LIST" :key="t.id" type="button" class="swatch" :class="{ on: chosen === t.id }" :aria-pressed="chosen === t.id"
          @click="pickFor(t.id)" @mouseenter="tried = t.id" @focus="tried = t.id" @blur="tried = ''"
        >
          <img v-if="lookOf(t.id)" :src="lookOf(t.id)" :style="{ background: t.color.bg }" alt="" width="270" height="80" decoding="async">
          <i v-else :style="{ background: t.color.bg }" aria-hidden="true"><b :style="{ background: t.color.panel, borderColor: t.color.acc }" /><b :style="{ background: t.color.acc }" /><b :style="{ background: t.color.data }" /></i>
          <span>{{ t.name }}</span>
        </button>
      </div>
    </template>
  </SettingsCard>
</template>

<style scoped>
.look { position: relative; margin-top: 4px; }
.live { display: block; width: 100%; height: 330px; border: 1px solid var(--s-line); background: var(--s-field); pointer-events: none; }
.name { margin: 8px 0 0; color: var(--s-muted); font-size: 13px; }
.which { margin-top: 12px; }
.swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 8px; margin-top: 12px; }
.swatch { min-width: 0; padding: 6px; text-align: left; background: transparent; border: 1px solid var(--s-line); border-radius: 0; color: var(--s-text); font: inherit; font-size: 13px; cursor: pointer; }
.swatch:hover { border-color: var(--s-accent); }
.swatch:focus-visible { outline: 2px solid var(--s-accent-hover); outline-offset: 2px; }
.swatch.on { border-color: var(--s-accent); box-shadow: inset 0 0 0 1px var(--s-accent); color: var(--s-strong); }
.swatch img { display: block; width: 100%; height: 34px; object-fit: cover; object-position: 0 50%; }
.swatch i { display: flex; align-items: flex-end; gap: 4px; height: 34px; padding: 6px; }
.swatch i b { height: 100%; flex: 1; }
.swatch i b:nth-child(1) { flex: 3; border: 1px solid; }
.swatch i b:nth-child(3) { height: 50%; }
.swatch span { display: block; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 760px) { .live { height: 300px; } }
</style>
