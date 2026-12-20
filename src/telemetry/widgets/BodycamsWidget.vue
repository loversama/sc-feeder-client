<script setup lang="ts">
/**
 * Body cams: a still per org mate who shares their camera with you, with name, ship and the still's age.
 * Click one to watch live (if they allow it), click the live picture for a larger view, Stop ends it.
 * Pictures are only fetched while this widget is on screen and the window is visible; the live view runs
 * only while it is shown here (electron/modules/telemetry/page-bodycams.ts).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import { CAM_STALL_MS, fitTiles, liveSplit, type CamLive, type CamWall } from '../../../shared/telemetry/bodycam-types';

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
/** As big as fits: 1-4 cams become a row or 2x2 of large tiles; with live open, live stays big and the rest fill what is left. */
const layout = computed(() => {
  const { w, h } = box.value;
  const n = people.value.length;
  const note = wall.value?.stale ? 22 : 0;
  if (live.value && !big.value) {
    const s = liveSplit(n, w, h - note);
    return { liveH: s.liveH, ...s.grid };
  }
  return { liveH: 0, ...fitTiles(n, w, h - note) };
});
const gridStyle = computed(() => ({ gridTemplateColumns: `repeat(${layout.value.cols}, ${layout.value.tileW}px)` }));
const watched = computed(() => (live.value ? people.value.find((p) => p.userId === live.value!.userId) ?? null : null));
const stalled = computed(() => live.value?.status === 'live' && !!live.value.lastFrameAt && now.value - live.value.lastFrameAt > CAM_STALL_MS);
watch(live, (l) => {
  if (!l) big.value = false;
});

const age = (p: { ageMs: number; listedAt: number }) => {
  const s = Math.max(0, Math.round((p.ageMs + now.value - p.listedAt) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
};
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
  if (!canLive) return;
  if (live.value?.userId === userId && (live.value.status === 'live' || live.value.status === 'connecting')) return void (big.value = !big.value);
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
    <div ref="root" class="bc" :class="{ 'has-live': !!live }" data-test="bodycams">
      <p v-if="empty" class="tl-empty msg" data-test="bodycams-empty">{{ empty }}</p>
      <template v-else>
        <div v-if="live" class="live" :class="{ big }" :style="big ? undefined : { height: `${layout.liveH + 30}px` }" data-test="bodycams-live">
          <button v-if="live.image && !stalled" class="pic" :title="big ? 'Smaller' : 'Larger'" @click="big = !big"><img :src="live.image" alt="" /></button>
          <div v-else class="pic none">
            <span>{{
              live.status === 'connecting' ? 'Connecting…' : stalled ? 'No signal: the picture stopped. It comes back when their game sends again.' : live.message || 'No signal'
            }}</span>
          </div>
          <div class="bar">
            <span v-if="live.status === 'live' && !stalled" class="badge">LIVE</span>
            <b>{{ watched?.username ?? 'Live view' }}</b>
            <span v-if="watched?.ship" class="dim">{{ watched.ship }}</span>
            <span class="sp" />
            <button class="btn" data-test="bodycams-stop" @click="stop">{{ live.status === 'ended' || live.status === 'error' ? 'Back' : 'Stop' }}</button>
          </div>
        </div>
        <div class="grid" :style="gridStyle">
          <button
            v-for="p in people"
            :key="p.userId"
            class="cam"
            :class="{ on: live?.userId === p.userId, nolive: !p.canLive }"
            :title="p.canLive ? `Watch ${p.username} live` : `${p.username} shares stills only`"
            data-test="bodycams-cam"
            @click="open(p.userId, p.canLive)"
          >
            <img v-if="p.image" :src="p.image" alt="" />
            <span v-else class="ph">No picture yet</span>
            <span class="who"><b>{{ p.username }}</b><span v-if="p.ship" class="dim">{{ p.ship }}</span></span>
            <span class="meta"><span>{{ age(p) }}</span><span v-if="p.canLive" class="can">Live</span></span>
          </button>
        </div>
        <p v-if="wall?.stale" class="tl-empty note">Connection trouble: these pictures may be out of date.</p>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.bc { height: 100%; display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow: hidden; }
.msg { margin: auto; text-align: center; max-width: 36ch; }
.grid { display: grid; gap: 6px; justify-content: center; align-content: center; flex: 1; min-height: 0; }
/* With live open, the live picture and the strip stay together; any height left over goes above and below both. */
.bc.has-live { justify-content: center; }
.bc.has-live .grid { flex: none; }
.cam { position: relative; display: block; padding: 0; border: 1px solid var(--tl-line, #333); background: var(--tl-track, #1a1a1f); aspect-ratio: 16 / 9; overflow: hidden; cursor: default; color: inherit; font: inherit; text-align: left; }
.cam:not(.nolive) { cursor: pointer; }
.cam:not(.nolive):hover, .cam.on { border-color: var(--tl-acc); }
.cam img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph { position: absolute; inset: 0; display: grid; place-items: center; font-size: 11.5px; color: var(--tl-dim); }
.who, .meta { position: absolute; left: 0; right: 0; display: flex; gap: 6px; padding: 5px 8px 14px; font-size: 12px; color: #fff; text-shadow: 0 1px 2px #000; background: linear-gradient(rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0)); }
.who { top: 0; }
.who b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { bottom: 0; padding: 14px 8px 5px; justify-content: space-between; background: linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.85)); color: #e5e7eb; }
.who .dim { color: #d1d5db; }
.dim { color: var(--tl-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.can { color: #c7c7ff; font-weight: 700; }
.live { display: flex; flex-direction: column; gap: 4px; flex: none; }
.live .pic { display: block; padding: 0; border: 1px solid var(--tl-acc); background: #000; flex: 1; min-height: 0; width: 100%; cursor: zoom-in; }
.live .pic img { width: 100%; height: 100%; object-fit: contain; display: block; }
.live .pic.none { display: grid; place-items: center; padding: 12px; text-align: center; color: var(--tl-dim); font-size: 12.5px; cursor: default; }
.live.big { position: fixed; inset: 24px; z-index: 50; background: rgba(5, 5, 8, 0.96); padding: 10px; border: 1px solid var(--tl-acc); }
.live.big .pic { flex: 1; max-height: none; aspect-ratio: auto; cursor: zoom-out; }
.bar { display: flex; align-items: center; gap: 8px; font-size: 12.5px; min-width: 0; }
.bar b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sp { flex: 1; }
.badge { background: #d33; color: #fff; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; padding: 1px 5px; }
.btn { background: none; border: 1px solid var(--tl-line, #444); color: var(--tl-text); padding: 2px 10px; cursor: pointer; font: inherit; }
.btn:hover { border-color: var(--tl-acc); }
.note { font-size: 11.5px; }
</style>
