<script setup lang="ts">
/**
 * The main window: one bar of sections over a content area. Telemetry is drawn right here and stays
 * mounted; the website sections live in a view the main process lays over the content area
 * (electron/modules/main-view.ts). What shows underneath it (skeleton, error) is this page's.
 * The search results are a see-through view over all of it (electron/modules/search-drop.ts); the field is here.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import '../window-bar.css';
import type { MainSection, MainViewState } from '../../shared/main-view';
import { isWebSection, LEADERBOARD_IN_MENUS } from '../../shared/main-view';
import type { TelemetryPerson } from '../../shared/telemetry/page-types';
import TelemetryPage from '../telemetry/TelemetryPage.vue';
import WebSkeleton from '../main-window/WebSkeleton.vue';
import MapSharePrompt from '../components/MapSharePrompt.vue';
import WhatsNewPage from '../main-window/WhatsNewPage.vue';
import { CircleUser, Settings } from 'lucide-vue-next';

const api = window.voidlogMainView;
const SECTIONS: { key: MainSection; label: string }[] = [
  { key: 'telemetry', label: 'Telemetry' },
  { key: 'profile', label: 'Profile' },
  ...(LEADERBOARD_IN_MENUS ? [{ key: 'leaderboard', label: 'Leaderboard' } as const] : []),
  { key: 'my-orgs', label: 'Org' },
  { key: 'map', label: 'Map' },
  { key: 'events', label: 'Events' },
  { key: 'wiki', label: 'Wiki' },
  { key: 'missions', label: 'Missions' },
];

const view = shallowRef<MainViewState>({ section: 'telemetry', opened: 0, web: { phase: 'idle', problem: null, busy: false } });
const ready = ref(false);
const section = computed(() => view.value.section);
const web = computed(() => view.value.web);
/** Telemetry mounts the first time it is opened, then stays (paused while hidden). */
const telemetryUsed = ref(false);
const player = shallowRef<TelemetryPerson | null>(null);
watch([section, ready], () => ready.value && section.value === 'telemetry' && (telemetryUsed.value = true));

/** The app's settings, the same window as the feed's cog. */
const openSettings = () => void window.logMonitorApi.openSettingsWindow();
const open = (s: MainSection) => {
  clearSearch();
  if (s === 'telemetry') player.value = null;
  void api?.open(s);
};
/** The search field. Its dropdown is told what is typed; it asks, draws and opens (electron/modules/search-drop.ts). */
const field = window.voidlogSearchField;
const query = ref('');
const say = () => field?.text(query.value);
const clearSearch = () => {
  query.value = '';
  field?.close();
};
const searchKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    clearSearch();
  } else if (query.value && ['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) {
    e.preventDefault();
    field?.key(e.key);
  }
};
/** A click anywhere else in the window closes the dropdown. */
const outside = (e: PointerEvent) => (e.target as Element).closest?.('.find') || field?.close();

const PROBLEM = {
  offline: { title: 'You are offline', text: 'This section comes from VOIDLOG.GG. It opens by itself once your connection is back. Telemetry keeps working without it.' },
  server: { title: 'VOIDLOG.GG is not available', text: 'The website is down or restarting. Trying again by itself. Telemetry keeps working without it.' },
  timeout: { title: 'VOIDLOG.GG is taking too long', text: 'No answer after half a minute. Trying again by itself. Telemetry keeps working without it.' },
  missing: { title: 'This page is not available', text: 'VOIDLOG.GG has no page for this tab right now. Telemetry keeps working without it.' },
  internal: { title: 'This section could not be opened', text: 'Try again. If it keeps happening, restart VOIDLOG.GG. Telemetry keeps working without it.' },
} as const;
const problem = computed(() => (web.value.phase === 'error' ? PROBLEM[web.value.problem ?? 'server'] : null));
const busy = computed(() => isWebSection(section.value) && (web.value.busy || web.value.phase === 'loading' || web.value.phase === 'slow'));

