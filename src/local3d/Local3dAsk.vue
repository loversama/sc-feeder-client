<script setup lang="ts">
/** The one question. Only this page can say yes; a click beside it, Escape or "Not now" change nothing. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { gigabytes, MIN_FREE_DISK_BYTES, missingToBegin, MODELS_SIZE_BYTES, sizeWords, type Local3dState } from '../../shared/local3d';

const api = window.voidlogLocal3d!;
const state = ref<Local3dState | null>(null);
const wrongFolder = ref(false);
const busy = ref(false);
const title = ref<HTMLElement | null>(null);
const box = ref<HTMLElement | null>(null);

const missing = computed(() => (state.value ? missingToBegin(state.value.free, state.value.space) : 0));
const low = computed(() => missing.value > 0);
const where = computed(() => (state.value?.drive ? `Free on ${state.value.drive}` : 'Free on this drive'));

async function look(): Promise<void> {
  state.value = await api.state();
}
async function yes(): Promise<void> {
  if (busy.value || low.value) return;
  busy.value = true;
  await api.yes();
}
async function choose(): Promise<void> {
  const chosen = await api.chooseFolder();
  if (!chosen) return;
  await look();
  wrongFolder.value = !chosen.ok || !state.value?.found;
}

/** Tab stays inside the question. */
function keys(e: KeyboardEvent): void {
  if (e.key === 'Escape') return api.close();
  if (e.key !== 'Tab' || !box.value) return;
  const stops = [...box.value.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
  if (!stops.length) return;
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at === stops.length - 1 ? 0 : at + 1;
  e.preventDefault();
  stops[next].focus();
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(async () => {
  window.addEventListener('keydown', keys);
  await look();
  await nextTick();
  // on the title, so that an Enter pressed by habit never says yes
  title.value?.focus();
  // the free space: "Build 3D" becomes active by itself
  timer = setInterval(look, 3000);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', keys);
  clearInterval(timer);
});
</script>

<template>
  <div class="dim" @click.self="api.close()">
    <div v-if="state" ref="box" class="pop" role="dialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-lead">
      <div class="in">
        <header><i aria-hidden="true" /><h2 id="ask-title" ref="title" tabindex="-1">3D from your game</h2><span aria-hidden="true" /></header>
        <div v-if="!state.found" class="c">
          <p id="ask-lead" class="lead">Star Citizen wasn't found on this PC. Where is it installed?</p>
          <p v-if="wrongFolder" class="t wrong" role="status">Star Citizen isn't in this folder. Choose the folder that contains LIVE.</p>
          <div class="acts">
            <button type="button" class="go" @click="choose">Choose folder</button>
            <button type="button" @click="api.close()">Not now</button>
          </div>
        </div>
        <div v-else class="c">
          <p id="ask-lead" class="lead">VOIDLOG can build 3D models of places, armour and weapons from the Star Citizen files on this PC.</p>
          <dl>
            <div><dt>Disk space</dt><dd>about {{ sizeWords(MODELS_SIZE_BYTES) }}</dd></div>
            <div><dt>Needed while building</dt><dd>{{ MIN_FREE_DISK_BYTES / 1e9 }} GB free</dd></div>
            <div v-if="low" id="ask-space"><dt>{{ where }}</dt><dd class="low">{{ gigabytes(state.free) }}, {{ gigabytes(missing, true) }} more needed</dd></div>
            <div><dt>Runs</dt><dd>in the background, never while you play</dd></div>
          </dl>
          <p class="t">Your game files are only read, never changed. The models stay on this PC.</p>
          <p class="t">Star Citizen's <a href="#" @click.prevent="api.link('tos')">Terms of Service</a> and <a href="#" @click.prevent="api.link('eula')">EULA</a> apply.</p>
          <div class="acts">
            <button type="button" class="go" :disabled="low || busy" :aria-describedby="low ? 'ask-space' : undefined" @click="yes">Build 3D</button>
            <button type="button" @click="api.close()">Not now</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
html, body, #app { background: transparent !important; overflow: hidden; margin: 0; height: 100%; }
</style>
<style scoped>
.dim { position: fixed; inset: 0; display: grid; place-items: center; padding: 12px; box-sizing: border-box; background: rgba(6, 6, 9, 0.68); color: var(--th-text, #ececf1); animation: in 0.15s ease-out; }
@keyframes in { from { opacity: 0; } }
*, *::before, *::after { box-sizing: border-box; }
.pop { width: 100%; max-width: 468px; max-height: calc(100vh - 24px); overflow: auto; padding: 1px; background: linear-gradient(180deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 45%, transparent), rgba(255, 255, 255, 0.11) 46px), var(--th-panel, #131317); clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
.in { background: var(--th-panel, #131317); clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
header { display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 14px; background: linear-gradient(90deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 20%, transparent), color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 5%, transparent)); border-bottom: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 32%, transparent); }
header i { width: 5px; height: 5px; background: var(--th-acc, #8484fc); transform: rotate(45deg); }
h2 { margin: 0; font-size: 11.5px; line-height: 1; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: var(--th-strong, #fff); white-space: nowrap; outline: none; }
header span { flex: 1; height: 9px; background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 55%, transparent) 0 1.5px, transparent 1.5px 6px); opacity: 0.65; mask-image: linear-gradient(90deg, #000, transparent 85%); }
.c { padding: 18px 20px 20px; font-size: 14px; line-height: 1.5; }
p { margin: 0; }
.lead { font-size: 15px; color: var(--th-strong, #fff); }
dl { margin: 14px 0; border: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); }
dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; padding: 8px 12px; }
dl > div + div { border-top: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); }
dt { flex: none; font-size: 13px; color: var(--th-dim, #a9a9b6); }
dd { margin: 0; font-size: 13px; font-weight: 700; color: var(--th-strong, #fff); text-align: right; }
dd.low { color: #fbbf24; }
.t { font-size: 13px; color: var(--th-dim, #a9a9b6); }
.t + .t { margin-top: 8px; }
.t.wrong { margin-top: 10px; color: #fbbf24; }
a { color: var(--th-acc-hi, #a5a5ff); text-decoration: underline; }
.acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
.acts button { min-height: 38px; padding: 0 20px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.11)); border-radius: 2px; background: none; font: inherit; font-size: 11.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; white-space: nowrap; color: var(--th-text, #ececf1); cursor: pointer; }
.acts button:hover { border-color: var(--th-acc, #8484fc); background: var(--th-raise, #1b1b21); color: var(--th-strong, #fff); }
.acts .go { border-color: var(--th-acc, #8484fc); background: var(--th-acc, #8484fc); color: var(--th-on-acc, #0b0b0e); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%); }
.acts .go:hover { background: var(--th-acc-hi, #a5a5ff); color: var(--th-on-acc, #0b0b0e); }
button:focus-visible, a:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
/* inside, because of the cut corner */
.acts .go:focus-visible { outline-color: var(--th-on-acc, #0b0b0e); outline-offset: -5px; }
.acts .go:disabled { opacity: 0.4; cursor: default; }
@media (max-width: 480px) { .c { padding: 14px 14px 16px; } .lead { font-size: 14px; } .acts button { flex: 1; padding: 0 12px; } }
@media (prefers-reduced-motion: reduce) { .dim { animation: none; } }
</style>
