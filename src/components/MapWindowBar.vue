<script setup lang="ts">
/**
 * The bar of the Map pop-out: logo, title and "keep on top", with the window buttons (custom-electron-titlebar)
 * on the right, as every other window. The window is dragged by it. 56 px, like the main window's bar.
 */
import { onMounted, ref } from 'vue';

const logo = new URL('voidlog-icon-colour.png', document.baseURI).href;
const onTop = ref(false);
const invoke = (ch: string, ...a: unknown[]) => window.logMonitorApi.invoke(ch, ...a) as Promise<unknown>;
onMounted(async () => {
  onTop.value = !!((await invoke('map-window:state').catch(() => null)) as { onTop?: boolean } | null)?.onTop;
});
const toggleTop = async () => {
  onTop.value = (await invoke('map-window:on-top', !onTop.value).catch(() => onTop.value)) === true;
};
</script>

<template>
  <header class="mwb">
    <div class="brand"><img :src="logo" alt="" /><span class="label">VOIDLOG.GG</span><span class="title">Map</span></div>
    <button type="button" class="pin" :class="{ on: onTop }" data-test="map-on-top" :title="onTop ? 'Stop keeping on top' : 'Keep on top of other windows'" :aria-pressed="onTop" @click="toggleTop">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7" /></svg>
    </button>
  </header>
</template>

<style>
html, body, #app { margin: 0; height: 100%; background: #0b0b0e; overflow: hidden; }
/* custom-electron-titlebar: only its window buttons catch the mouse; the bar below is the title bar. */
.cet-titlebar { pointer-events: none; -webkit-app-region: no-drag !important; height: 56px !important; background: transparent !important; border: 0 !important; }
.cet-titlebar .cet-drag-region { display: none !important; }
.cet-titlebar .cet-window-controls { pointer-events: auto; height: 56px; }
.cet-titlebar .cet-control-icon { height: 56px; }
.cet-title, .cet-icon, .cet-menubar { display: none !important; }
.cet-container { position: relative !important; top: 0 !important; overflow: hidden !important; }
</style>

<style scoped>
/* 142 px on the right belong to the window buttons. */
.mwb { display: flex; align-items: center; gap: 12px; height: 56px; padding: 0 142px 0 16px; box-sizing: border-box; background: #131317; border-bottom: 1px solid rgba(255, 255, 255, 0.1); color: #ececf1; font-family: Inter, 'Segoe UI', system-ui, sans-serif; -webkit-app-region: drag; user-select: none; }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brand img { width: 22px; height: 22px; }
.label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.16em; color: #a1a1ae; }
.title { font-size: 14px; font-weight: 600; color: #fff; }
.pin { margin-left: auto; width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid transparent; border-radius: 2px; background: none; color: #a1a1ae; cursor: pointer; -webkit-app-region: no-drag; }
.pin:hover { color: #fff; background: #1b1b21; }
.pin.on { color: #fff; border-color: rgb(132, 132, 252); }
.pin svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
</style>