const news = window.voidlogWhatsNew;
const version = ref('');
const useTheme = (id: string) => void window.voidlogTheme?.choose({ ship: id, foot: 'same' });
watch(section, async (s) => { if (s === 'whats-new' && !version.value) version.value = (await window.logMonitorApi.getAppVersion().catch(() => '')) ?? ''; }, { immediate: true });

const signedIn = ref(false);
const auth = async () => (signedIn.value = !!(await window.logMonitorApi.authGetStatus?.().catch(() => null))?.isAuthenticated);

/** A narrow field has no room for the long hint: it is never cut. */
const shortHint = ref(false);

const bar = ref<HTMLElement | null>(null);
const box = ref<HTMLInputElement | null>(null);
const offs: Array<(() => void) | undefined> = [];
let ro: ResizeObserver | undefined;
let fieldRo: ResizeObserver | undefined;
const online = () => {
  if (web.value.phase === 'error') api?.retry();
};
const find = () => {
  box.value?.focus();
  box.value?.select();
  say();
};
const shortcut = (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    find();
  }
};
onMounted(async () => {
  offs.push(
    api?.onState((s) => (view.value = s)),
    api?.onFind?.(() => find()),
    window.voidlogTelemetry?.onShow((p) => (player.value = p)),
    window.logMonitorApi.onAuthStatusChanged?.(() => void auth()) as (() => void) | undefined,
    field?.onCleared(() => (query.value = '')),
  );
  window.addEventListener('online', online);
  window.addEventListener('keydown', shortcut);
  window.addEventListener('pointerdown', outside);
  void auth();
  player.value = (await window.voidlogTelemetry?.takePending().catch(() => null)) ?? null;
  const height = () => bar.value?.offsetHeight ?? 56;
  // the search dropdown hangs from the bar itself, over any notice under it
  const barHeight = () => bar.value?.querySelector<HTMLElement>('.mw-bar')?.offsetHeight ?? 56;
  const s = await api?.ready(height()).catch(() => null);
  if (s) view.value = s;
  ready.value = true;
  ro = new ResizeObserver(() => api?.header(height(), barHeight()));
  if (bar.value) ro.observe(bar.value);
  if (box.value) {
    fieldRo = new ResizeObserver(() => (shortHint.value = (box.value?.offsetWidth ?? 0) < 230));
    fieldRo.observe(box.value);
  }
});
onBeforeUnmount(() => {
  offs.forEach((f) => f?.());
  ro?.disconnect();
  fieldRo?.disconnect();
  window.removeEventListener('online', online);
  window.removeEventListener('keydown', shortcut);
  window.removeEventListener('pointerdown', outside);
});
</script>

