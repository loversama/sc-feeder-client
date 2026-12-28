<script setup lang="ts">
/**
 * The native Telemetry page: your ship and character straight from the local game stream.
 * Works with no internet and no login. Shown in the main window and, as `standalone`, in its own window.
 */
import { flightWord } from './widgets/local-format';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import './theme.css';
import LinkedText from '../components/feed/LinkedText.vue';
import { agoText, clockTime, duration, eventView, foldEvents, IC, isNoiseEvent } from '../../shared/telemetry/live-model';
import type { TelemetryPerson } from '../../shared/telemetry/page-types';
import { provideTelemetry } from './useTelemetry';
import { autoView, builtInLayout, PEOPLE_VIEWS, VIEW_IDS, VIEWS, type ViewId } from './layout/views';
import { isPortrait, pageScale, type SizeClass } from './layout/grid';
import { autoHold, motionNow, settle as settleIn, still } from './layout/motion';
import { placeText } from './widgets/local-format';
import { kitShows } from './widgets/gear-format';
import { EVENTS_LINE, fitsRoom, footFit, footLayout, type FootRoom } from './layout/on-foot';
import CrewOpen from './parts/CrewOpen.vue';
import WidgetGrid from './parts/WidgetGrid.vue';
import StandbyPanel from './parts/StandbyPanel.vue';
import DownBanner from './parts/DownBanner.vue';
import PeopleMenu from './parts/PeopleMenu.vue';

const props = withDefaults(defineProps<{ active?: boolean; standalone?: boolean; openPlayer?: TelemetryPerson | null }>(), { active: true, standalone: false, openPlayer: null });
// while its content is in the window of its own, the docked page rests: set below, once the person is known
const poppedOut = ref(false);
const rests = ref(false);
const t = provideTelemetry(computed(() => props.active && !rests.value));
const { row, ship, events, now, state, own, person, openPerson, frame } = t;

watch(() => props.openPlayer, (p) => openPerson(p), { immediate: true });
// somebody opened from the feed shows here: the other window stays on its own
watch([poppedOut, () => !!person.value], ([out, somebody]) => (rests.value = !props.standalone && out && !somebody), { immediate: true });

