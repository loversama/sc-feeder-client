<script setup lang="ts">
/**
 * Body cams as marine head-cam cards: per org mate who shares their camera with you, the cam (still, or live
 * on a click) with the body-cam look, and their vitals from the telemetry they share with you underneath.
 * Cards fill the space (auto) or take the size from the slider (remembered); the watched card expands with
 * its vitals beside it, the others become a strip.
 * Pictures are only fetched while this widget is on screen and the window is visible; the live view runs
 * only while it is shown here (electron/modules/telemetry/page-bodycams.ts).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { CAM_STALL_MS, fitCards, type CamLive, type CamWall } from '../../../shared/telemetry/bodycam-types';
import CamCard from './CamCard.vue';

const api = window.voidlogTelemetry;
/** Own clock (the page's only ticks with your own game frames): runs only while the widget is shown. */
const now = ref(Date.now());
let tick: ReturnType<typeof setInterval> | null = null;
const root = ref<HTMLElement | null>(null);
const wall = ref<CamWall | null>(null);
const live = ref<CamLive | null>(null);
const big = ref(false);

let onScreen = false;
let sent: boolean | null = null;
const sync = () => {
  const want = onScreen && document.visibilityState === 'visible';
  if (want === sent) return;
  sent = want;
  api?.cams?.(want);
  if (tick) clearInterval(tick);
  tick = want ? setInterval(() => (now.value = Date.now()), 1000) : null;
  if (!want) big.value = false;
};
let io: IntersectionObserver | null = null;
/** The widget's inner size: tiles are laid out to fill it. */
const box = ref({ w: 0, h: 0 });
let ro: ResizeObserver | null = null;
const offs: Array<() => void> = [];
onMounted(() => {
  offs.push(api?.onCams?.((w) => (wall.value = w)) ?? (() => {}));
  offs.push(api?.onCamLive?.((l) => (live.value = l)) ?? (() => {}));
  io = new IntersectionObserver((e) => {
    onScreen = e.some((x) => x.isIntersecting);
    sync();
  });
  if (root.value) io.observe(root.value);
  ro = new ResizeObserver((e) => {
    const r = e[0]?.contentRect;
    if (r) box.value = { w: Math.floor(r.width), h: Math.floor(r.height) };
  });
  if (root.value) ro.observe(root.value);
  document.addEventListener('visibilitychange', sync);
});
onUnmounted(() => {
  io?.disconnect();
  ro?.disconnect();
  document.removeEventListener('visibilitychange', sync);
  offs.forEach((f) => f());
  if (tick) clearInterval(tick);
  if (sent) api?.cams?.(false);
});

const people = computed(() => wall.value?.people ?? []);
const watched = computed(() => (live.value ? people.value.find((p) => p.userId === live.value!.userId) ?? null : null));
const others = computed(() => (watched.value ? people.value.filter((p) => p !== watched.value) : people.value));
const stalled = computed(() => live.value?.status === 'live' && !!live.value.lastFrameAt && now.value - live.value.lastFrameAt > CAM_STALL_MS);
watch(live, (l) => {
  if (!l) big.value = false;
});

/** Card size: 0 = auto (fill the space), else the card width in px. Remembered on this PC. */
const SIZE_KEY = 'telemetry.camCardW';
const cardSize = ref(Math.max(0, Math.min(640, Number(localStorage.getItem(SIZE_KEY)) || 0)));
watch(cardSize, (v) => localStorage.setItem(SIZE_KEY, String(v)));
const VITALS_H = 104;
const TOP = 30;
const landscape = computed(() => box.value.w >= box.value.h);

const layout = computed(() => {
  const w = box.value.w;
  const h = box.value.h - TOP - (wall.value?.stale ? 22 : 0);
  if (!watched.value) return { live: null, grid: fitCards(people.value.length, w, h, VITALS_H, 8, cardSize.value) };
  // The watched card expands (vitals beside it in a landscape window, under it in a portrait one); the others
  // become a strip below.
  const n = others.value.length;
  if (big.value) return { live: { w, h, side: landscape.value }, grid: { cols: 1, cardW: 0 } };
  if (landscape.value) {
    const strip = n ? Math.max(140, Math.min(250, h * 0.3)) : 0;
    const liveH = h - strip - (n ? 8 : 0);
    const grid = fitCards(n, w, strip, VITALS_H, 8, cardSize.value ? Math.min(cardSize.value, 280) : 0);
    return { live: { w, h: liveH, side: true }, grid };
  }
  // portrait: the expanded card takes what the others leave (they get at least a third of the height)
  const gridH = n ? Math.max(h / 3, Math.min(h - (w * 9) / 16 - VITALS_H - 8, h * 0.45)) : 0;
  const grid = fitCards(n, w, gridH, VITALS_H, 8, cardSize.value);
  const rows = n ? Math.ceil(n / grid.cols) : 0;
  const used = rows ? rows * ((grid.cardW * 9) / 16 + VITALS_H) + (rows - 1) * 8 : 0;
  return { live: { w, h: Math.round(h - used - (n ? 8 : 0)), side: false }, grid };
});
const gridStyle = computed(() => ({ gridTemplateColumns: `repeat(${layout.value.grid.cols}, ${layout.value.grid.cardW}px)` }));
/**
 * When the cards are limited by the width, their pictures grow taller (up to square, cropped at the sides) so
 * the cards fill the height instead of leaving an empty band; what is still left is split above and below.
 */
