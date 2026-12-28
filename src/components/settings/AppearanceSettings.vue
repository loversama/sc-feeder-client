<script setup lang="ts">
/** The "Appearance" card: the look in a ship and on foot, with a live preview. The main process decides (modules/theme.ts). */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import SettingsCard from './SettingsCard.vue';
import SettingRow from './SettingRow.vue';
import { AUTO_READY, readChoice, START_CHOICE, type ThemeChoice } from '../../../shared/themes/choice';
import { THEME_LIST } from '../../../shared/themes/list';
import { STILL_MS } from '../../../shared/themes/showing';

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
/** Looked at, not chosen: the pointer or the keyboard is on it. Changes the preview only. */
const tried = ref('');
/** What the whole app wears now. */
const worn = ref('default');
/** Which of the two the pictures set, when both are chosen by hand. */
const part = ref<'ship' | 'foot'>('ship');

const known = (id: string) => THEME_LIST.some((t) => t.id === id);
const nameOf = (id: string) => THEME_LIST.find((t) => t.id === id)?.name ?? 'Default';
/** Default has a button of its own. */
const makers = THEME_LIST.filter((t) => t.id !== 'default');
/** An id kept from another version, unknown here, is worn as Default. */
const isMaker = (id: string) => makers.some((t) => t.id === id);
const shipMode = computed(() => (choice.value.ship === 'auto' && auto.value ? 'auto' : isMaker(choice.value.ship) ? 'choose' : 'default'));
const footMode = computed(() => (choice.value.foot === 'same' ? 'same' : isMaker(choice.value.foot) ? 'choose' : 'default'));
const previewed = computed(() => tried.value || worn.value);
/** Last ones chosen by hand, so "Choose" brings them back. */
const last = ref({ ship: 'aegis', foot: '' });

const take = (c: unknown) => {
  choice.value = readChoice(c);
  if (isMaker(choice.value.ship)) last.value.ship = choice.value.ship;
  if (isMaker(choice.value.foot)) last.value.foot = choice.value.foot;
};
/** The main process puts it on in every window at once, and says what that is. */
async function choose(patch: Partial<ThemeChoice>): Promise<void> {
  const got = await api?.choose(patch);
  take(got?.choice ?? { ...choice.value, ...patch });
  if (got) worn.value = got.worn;
}
function setShip(mode: string): void {
  part.value = 'ship';
  void choose({ ship: mode === 'choose' ? last.value.ship : mode });
}
function setFoot(mode: string): void {
  part.value = mode === 'choose' ? 'foot' : 'ship';
  void choose({ foot: mode === 'choose' ? last.value.foot || last.value.ship : mode });
}
const picking = computed(() => shipMode.value === 'choose' || footMode.value === 'choose');
const both = computed(() => shipMode.value === 'choose' && footMode.value === 'choose');
const target = computed(() => (both.value ? part.value : footMode.value === 'choose' ? 'foot' : 'ship'));
const chosen = computed(() => choice.value[target.value]);
const pick = (id: string, on = target.value) => void choose(on === 'foot' ? { foot: id } : { ship: id });
/** The other of the two: its pictures, and its look on the app. */
function setPart(p: 'ship' | 'foot'): void {
  part.value = p;
  pick(choice.value[p], p);
}

const src = computed(() => `./theme-preview.html#${previewed.value}`);
/** The look changed by itself, e.g. the player took another ship while the card is open. */
const again = () => { worn.value = document.documentElement.dataset.theme || 'default'; };
const gone = () => api?.card(false);
let off: (() => void) | undefined;
let still: ReturnType<typeof setInterval> | undefined;
onMounted(async () => {
  window.addEventListener('voidlog:theme', again);
  window.addEventListener('pagehide', gone);
  still = setInterval(() => api?.card(true), STILL_MS);
  off = api?.onChoice(take);
  const got = await api?.choice();
  if (!got) return;
  auto.value = got.auto;
  worn.value = got.worn;
  take(got.choice);
});
onUnmounted(() => {
  off?.();
  clearInterval(still);
  window.removeEventListener('voidlog:theme', again);
  window.removeEventListener('pagehide', gone);
  gone();
});
</script>

<template>
  <SettingsCard title="Appearance" anchor="appearance">
    <SettingRow label="In a ship">
      <template v-if="shipMode === 'auto'" #help>Follows the ship you sit in.<br>Auto needs game telemetry. Only you see it, but it shows if you stream or share your screen.</template>
      <el-radio-group :model-value="shipMode" aria-label="Look in a ship" @change="(v: any) => setShip(String(v))">
        <el-radio value="default">Default</el-radio>
        <el-radio v-if="auto" value="auto">Auto, by ship</el-radio>
        <el-radio value="choose">Choose</el-radio>
      </el-radio-group>
    </SettingRow>
    <SettingRow label="On foot">
      <el-radio-group :model-value="footMode" aria-label="Look on foot" @change="(v: any) => setFoot(String(v))">
        <el-radio value="same">Same as in the ship</el-radio>
        <el-radio value="default">Default</el-radio>
        <el-radio value="choose">Choose</el-radio>
      </el-radio-group>
    </SettingRow>

    <div class="look">
      <iframe class="live" :src="src" title="Preview of the look" tabindex="-1" />
      <p class="name" aria-live="polite">{{ nameOf(previewed) }}</p>
    </div>

    <template v-if="picking">
      <el-radio-group v-if="both" :model-value="part" class="which" size="small" aria-label="The look you choose is for" @change="(v: any) => setPart(v)">
        <el-radio-button value="ship">In a ship</el-radio-button>
        <el-radio-button value="foot">On foot</el-radio-button>
      </el-radio-group>
      <div class="swatches" role="group" :aria-label="target === 'foot' ? 'Look on foot' : 'Look in a ship'" @mouseleave="tried = ''">
        <button
          v-for="t in makers" :key="t.id" type="button" class="swatch" :class="{ on: chosen === t.id }" :aria-pressed="chosen === t.id"
          @click="pick(t.id)" @mouseenter="tried = t.id" @focus="tried = t.id" @blur="tried = ''"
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