// --- view: Auto follows the player, anything else is pinned ------------------------------------------
const PIN = props.standalone ? 'telemetry.view.window' : 'telemetry.view';
const saved = localStorage.getItem(PIN);
const pinned = ref<ViewId | 'auto'>(saved && saved in VIEWS ? (saved as ViewId) : 'auto');
/** Org, Party, Cams: pages about everybody, which one opened person replaces until Back. */
const roster = (v: ViewId | 'auto') => v !== 'auto' && PEOPLE_VIEWS.has(v);
/** The view of somebody opened. Its own: what you came from is still there on Back, however many views were looked at. */
const theirs = ref<ViewId | 'auto'>('auto');
watch(() => !!person.value, (open) => open && (theirs.value = roster(pinned.value) || t.followPerson.value ? 'auto' : pinned.value), { immediate: true });
const chosen = computed(() => (person.value ? theirs.value : pinned.value));
const pin = (v: ViewId | 'auto') => {
  if (person.value) {
    if (!roster(v)) return void (theirs.value = v);
    openPerson(null); // Org, Party or Cams: back to the lists
  }
  pinned.value = v;
  localStorage.setItem(PIN, v);
};
const wanted = computed(() => autoView({ inShip: !!ship.value, role: row.value.role }));
const auto = ref<ViewId>(wanted.value);
let settle: ReturnType<typeof setTimeout> | undefined;
let first = true;
// Seats change hands for a frame or two when a ship is lost: wait until the new state holds.
let before: ViewId = auto.value, switched = 0;
const follow = (v: ViewId) => {
  if (v === auto.value) return;
  [before, switched] = [auto.value, Date.now()];
  auto.value = v;
};
watch([wanted, state], ([v, s]) => {
  clearTimeout(settle);
  if (first && s === 'live') {
    first = false;
    auto.value = v;
  } else settle = setTimeout(() => follow(v), autoHold(v, before, Date.now() - switched, !ship.value && auto.value !== 'foot'));
});
const view = computed<ViewId>(() => (chosen.value === 'auto' ? auto.value : chosen.value));
// another page leaves the full view
watch(view, () => (t.opened.value = null));
// The panels move by themselves (WidgetGrid). Where the whole page is another one (game closed, a full view), it settles as one; one with an alarm at full strength.
const main = ref<HTMLElement | null>(null);
watch(view, async () => {
  const was = main.value?.lastElementChild;
  await nextTick();
  const el = main.value?.lastElementChild as HTMLElement | null | undefined;
  if (el && el !== was && !still()) settleIn(el, { ...motionNow(), special: undefined, ...(el.querySelector('.t-bad') ? { from: 1 } : {}) }, { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight }, { w: el.offsetWidth });
}, { flush: 'pre' });
// The On foot page with a figure: your own once the log has named your gear, another player's when they share theirs.
const footKit = computed(() => view.value === 'foot' && kitShows(t.kit.value));
// Your own also stands without telemetry: the log is enough for the gear, and with the game closed it shows what you wore last.
const footFromLog = computed(() => footKit.value && own.value && (state.value === 'off' || state.value === 'game-off' || t.wornAt.value !== null));
const layout = computed(() => {
  if (view.value !== 'foot') return (size: SizeClass) => builtInLayout(view.value, size, t.hasLocal.value);
  const gear = kitShows(t.kit.value);
  // your own panels keep their places, whatever they can read just now; of another player only what they share stands
  const known = {
    gear,
    // another player whose gear isn't known: the grey shape stands there, where the layout has a place for it
    figure: gear || !own.value,
    lastship: own.value ? !!t.local.value?.lastShip : !!t.theirLastShip.value,
    location: own.value || !!t.personPlace.value,
    contract: own.value,
    status: own.value,
    // without a single reading the panel is not there
    environment: !!row.value.env.length,
    trends: own.value || t.trend.value.length > 1,
    contractEmpty: !t.local.value?.contract,
    // with a signal the events line is there, and the banner of somebody down (52 px with its gap)
    taken: state.value === 'live' ? EVENTS_LINE + (row.value.condition === 'ok' ? 0 : 52) : 0,
    zoom: zoom.value,
  };
  return (size: SizeClass, room: FootRoom) => (fitsRoom(size, room) ? footFit(room, known) : footLayout(size, known));
});

// --- header ------------------------------------------------------------------------------------------
const chip = computed(() => {
  const r = row.value;
  if (state.value !== 'live') return { label: 'Standby', icon: IC.radar, cls: 'idle' };
  if (r.condition === 'dead') return { label: 'Dead', icon: IC.skull, cls: 'bad' };
  if (r.condition === 'downed') return { label: 'Downed', icon: IC.alert, cls: 'bad' };
  if (r.ship) return { label: 'In ship', icon: IC.ship, cls: '' };
  if (r.vehicle) return { label: 'In vehicle', icon: IC.ship, cls: '' };
  return { label: r.status === 'Unknown' ? 'Online' : r.status, icon: r.status === 'EVA' ? IC.eva : IC.user, cls: '' };
});
const title = computed(() => {
  if (state.value !== 'live') return person.value?.username ?? 'Telemetry';
  if (ship.value) return ship.value.name;
  if (row.value.vehicle) return row.value.vehicle.name;
  return own.value ? 'Your character' : row.value.name;
});
const sub = computed(() => {
  if (state.value !== 'live') return '';
  const v = row.value.vehicle;
  if (!ship.value && v) return [own.value ? '' : row.value.name, v.maker, row.value.seat].filter(Boolean).join(' · ');
  const parts = [own.value || !ship.value ? '' : row.value.name, ship.value?.maker ?? '', row.value.boardedAt && now.value - Date.parse(row.value.boardedAt) >= 60_000 ? `aboard ${duration(now.value - Date.parse(row.value.boardedAt))}` : ''];
  return parts.filter(Boolean).join(' · ');
});
const cells = computed(() => {
  if (state.value !== 'live') return [];
  const r = row.value;
  const out: { k: string; v: string; cls?: string }[] = [];
  if (ship.value && r.role) out.push({ k: 'Role', v: r.role });
  if (ship.value?.flight) out.push({ k: 'Flight', v: flightWord(ship.value.flight.label, t.trip.value) });
  const l = t.local.value;
  if (l?.crime) out.push({ k: 'CrimeStat', v: String(l.crime), cls: l.crime >= 3 ? 'bad' : 'warn' });
  if (l?.where) out.push({ k: l.where.armistice ? 'Armistice zone' : 'Location', v: placeText(l.where).here });
  if (r.balance) out.push({ k: 'Wallet', v: r.balance, cls: 'opt' });
  if (r.live.channel) out.push({ k: 'Channel', v: r.live.channel, cls: 'opt' });
  return out;
});
const link = computed(() => {
  if (state.value !== 'live') return { cls: 'idle', label: 'No signal' };
  const s = row.value.signal;
  if (s === 'lost') return { cls: 'idle', label: `Last seen ${agoText(now.value, row.value.live.receivedAt)} ago` };
  if (s === 'warn') return { cls: 'warn', label: 'Weak signal' };
  return { cls: 'ok', label: own.value ? 'Live' : 'Live, shared' };
});
/** Widgets with nothing to show: they give their room to the others where they can. */
const empty = computed(() => {
  const out = new Set<string>();
  if (!ticker.value.length) out.add('timeline');
  if (ship.value && !ship.value.weapons.length) out.add('weapons');
  return out;
});
const ticker = computed(() => foldEvents(events.value.filter((e) => !isNoiseEvent(e)).slice(0, 30).map(eventView)).slice(0, 12));