const camH = computed(() => {
  if (watched.value || cardSize.value) return undefined;
  const { cols, cardW } = layout.value.grid;
  const n = people.value.length;
  if (!n || !cardW) return undefined;
  const rows = Math.ceil(n / cols);
  const h = box.value.h - TOP - (wall.value?.stale ? 22 : 0);
  const room = (h - 8 * (rows - 1)) / rows - VITALS_H;
  return Math.round(Math.max((cardW * 9) / 16, Math.min(room - 2, cardW)));
});

const EMPTY: Record<string, string> = {
  'signed-out': 'Sign in to see the body cams your org mates share with you.',
  loading: 'Looking for body cams…',
  disabled: 'Body cams are switched off on VOIDLOG.GG.',
  'no-orgs': 'Body cams are shared with orgs. Verify your org membership on voidlog.gg to see your org mates here.',
  offline: 'No connection to VOIDLOG.GG. Body cams show again once it is back.',
};
const empty = computed(() => {
  const w = wall.value;
  if (!w) return EMPTY.loading;
  if (w.status === 'server-error') return `VOIDLOG.GG answered with an error${(w.httpStatus ?? 0) >= 400 ? ` (${w.httpStatus})` : ''}. Trying again every few seconds.`;
  if (w.status !== 'ready') return EMPTY[w.status] ?? EMPTY.loading;
  return w.people.length ? '' : 'Nobody in your orgs is sharing their camera with you right now.';
});
const selfTag = computed(() => {
  const s = wall.value?.self;
  if (!s) return '';
  if (s.live) return s.viewers > 1 ? `You: LIVE, ${s.viewers} watching` : 'You: LIVE, 1 watching';
  if (s.sharing) return 'You: sharing stills';
  return s.stoppedOnWebsite ? 'You: stopped on voidlog.gg' : 'You: not sharing';
});

function open(userId: string, canLive: boolean) {
  if (live.value?.userId === userId && (live.value.status === 'live' || live.value.status === 'connecting')) return void (big.value = !big.value);
  if (!canLive) return;
  big.value = false;
  void api?.camWatch?.(userId);
}
function stop() {
  big.value = false;
  void api?.camUnwatch?.();
}
</script>

<template>
  <TlPanel title="Body cams" :tag="selfTag" :tone="wall?.self?.live ? 'warn' : 'acc'">
    <div ref="root" class="bc" :class="{ 'has-live': !!watched, big }" data-test="bodycams">
      <p v-if="empty" class="tl-empty msg" data-test="bodycams-empty">{{ empty }}</p>
      <template v-else>
        <div class="top">
          <span class="count">{{ people.length }} {{ people.length === 1 ? 'cam' : 'cams' }}</span>
          <template v-if="watched">
            <span v-if="live?.status === 'live' && !stalled" class="badge">LIVE</span>
            <b class="name">{{ watched.username }}</b>
            <button class="btn" data-test="bodycams-stop" @click="stop">{{ live?.status === 'ended' || live?.status === 'error' ? 'Back to all' : 'Stop' }}</button>
          </template>
          <span class="sp" />
          <label class="size" title="Card size (Auto fills the space)">
            <span>{{ cardSize ? 'Size' : 'Size: auto' }}</span>
            <input v-model.number="cardSize" type="range" min="0" max="640" step="40" data-test="bodycams-size" />
          </label>
        </div>
        <div v-if="watched && layout.live" class="expanded" :style="{ height: `${layout.live.h}px` }" data-test="bodycams-live">
          <CamCard :person="watched" :live="live" :stalled="stalled" :side="layout.live.side" expanded :now="now" @open="open(watched.userId, watched.canLive)" />
        </div>
        <div v-if="!big" class="grid" :style="gridStyle">
          <CamCard v-for="p in others" :key="p.userId" :person="p" :cam-h="camH" :now="now" @open="open(p.userId, p.canLive)" />
        </div>
        <p v-if="wall?.stale" class="tl-empty note">Connection trouble: these pictures may be out of date.</p>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.bc { height: 100%; display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow: hidden; }
.msg { margin: auto; text-align: center; max-width: 36ch; }
.top { height: 22px; flex: none; display: flex; align-items: center; gap: 10px; font-size: 12px; min-width: 0; }
.count { color: var(--tl-dim); }
.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sp { flex: 1; }
.size { display: flex; align-items: center; gap: 8px; color: var(--tl-dim); white-space: nowrap; }
.size input { width: 120px; accent-color: var(--tl-acc); }
.badge { background: #d33; color: #fff; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; padding: 1px 5px; }
.btn { background: none; border: 1px solid var(--tl-line, #444); color: var(--tl-text); padding: 1px 10px; cursor: pointer; font: inherit; }
.btn:hover { border-color: var(--tl-acc); }
.expanded { flex: none; display: flex; min-height: 0; }
.expanded > * { flex: 1; min-width: 0; }
.bc.big .expanded { flex: 1; height: auto !important; }
.grid { display: grid; gap: 8px; justify-content: center; align-content: safe center; flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.bc.has-live .grid { align-content: start; }
.note { font-size: 11.5px; flex: none; }
</style>
