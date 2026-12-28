<script setup lang="ts">
/**
 * The bar of the wiki window: logo, title and "Open in browser", with the window buttons (custom-electron-titlebar)
 * on the right, as every other window. The window is dragged by it. 56 px, like the main window's bar.
 */
import { onMounted, ref } from 'vue';
import '../window-bar.css';

const logo = new URL('voidlog-icon-colour.png', document.baseURI).href;
const browser = () => void window.logMonitorApi.invoke('wiki-window:browser');
const failed = ref(false);
const shown = ref(false);
const retry = () => void window.logMonitorApi.invoke('wiki-window:retry');
// the page's view lies over this window below the bar; it is taken away when a page did not load
onMounted(() =>
  window.ipcRenderer?.on('wiki-window:failed', (_e: unknown, problem: unknown, there: unknown) => {
    failed.value = problem === true;
    shown.value = there === true;
  }),
);
</script>

<template>
  <header class="wwb">
    <i class="window-drag" aria-hidden="true" />
    <div class="brand"><img :src="logo" alt="" /><span class="label">VOIDLOG.GG</span><span class="title">Wiki</span></div>
    <button type="button" class="out" data-test="wiki-browser" @click="browser">Open in browser</button>
  </header>
  <main class="body">
    <i v-if="!failed && !shown" class="line" aria-hidden="true" />
    <template v-if="failed">
      <p role="alert">This page didn't load.</p>
      <button type="button" class="again" data-test="wiki-retry" @click="retry">Try again</button>
    </template>
    <p v-else-if="!shown" class="wait" role="status">Loading…</p>
  </main>
</template>

<style>
html, body, #app { margin: 0; height: 100%; background: var(--th-bg, #0b0b0e) !important; overflow: hidden; }
.cet-container { position: relative !important; top: 0 !important; overflow: hidden !important; background: var(--th-bg, #0b0b0e) !important; }
</style>

<style scoped>
/* 142 px on the right belong to the window buttons (window-bar.css). */
.wwb { position: relative; display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 142px 0 16px; box-sizing: border-box; background: var(--th-panel, #131317); border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); color: var(--th-text, #ececf1); font-family: Inter, 'Segoe UI', system-ui, sans-serif; user-select: none; }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brand img { width: 22px; height: 22px; }
.label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.16em; color: var(--th-dim, #a1a1ae); }
.title { font-size: 14px; font-weight: 600; color: var(--th-strong, #fff); }
.out { margin-left: auto; padding: 5px 10px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.14)); border-radius: 2px; background: none; color: var(--th-dim, #a1a1ae); font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; -webkit-app-region: no-drag; }
.out:hover, .again:hover { color: var(--th-strong, #fff); background: var(--th-raise, #1b1b21); }
.out:focus-visible, .again:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
.body { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; height: calc(100vh - 56px); background: var(--th-bg, #0b0b0e); color: var(--th-dim, #a1a1ae); font-family: Inter, 'Segoe UI', system-ui, sans-serif; font-size: 13px; }
.body p { margin: 0; }
/* the narrowest window: the logo says whose it is */
@media (max-width: 500px) { .label { display: none; } }
/* a thin line runs under the bar while the page loads */
.line { position: absolute; top: 0; left: 0; width: 30%; height: 2px; background: var(--th-acc, #8484fc); animation: run 1.2s ease-in-out infinite; }
@keyframes run { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .line { width: 100%; animation: none; opacity: .5; } }
.again { padding: 6px 14px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.14)); border-radius: 2px; background: none; color: var(--th-text, #ececf1); font: inherit; cursor: pointer; }
</style>