// --- scale on big monitors ----------------------------------------------------------------------------
const frameEl = ref<HTMLElement | null>(null);
const zoom = ref(1);
const portrait = ref(false);
let ro: ResizeObserver | undefined;
const rescale = () => {
  if (!frameEl.value?.clientWidth) return; // hidden: keep the shape it had
  const { clientWidth: w, clientHeight: h } = frameEl.value;
  zoom.value = pageScale(w, h);
  portrait.value = isPortrait(w, h);
};
onMounted(() => {
  rescale();
  ro = new ResizeObserver(rescale);
  if (frameEl.value) ro.observe(frameEl.value);
});
onBeforeUnmount(() => ro?.disconnect());

// --- pop-out -----------------------------------------------------------------------------------------
const onTop = ref(false);
let off: (() => void) | undefined;
onMounted(async () => {
  off = window.voidlogTelemetry?.onPopoutChanged((o) => (poppedOut.value = o));
  const s = await window.voidlogTelemetry?.popoutState().catch(() => null);
  if (s) [poppedOut.value, onTop.value] = [s.open, s.onTop];
});
onBeforeUnmount(() => {
  off?.();
  clearTimeout(settle);
});
const popout = () => window.voidlogTelemetry?.popout();
const toggleTop = async () => (onTop.value = (await window.voidlogTelemetry?.setOnTop(!onTop.value)) ?? false);

const TABS = [{ key: 'auto' as const, label: 'Auto', icon: 'auto', hint: 'Follows what you are doing' }, ...VIEW_IDS.map((k) => ({ key: k, ...VIEWS[k] }))];
const POP = 'M14 4h6v6M20 4l-9 9M18 14v5.5H4.5V6H10';
const PINIC = 'M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5l-1-6zM12 13v7.5';
</script>

