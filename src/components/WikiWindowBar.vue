<script setup lang="ts">
/**
 * The bar of the wiki window: logo, title and "Open in browser", with the window buttons (custom-electron-titlebar)
 * on the right, as every other window. The window is dragged by it. 56 px, like the main window's bar.
 */
import '../window-bar.css';

const logo = new URL('voidlog-icon-colour.png', document.baseURI).href;
const browser = () => void window.logMonitorApi.invoke('wiki-window:browser');
</script>

<template>
  <header class="wwb">
    <i class="window-drag" aria-hidden="true" />
    <div class="brand"><img :src="logo" alt="" /><span class="label">VOIDLOG.GG</span><span class="title">Wiki</span></div>
    <button type="button" class="out" data-test="wiki-browser" @click="browser">Open in browser</button>
  </header>
</template>

<style>
html, body, #app { margin: 0; height: 100%; background: #0b0b0e; overflow: hidden; }
.cet-container { position: relative !important; top: 0 !important; overflow: hidden !important; }
</style>

<style scoped>
/* 142 px on the right belong to the window buttons (window-bar.css). */
.wwb { position: relative; display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 142px 0 16px; box-sizing: border-box; background: #131317; border-bottom: 1px solid rgba(255, 255, 255, 0.1); color: #ececf1; font-family: Inter, 'Segoe UI', system-ui, sans-serif; user-select: none; }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brand img { width: 22px; height: 22px; }
.label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.16em; color: #a1a1ae; }
.title { font-size: 14px; font-weight: 600; color: #fff; }
.out { margin-left: auto; padding: 5px 10px; border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 2px; background: none; color: #a1a1ae; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; -webkit-app-region: no-drag; }
.out:hover { color: #fff; background: #1b1b21; }
.out:focus-visible { outline: 2px solid #a5a5ff; outline-offset: 2px; }
</style>