<template>
  <div class="mw">
    <!-- What is above the content area is measured: the website view starts below it. -->
    <div ref="bar" class="mw-head">
    <header class="mw-bar">
      <i class="window-drag" aria-hidden="true" />
      <div class="brand"><img src="/voidlog-icon-colour.png" alt="" /><span>VOIDLOG<i>.GG</i></span></div>
      <button v-if="view.back && isWebSection(section)" type="button" class="back" title="Back to Telemetry" aria-label="Back to Telemetry" @click="open('telemetry')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>Telemetry</button>
      <nav class="nav" aria-label="Sections">
        <button v-for="s in SECTIONS" :key="s.key" type="button" :class="{ on: section === s.key && ready && !view.back }" :aria-current="section === s.key && ready && !view.back ? 'page' : undefined" @click="open(s.key)">{{ s.label }}</button>
      </nav>
      <div class="find">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20.5 20.5 16 16" /></svg>
        <input ref="box" v-model="query" type="search" maxlength="60" :placeholder="shortHint ? 'Search' : 'Search wiki, players, orgs'" aria-label="Search" spellcheck="false" @input="say" @keydown="searchKey" @click="say" />
        <button v-if="query" type="button" class="x" aria-label="Clear search" @click="clearSearch"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </div>
      <div class="tools">
      <button type="button" class="set" title="Settings" aria-label="Settings" @click="openSettings">
        <Settings :size="18" aria-hidden="true" />
      </button>
      <button v-if="signedIn" type="button" class="set" :class="{ on: section === 'profile-settings' }" title="Account settings" aria-label="Account settings" @click="open('profile-settings')">
        <CircleUser :size="18" aria-hidden="true" />
      </button>
      </div>
      <i class="load" :class="{ busy }" aria-hidden="true" />
    </header>
    <!-- one thing at a time: the question waits until the news is closed -->
    <MapSharePrompt v-if="section !== 'whats-new'" />
    </div>

    <div class="mw-body">
      <div v-if="telemetryUsed" v-show="section === 'telemetry'" class="fill"><TelemetryPage :active="section === 'telemetry'" :open-player="player" /></div>
      <WhatsNewPage v-if="section === 'whats-new'" class="fill" :version="version" :use-theme="useTheme" @looks="news?.looks()" @done="news?.done()" @earlier="news?.earlier()" />
      <template v-if="ready && isWebSection(section)">
        <div v-if="problem" class="state" role="alert">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-3-2.1M12 20h.01" /></svg>
          <h1>{{ problem.title }}</h1>
          <p>{{ problem.text }}</p>
          <button type="button" class="go" :disabled="web.busy" @click="api?.retry()">{{ web.busy ? 'Trying…' : 'Try again' }}</button>
        </div>
        <template v-else-if="web.phase !== 'ready'">
          <WebSkeleton :section="section" />
          <div v-if="web.phase === 'slow'" class="slow" role="status">VOIDLOG.GG is slow to answer. Still loading. <button type="button" @click="api?.retry()">Start again</button></div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.mw { height: 100vh; display: flex; flex-direction: column; overflow: hidden; background: var(--th-bg, #0b0b0e); color: var(--th-text, #ececf1); font-family: Inter, 'Segoe UI', system-ui, sans-serif; }
button { background: none; border: 0; cursor: pointer; color: inherit; font: inherit; }
button:focus { outline: none; }
button:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: -2px; }
svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }

/* 142 px on the right belong to the window buttons (window-bar.css). Dragging works anywhere between the controls. */
.mw-head { flex: none; }
.mw-bar { position: relative; flex: none; display: flex; align-items: center; gap: 4px 18px; height: 56px; padding: 0 142px 0 16px; background: var(--th-panel, #131317); border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.nav, .find, .tools, .back { -webkit-app-region: no-drag; }
.brand { display: flex; align-items: center; gap: 10px; font-size: 15px; font-weight: 700; color: var(--th-strong, #fff); }
.brand img { width: 24px; height: 24px; }
.brand i { font-style: normal; color: var(--th-acc, #8484fc); }
.back { display: flex; align-items: center; gap: 4px; height: 30px; padding: 0 10px 0 5px; border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 55%, transparent); border-radius: 4px; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--th-strong, #fff); }
.back:hover { background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 16%, transparent); }
.nav { display: flex; align-self: stretch; }
/* The sections as the feed window's tabs: small capitals, the open one white with an accent underline. */
.nav button { position: relative; padding: 0 13px; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--th-dim, #a1a1ae); white-space: nowrap; }
.nav button:hover { color: var(--th-strong, #fff); }
.nav button.on { color: var(--th-strong, #fff); }
.nav button.on::after { content: ''; position: absolute; inset: auto 13px 0; height: 2px; background: var(--th-acc, rgb(99, 99, 247)); }
.find { position: relative; flex: 1; max-width: 460px; margin-left: auto; min-width: 0; color: var(--th-faint, #8a8a96); }
.find > svg { position: absolute; left: 11px; top: 8.5px; pointer-events: none; }
.find input { width: 100%; height: 34px; padding: 0 34px 0 36px; background: var(--th-raise, #1b1b21); border: 1px solid var(--th-line, rgba(255, 255, 255, 0.12)); border-radius: 4px; color: var(--th-strong, #fff); font: inherit; font-size: 13.5px; outline: none; }
.find input:focus { border-color: var(--th-acc, #8484fc); }
.find input::placeholder { color: var(--th-faint, #8a8a96); }
.find input::-webkit-search-cancel-button { display: none; }
.x { position: absolute; right: 2px; top: 2px; width: 30px; height: 30px; display: grid; place-items: center; }
.x svg { width: 13px; height: 13px; }
.tools { flex: none; display: flex; gap: 2px; margin-left: -8px; }
.set { width: 34px; height: 34px; display: grid; place-items: center; color: var(--th-dim, #b4b4bf); }
.set:hover, .set.on { color: var(--th-strong, #fff); }

/* Page to page: the old one stays, this line says the next is coming. */
.load { position: absolute; left: 0; bottom: -1px; height: 2px; width: 100%; overflow: hidden; opacity: 0; transition: opacity 0.2s; pointer-events: none; }
.load::after { content: ''; position: absolute; inset: 0; width: 30%; background: var(--th-acc, #8484fc); }
.load.busy { opacity: 1; transition-delay: 0.15s; }
.load.busy::after { animation: run 1.1s ease-in-out infinite; }
@keyframes run { from { transform: translateX(-100%); } to { transform: translateX(340%); } }

.mw-body { position: relative; flex: 1; min-height: 0; }
.fill { position: absolute; inset: 0; }
.state { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; background: var(--th-raise, #171719); }
.state > svg { width: 46px; height: 46px; stroke-width: 1.4; color: var(--th-acc, #8484fc); }
.state h1 { margin: 16px 0 6px; font-size: 24px; font-weight: 700; color: var(--th-strong, #fff); }
.state p { margin: 0; max-width: 46ch; color: var(--th-dim, #a9a9b6); }
.go { margin-top: 20px; min-width: 120px; padding: 9px 20px; background: var(--th-acc, #8484fc); color: var(--th-on-acc, #0b0b0e); font-weight: 700; }
.go:hover { background: var(--th-acc-hi, #a5a5ff); }
.go:disabled { opacity: 0.6; cursor: default; }
.slow { position: absolute; left: 50%; bottom: 28px; transform: translateX(-50%); width: max-content; max-width: calc(100% - 32px); padding: 10px 16px; background: var(--th-raise, #26262b); font-size: 13.5px; }
.slow button { margin-left: 8px; color: var(--th-acc-hi, #a5a5ff); font-weight: 600; }
.slow button:hover { text-decoration: underline; }

@media (max-width: 1080px) { .brand span { display: none; } }
@media (max-width: 900px) {
  .mw-bar { flex-wrap: wrap; height: auto; padding: 8px 12px 0; }
  .brand { order: 0; }
  .back { order: 0; }
  .find { order: 1; max-width: none; margin: 0; }
  .tools { order: 2; margin-right: 130px; }
  .tools ~ .load { order: 4; }
  .nav { order: 3; width: 100%; height: 36px; overflow-x: auto; scrollbar-width: none; }
  .nav button { padding: 0 10px; font-size: 12px; }
  .nav button.on::after { inset-inline: 10px; }
}
/* Too narrow for one row: two rows of four, so that no section is out of sight. */
@media (max-width: 679px) {
  .nav { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); height: auto; overflow: visible; margin-top: 5px; }
  .nav button { height: 30px; padding: 0 2px; font-size: 11.5px; letter-spacing: 0.02em; }
  .nav button.on::after { inset-inline: 18px; }
  /* The way back takes the logo's room, so the search word stays whole. */
  .mw-bar:has(.back) .brand { display: none; }
}
@media (prefers-reduced-motion: reduce) { .load.busy::after { animation: none; width: 100%; } }
</style>

<style>
.cet-container { position: relative !important; top: 0 !important; bottom: 0; overflow: hidden !important; z-index: 1; }
</style>