<template>
  <div ref="frameEl" class="tl-frame">
  <i v-if="standalone" class="window-drag" aria-hidden="true" />
  <div v-if="rests" class="tl tlp away" data-test="popped-out">
    <p>Telemetry is open in its own window.</p>
    <button type="button" class="th-key" @click="popout">Show that window</button>
  </div>
  <div v-else class="tl tlp" :class="{ standalone, portrait }" :style="zoom === 1 ? undefined : { zoom }">
    <header class="bar">
      <button v-if="person" type="button" class="back" data-test="person-back" @click="openPerson(null)">Back</button>
      <div class="chip" :class="chip.cls"><svg class="tl-ic" viewBox="0 0 24 24"><path :d="chip.icon" /></svg><span>{{ chip.label }}</span></div>
      <div class="id"><b>{{ title }}</b><span v-if="sub">{{ sub }}</span></div>
      <div class="cells"><div v-for="c in cells" :key="c.k" class="cell" :class="c.cls"><span>{{ c.k }}</span><b>{{ c.v }}</b></div></div>
      <div class="right">
        <PeopleMenu />
        <div class="link" :class="link.cls" :title="own && frame?.fps ? `${Math.round(frame.fps)} updates a second from the game` : undefined"><i />{{ link.label }}</div>
        <button v-if="!standalone" type="button" class="ib th-key" :class="{ on: poppedOut }" :title="poppedOut ? 'Show the separate window' : 'Open in its own window'" :aria-label="poppedOut ? 'Show the separate window' : 'Open in its own window'" @click="popout"><svg class="tl-ic" viewBox="0 0 24 24"><path :d="POP" /></svg></button>
        <button v-else type="button" class="ib th-key" :class="{ on: onTop }" :aria-pressed="onTop" title="Keep this window on top" aria-label="Keep this window on top" @click="toggleTop"><svg class="tl-ic" viewBox="0 0 24 24"><path :d="PINIC" /></svg></button>
      </div>
    </header>

    <div class="mid">
      <nav class="rail" role="tablist" aria-label="Views">
        <button v-for="b in TABS" :key="b.key" type="button" role="tab" :aria-selected="chosen === b.key" class="th-key" :class="{ on: chosen === b.key, now: chosen === 'auto' && b.key === view && state === 'live' }" :title="b.key === 'auto' && !own ? 'Follows what they are doing' : b.hint" @click="(t.opened.value = null), pin(b.key)">
          <svg class="tl-ic" viewBox="0 0 24 24"><path :d="IC[b.icon]" /></svg><span>{{ b.label }}</span>
        </button>
      </nav>
      <main ref="main" class="main">
        <!-- Org, party and body cams are about other players: they show without your own game running. -->
        <template v-if="state === 'live' || PEOPLE_VIEWS.has(view) || footFromLog">
          <DownBanner v-if="state === 'live' && row.condition !== 'ok'" />
          <CrewOpen v-if="t.opened.value" />
          <WidgetGrid v-else :layout="layout" :empty="empty" :page="view" />
        </template>
        <StandbyPanel v-else />
      </main>
    </div>

    <!-- Org and Party run their own group's events along the bottom -->
    <footer v-if="state === 'live' && view !== 'log' && view !== 'org' && view !== 'party'" class="tick">
      <b class="latest">LATEST</b>
      <div class="run">
        <span v-for="e in ticker" :key="e.key" :class="e.severity"><b>{{ e.tag }}</b><span><LinkedText :text="e.text" :names="e.names" /></span><template v-if="e.times > 1"> ×{{ e.times }}</template><time :title="clockTime(e.at)">{{ agoText(now, e.at) }}</time></span>
        <span v-if="!ticker.length" class="none">{{ own ? 'Events from your session run along here.' : 'Their events run along here.' }}</span>
      </div>
    </footer>
  </div>
  </div>
</template>

<style scoped>
.away { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; height: 100%; }
.away button { padding: 8px 16px; cursor: pointer; }
/* Own window: the bar is the title bar, with room for the window buttons. */
.standalone .bar { margin-right: 146px; }
.window-drag { bottom: auto; height: 52px; }
.standalone .right > * { -webkit-app-region: no-drag; }
.tl-frame { position: relative; height: 100%; min-height: 0; overflow: hidden; }
.tlp { container: page / inline-size; height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.bar, .mid, .tick { margin-inline: 8px; }
.bar { flex: none; margin-top: 8px; display: flex; align-items: stretch; min-height: 44px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.chip { flex: none; display: flex; align-items: center; gap: 8px; padding: 0 22px 0 14px; font-size: 12px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-on-acc); background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%); white-space: nowrap; }
.back { flex: none; min-width: 56px; padding: 0 12px; font-size: 12px; font-weight: 700; border-right: 1px solid var(--tl-line-soft) !important; color: var(--tl-dim) !important; }
.back:hover { color: var(--tl-strong) !important; background: var(--tl-raise) !important; }
.standalone .back { -webkit-app-region: no-drag; }
.chip.bad { background: var(--tl-alarm); color: var(--tl-on-alarm); }
.chip.idle { background: var(--tl-raise); color: var(--tl-dim); }
.id { display: flex; flex-direction: column; justify-content: center; padding: 4px 14px 4px 8px; min-width: 0; flex: 0 1 auto; }
.id b { font-size: 17px; font-weight: 800; letter-spacing: 0.03em; line-height: 1.15; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.id span { font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-acc-hi); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cells { display: flex; flex: 1 1 auto; min-width: 0; overflow: hidden; }
.cell { display: flex; flex-direction: column; justify-content: center; padding: 4px 14px; border-left: 1px solid var(--tl-line-soft); flex: none; }
.cell span { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.cell.warn b { color: var(--tl-warn) !important; }
.cell.bad b { color: var(--tl-bad) !important; }
.cell b { font-size: 12.5px; font-weight: 600; color: var(--tl-strong); white-space: nowrap; }
.right { margin-left: auto; flex: none; display: flex; align-items: stretch; }
.link { display: flex; align-items: center; gap: 8px; padding: 0 14px; border-left: 1px solid var(--tl-line-soft); font-size: 10.5px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; white-space: nowrap; color: var(--tl-dim); }
.link i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.link.ok { color: var(--tl-ok); }
.link.warn { color: var(--tl-warn); }
.ib { width: 44px; display: grid; place-items: center; border-left: 1px solid var(--tl-line-soft) !important; color: var(--tl-dim) !important; }
.ib:hover { color: var(--tl-strong) !important; background: var(--tl-raise) !important; }
.ib.on { color: var(--tl-acc-hi) !important; }

.mid { flex: 1; min-height: 0; display: flex; gap: 8px; margin-block: 8px; }
.rail { flex: none; width: 66px; display: flex; flex-direction: column; gap: 2px; padding: 4px; background: var(--tl-panel); border: 1px solid var(--tl-line); overflow: auto; scrollbar-width: none; }
.rail button { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 9px 1px 8px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-dim); white-space: nowrap; }
.rail button .tl-ic { width: 18px; height: 18px; }
.rail button:hover { color: var(--tl-strong); background: var(--tl-raise); }
.rail button.now { color: var(--tl-acc-hi); box-shadow: inset 2px 0 0 var(--tl-acc); }
.rail button.on { color: var(--tl-on-acc); background: var(--tl-acc); }
.main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }

.tick { flex: none; margin-bottom: 8px; height: 28px; display: flex; align-items: center; overflow: hidden; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.run { flex: 1; min-width: 0; display: flex; overflow: hidden; white-space: nowrap; -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 70px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 70px), transparent); }
.run > span { flex: none; display: inline-flex; align-items: baseline; gap: 7px; padding: 0 14px; border-right: 1px solid var(--tl-line-soft); font-size: 12px; }
.run b { font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc-hi); }
.latest { flex: none; align-self: stretch; display: flex; align-items: center; padding: 0 14px; border-right: 1px solid var(--tl-line); font-size: 10px; font-weight: 800; letter-spacing: 0.18em; color: var(--tl-acc-hi); }
.run time { color: var(--tl-faint); font-size: 11.5px; }
.run .warn b { color: var(--tl-warn); }
.run .alert b { color: var(--tl-bad); }
.run .none { color: var(--tl-faint); border: 0; }

@container page (max-width: 1099px) { .cell.opt { display: none; } }
@container page (max-width: 820px) { .cells { display: none; } }
@container page (max-width: 520px) { .latest { display: none; } }
/* the smallest window: the signal is its dot, so that Back and the person button leave the title its room */
@container page (max-width: 520px) { .link { font-size: 0; gap: 0; padding: 0 11px; } }
/* Tall window: width is what is scarce, so the views run along the top. */
.portrait .mid { flex-direction: column; }
.portrait .rail { width: auto; flex-direction: row; padding: 3px; }
.portrait .rail button { flex: 1 0 auto; flex-direction: row; justify-content: center; gap: 8px; padding: 8px 6px; font-size: 11px; }
.portrait .rail button.now { box-shadow: inset 0 -2px 0 var(--tl-acc); }
@container page (max-width: 639px) {
  .portrait .rail button { flex-direction: column; gap: 2px; padding: 6px 4px 5px; font-size: 9.5px; letter-spacing: 0.04em; }
  .mid { flex-direction: column; }
  .rail { width: auto; flex-direction: row; padding: 3px; }
  .rail button { flex: 1 0 auto; flex-direction: column; padding: 6px 4px 5px; gap: 2px; letter-spacing: 0.04em; }
  .rail button.now { box-shadow: inset 0 -2px 0 var(--tl-acc); }
  .chip { padding: 0 18px 0 12px; }
  .chip span { display: none; }
  .link { padding: 0 10px; }
  .ib { width: 38px; }
}
</style>
