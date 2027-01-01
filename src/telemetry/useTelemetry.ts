/**
 * Data behind the Telemetry page: the local stream over IPC, or another player's board from the server.
 * Widgets read it with `useTelemetry()`; they never talk to IPC themselves.
 */
import type { LiveKit } from '../../electron/modules/kit-store';
import { beatSeen } from './parts/beat-clock';
import type { BoardLastShip, LiveShip } from '../../shared/telemetry/last-ship';
import type { GearBody } from '../../shared/telemetry/gear-set';
import type { GearSource } from './figure/weapon-shot';
import { SELF_BODY, selfBody } from './cams/self-body';
import { computed, inject, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch, type ComputedRef, type InjectionKey, type Ref, type ShallowRef } from 'vue';
import { buildRow, weaponsLocked, type BoardEvent, type Row, type Ship } from '../../shared/telemetry/live-model';
import { stepHighestG, type HighestG } from './widgets/highest-g';
import { stepSituation, type SituationState } from '../../shared/telemetry/situation';
import type { Trip } from '../../shared/telemetry/trip';
import type { LastWorn, LocalPageData, PersonFrame, TelemetryPageFrame, TelemetryPerson, TrendSample } from '../../shared/telemetry/page-types';

import type { CrewMate } from '../../shared/telemetry/crew';
import type { CamLive, CamWall } from '../../shared/telemetry/bodycam-types';
import { bodyOf } from '../../shared/telemetry/live-gear';
import { silentFor } from './widgets/landing-view';
export const SELF = 'self';
/** Somebody in the ship on this page. `seat` is the game's id of their seat, '' when they are in none. */
export type Aboard = { id: string; name: string; seat: string; self?: boolean; level: '' | 'warn' | 'bad' };

/** What the page as a whole should show. */
export type PageState =
  | 'loading' // first answer not in yet (a few ms)
  | 'live'
  | 'broken' // the telemetry part of the client did not start
  | 'off' // telemetry switched off in our settings
  | 'no-game' // Star Citizen is not running
  | 'game-off' // running, but its telemetry server does not answer
  | 'passphrase'
  | 'spawning' // connected, character not in the world yet
  | 'person-waiting'
  | 'person-gone'
  | 'person-denied'
  | 'person-offline' // no answer at all
  | 'person-error'; // the server answered with an error

export type TelemetryCtx = {
  row: ComputedRef<Row>;
  ship: ComputedRef<Ship | null>;
  /** What the ship is doing and what is wrong with it; null without a ship. The only one on the page. */
  situation: ShallowRef<SituationState | null>;
  /** The highest g since whoever is shown got into the ship; null outside one. */
  highestG: ComputedRef<number | null>;
  /** Who is in this ship, as far as they share it. */
  aboard: ComputedRef<Aboard[]>;
  /** The one of them under the mouse: their row and their seat light up together. */
  hovered: Ref<string | null>;
  /** The others in your ship who share with you; empty on somebody else's page. */
  crew: Ref<CrewMate[]>;
  /** Body cams and the live view of one, for the crew. */
  camWall: Ref<CamWall | null>;
  camLive: Ref<CamLive | null>;
  /** Ask while a panel is on show; call what comes back when it goes. */
  watchCrew(): () => void;
  watchCams(): () => void;
  watchCamLive(userId: string | null): void;
  /** Whose full view is open over the page (SELF or a user id); null = the page. */
  opened: Ref<string | null>;
  events: ComputedRef<BoardEvent[]>;
  /** When your game last sent anything; 0 on another player's page. */
  heard: Ref<{ at: number; silent: number }>;
  trend: Ref<TrendSample[]>;
  /** 5.0.205 fields; null on another player's page. */
  local: ComputedRef<LocalPageData | null>;
  /** The quantum jump of whoever is shown: your own, or what they share. */
  trip: ComputedRef<Trip | null>;
  /** Another player's place, when they share it; null on your own page (that is in `local.where`). */
  personPlace: ComputedRef<{ id: string; name: string; near?: true } | null>;
  /** Your game sends them, so layouts may give them room. Stays true through gaps. */
  hasLocal: ComputedRef<boolean>;
  /** Your own weapons are locked by an armistice zone (weaponsLocked). */
  locked: ComputedRef<boolean>;
  /** Ticks with the data, at least once a second. */
  now: Ref<number>;
  own: ComputedRef<boolean>;
  /** HTTP status behind 'person-error'. */
  personStatus: ComputedRef<number | null>;
  state: ComputedRef<PageState>;
  frame: ShallowRef<TelemetryPageFrame | null>;
  person: Ref<TelemetryPerson | null>;
  /**
   * The gear and injuries of whoever the page shows: yours from the Game.log (while the game is off, as last seen), another player's
   * as they share it, else null. Never yours on their page.
   */
  kit: ComputedRef<LiveKit | null>;
  /** Set while `kit` is the gear as last seen: when that was. */
  wornAt: ComputedRef<number | null>;
  /** The figure's body. The log does not say which it is: its body and head classes are the same for every player. */
  body: Ref<GearBody>;
  /** The opened person's body, from what they send. */
  personBody: ComputedRef<GearBody>;
  setBody: (b: GearBody) => void;
  realColours: Ref<boolean>;
  gearSource: GearSource;
  wikiPaths: (classes: string[]) => Promise<Record<string, string>>;
  openWiki: (page: string) => void;
  openPerson: (p: TelemetryPerson | null, follow?: boolean) => void;
  followPerson: Ref<boolean>;
  /** The same for another player on foot: what their board says, or what this page saw them get out of. */
  theirLastShip: ComputedRef<(BoardLastShip & { live: boolean }) | null>;
  lastShipLive: Ref<LiveShip | null>;
  watchLastShip: (on: boolean) => void;
  /** Someone can see the page right now. Anything that asks the server waits for it. */
  looking: ComputedRef<boolean>;
};

const BODY_KEY = 'telemetry.body';
export const KEY: InjectionKey<TelemetryCtx> = Symbol('telemetry');

export const useTelemetry = (): TelemetryCtx => {
  const ctx = inject(KEY);
  if (!ctx) throw new Error('useTelemetry() needs a Telemetry page around it');
  return ctx;
};

/** `active`: the page is the section on screen. Updates stop while it is not, or while the window is hidden. */
export function provideTelemetry(active: Ref<boolean>): TelemetryCtx {
  const api = window.voidlogTelemetry;
  const frame = shallowRef<TelemetryPageFrame | null>(null);
  const ownEvents = shallowRef<BoardEvent[]>([]);
  const ownTrend = shallowRef<TrendSample[]>([]);
  const person = shallowRef<TelemetryPerson | null>(null);
  const personFrame = shallowRef<PersonFrame | null>(null);
  const personTrend = shallowRef<TrendSample[]>([]);
  const now = ref(Date.now());

  const ownKit = shallowRef<LiveKit | null>(null);
  const lastWorn = shallowRef<LastWorn | null>(null);
  const askWorn = () => void api?.lastWorn?.()?.then((w) => (lastWorn.value = w));
  // Your own figure's body. The app keeps the choice with the account; the page's own copy shows it at once.
  const kept = localStorage.getItem(BODY_KEY);
  const body = ref<GearBody>(kept === 'f' ? 'f' : 'm');
  const setBody = (b: GearBody) => {
    body.value = b;
    localStorage.setItem(BODY_KEY, b);
    void api?.chooseBody?.(b);
  };
  const takeBody = (b: GearBody | null) => (body.value = b === 'f' ? 'f' : 'm');
  // your own card among the others, wherever on the page it stands
  provide(SELF_BODY, selfBody(body));
  let offBody: (() => void) | undefined;
  // the figure's paint, from Settings: ours (violet, the default) or the armour's own
  const realColours = ref(false);
  const takeColours = (c: string | undefined) => (realColours.value = c === 'real');
  let offColours: (() => void) | undefined;
  // what the gear panel asks of the app: panels themselves call nothing outside the page
  const gearSource: GearSource = {
    // `of`: somebody else's body, whose pieces are built after your own
    set: async (classes, of) => (await api?.gear?.(classes, of ?? body.value, !of)) ?? { items: {}, bodies: {} },
    body: () => body.value,
    file: async (name, again) => (await api?.gearFile?.(name, again)) ?? null,
  };
  const wikiPaths = async (classes: string[]): Promise<Record<string, string>> => (await api?.wikiPaths?.(classes)?.catch(() => ({}))) ?? {};
  const openWiki = (page: string) => void api?.openWiki?.(page);
  // the ship you left, as a friend still aboard sends it; asked only while the panel is on show
  const lastShipLive = shallowRef<LiveShip | null>(null);
  const watchLastShip = (on: boolean) => {
    if (!on) lastShipLive.value = null;
    api?.lastShipLive?.(on);
  };
  const offLastShip = api?.onLastShipLive?.((s) => (lastShipLive.value = s));
  onBeforeUnmount(() => offLastShip?.());
  let offKit: (() => void) | undefined;
  const takeKit = (k: LiveKit | null | undefined) => {
    if (!k) return;
    ownKit.value = k;
    // what is kept changes with it, and an account change empties it
    askWorn();
  };
  onMounted(() => {
    offColours = api?.onFigureColours?.(takeColours);
    offBody = api?.onBody?.(takeBody);
    void (async () => {
      // the choice made before the update is taken over, once
      if (kept === 'm' || kept === 'f') await api?.oldBody?.(kept);
      const b = await api?.body?.();
      // an app without the bridge (tests, previews) says nothing
      if (b !== undefined) takeBody(b);
    })();
    void api?.figureColours?.()?.then(takeColours);
    offKit = api?.onKit?.(takeKit);
    void api?.kit?.()?.then((k) => ownKit.value ?? takeKit(k));
  });
  onBeforeUnmount(() => {
    offKit?.();
    offColours?.();
    offBody?.();
  });

  /** When your own game last said you are in an armistice zone. */
  let zoneSeen = 0;
  const take = (f: TelemetryPageFrame | null) => {
    if (!f) return;
    if (f.local?.where?.armistice) zoneSeen = f.at;
    frame.value = f;
    if (f.local?.where || f.local?.quantum || f.local?.game) localSeen.value = true;
    if (f.events) ownEvents.value = f.events.map((e) => ({ ...e, userId: SELF }));
    if (f.trend) ownTrend.value = f.trend;
    now.value = f.at;
  };

  const broken = ref(false);
  const own = computed(() => !person.value);
  const local = computed(() => (person.value ? null : (frame.value?.local ?? null)));
  // Another player's jump and place arrive every few seconds; the time left counts down in between.
  let jumpGot = 0;
  const trip = computed<Trip | null>(() => {
    if (!person.value) return local.value?.trip ?? null;
    const t = personFrame.value?.ok ? (personFrame.value.trip ?? null) : null;
    return t && t.eta !== null ? { ...t, eta: Math.max(0, t.eta - Math.max(0, now.value - jumpGot) / 1000) } : t;
  });
  const personPlace = computed(() => (person.value && personFrame.value?.ok ? (personFrame.value.place ?? null) : null));
  const localSeen = ref(false);

  /** Your weapons are locked by an armistice zone. Never true on another player's page: their zone is not known here. */
  const locked = computed(() => !person.value && weaponsLocked(!!frame.value?.local?.where?.armistice, zoneSeen, now.value));
  const row = computed<Row>(() => {
    const pf = personFrame.value;
    if (person.value) {
      const live = pf?.ok ? pf.live : { userId: person.value.userId, username: person.value.username, clientId: '', snapshot: {}, capturedAt: '', receivedAt: person.value.receivedAt || new Date(0).toISOString() };
      return buildRow(live, { now: now.value, events: events.value });
    }
    const f = frame.value;
    const at = new Date(f?.lastFrameAt || 0).toISOString();
    return buildRow(
      { userId: SELF, username: 'You', clientId: '', snapshot: f?.snapshot ?? {}, capturedAt: at, receivedAt: at, fps: f?.fps, channel: f?.channel },
      { now: now.value, events: ownEvents.value, showBalance: true, locked: locked.value },
    );
  });
  const events = computed<BoardEvent[]>(() => {
    if (!person.value) return ownEvents.value;
    const pf = personFrame.value;
    return pf?.ok ? pf.events.map((e) => ({ ...e, userId: person.value!.userId })) : [];
  });

  const state = computed<PageState>(() => {
    if (person.value) {
      const pf = personFrame.value;
      if (!pf) return 'person-waiting';
      if (pf.ok) return 'live';
      return pf.reason === 'not-live' ? 'person-gone' : pf.reason === 'offline' ? 'person-offline' : pf.reason === 'server-error' ? 'person-error' : 'person-denied';
    }
    const f = frame.value;
    if (!f) return broken.value ? 'broken' : 'loading';
    if (f.status === 'disabled') return 'off';
    if (f.status === 'passphrase_needed') return 'passphrase';
    if (f.status === 'streaming' && Object.keys(f.snapshot).length) return 'live';
    if (f.status === 'streaming' || f.status === 'connected') return 'spawning';
    return f.setup.gameRunning ? 'game-off' : 'no-game';
  });

  // opened from the ship panel: the page that fits what they do, not the tab that happens to be pinned
  const followPerson = ref(false);
  const openPerson = (p: TelemetryPerson | null, follow = false) => {
    followPerson.value = !!p && follow;
    if (p?.userId === person.value?.userId && p?.org === person.value?.org) return;
    person.value = p;
    personFrame.value = null;
    personTrend.value = [];
    void api?.watch(p ? { ...p } : null);
  };

  const takePerson = (f: PersonFrame) => {
    if (!person.value || f.person?.userId !== person.value.userId) return;
    // A missed poll keeps the last picture; the header shows its age.
    if (!f.ok && (f.reason === 'offline' || f.reason === 'server-error') && personFrame.value?.ok) return;
    personFrame.value = f;
    now.value = jumpGot = Date.now();
    // gone: nothing of theirs is kept
    if (!f.ok) return void (personTrend.value = []);
    const r = buildRow(f.live, { now: now.value, events: [] });
    personTrend.value = [...personTrend.value.slice(-299), [Math.round(now.value / 1000), r.ship?.speed ?? null, r.ship?.hull ?? null, r.ship?.shields ?? null, r.health, r.heartRate || null, r.ship?.altitude ?? null]];
  };

  // What this page itself saw them aboard, until the server says more: theirs only, gone with the person.
  const seenShip = shallowRef<BoardLastShip | null>(null);
  watch(person, () => (seenShip.value = null));
  watch(personFrame, (f) => {
    if (!f?.ok) return;
    const s = buildRow(f.live, { now: now.value, events: [] }).ship;
    if (s) seenShip.value = { shipKey: '', name: s.name, className: s.className, hull: s.hull, shields: s.shields, faces: s.faces, leftAt: now.value, lost: false, place: null };
  });
  const theirLastShip = computed(() => {
    const f = personFrame.value;
    if (!person.value || !f?.ok || buildRow(f.live, { now: now.value, events: [] }).ship) return null;
    return f.lastShip ?? (seenShip.value ? { ...seenShip.value, live: false } : null);
  });

  // --- only while someone is looking ---------------------------------------------------------------
  const shown = ref(document.visibilityState === 'visible');
  const onVisible = () => (shown.value = document.visibilityState === 'visible');
  const looking = computed(() => active.value && shown.value);
  watch(looking, (on) => api?.subscribe(on), { immediate: true });
  const eyes = Symbol();
  watch(looking, (on) => beatSeen(eyes, on), { immediate: true });
  onBeforeUnmount(() => beatSeen(eyes, true));
  watch(looking, (on) => person.value && void (on ? api?.watch({ ...person.value }) : api?.watch(null, true)));

  const offs: Array<(() => void) | undefined> = [];
  let clock: ReturnType<typeof setInterval> | undefined;
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisible);
    offs.push(api?.onFrame(take), api?.onPerson(takePerson));
    const failed = () => !frame.value && (broken.value = true);
    if (api) void api.get().then((f) => (f ? take(f) : failed())).catch(failed);
    else failed();
    // Ages ("12s ago") keep moving between updates.
    clock = setInterval(() => looking.value && Date.now() - now.value >= 900 && (now.value = Date.now()), 1000);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible);
    offs.forEach((f) => f?.());
    clearInterval(clock);
    api?.unsubscribe();
    if (person.value) void api?.watch(null, true);
  });

  // your own page with the game closed: the gear as it was last seen
  const gameOff = computed(() => own.value && (state.value === 'no-game' || (state.value === 'off' && !frame.value?.setup.gameRunning)));
  watch(gameOff, (off) => off && askWorn(), { immediate: true });
  const wornAt = computed(() => (gameOff.value ? (lastWorn.value?.at ?? null) : null));
  const personBody = computed(() => bodyOf(personFrame.value?.ok ? (personFrame.value.live as { gear?: unknown }).gear : null));
  const kit = computed(() => {
    if (person.value) return personFrame.value?.ok ? (personFrame.value.kit ?? null) : null;
    return gameOff.value && lastWorn.value ? lastWorn.value.kit : ownKit.value;
  });

  const heard = computed(() => {
    const f = person.value ? null : frame.value;
    return { at: f?.lastFrameAt ?? 0, silent: f ? silentFor(f.at, f.lastFrameAt, now.value) : 0 };
  });
  const trend = computed(() => (person.value ? personTrend.value : ownTrend.value));
  const ship = computed(() => row.value.ship);
  const peak = shallowRef<HighestG | null>(null);
  watch(ship, (s) => (peak.value = stepHighestG(peak.value, s && `${person.value?.userId ?? SELF}|${s.vehicleKey}`, s?.g ?? null, s?.gPeak ?? null)), { immediate: true });
  const highestG = computed(() => peak.value?.highest ?? null);
  // Needs a memory ("shield down" is a shield that was up), so every reading goes in, on a clock that only goes forward:
  // a frame's own stamp can be older than the page's last tick.
  const situation = shallowRef<SituationState | null>(null);
  watch([ship, now], () => (situation.value = ship.value ? stepSituation(situation.value, { at: performance.now(), ship: ship.value, trip: trip.value?.stage ?? null, ageMs: person.value ? now.value - Date.parse(row.value.live.receivedAt) : heard.value.silent }) : null), { immediate: true });

  const aboard = computed((): Aboard[] => {
    if (!ship.value) return [];
    const one = (id: string, name: string, r: Row, self: boolean): Aboard => ({ id, name, seat: r.seatId, self, level: r.condition === 'ok' ? '' : 'bad' });
    return [one(person.value?.userId ?? SELF, own.value ? 'You' : row.value.name, row.value, own.value), ...(own.value ? crew.value.map((m) => one(m.id, m.name, m.row, false)) : [])];
  });
  const hovered = ref<string | null>(null);

  // Who shares your ship, and the cameras: asked only while a panel wants them, in a ship. The crew only on your own
  // page; the cameras also on somebody else's, whose picture stands in their row.
  const crew = shallowRef<CrewMate[]>([]);
  const camWall = shallowRef<CamWall | null>(null);
  const camLive = shallowRef<CamLive | null>(null);
  const opened = ref<string | null>(null);
  const wanted = (ask: ((on: boolean) => void) | undefined, clear: () => void, ownOnly: boolean) => {
    const n = ref(0);
    watch(() => n.value > 0 && looking.value && (!ownOnly || own.value) && !!ship.value, (on) => {
      ask?.(on);
      if (!on) clear();
    });
    return () => {
      n.value++;
      let done = false;
      return () => void (done || ((done = true), n.value--));
    };
  };
  const watchCrew = wanted(api?.crew && ((on) => api.crew!(on)), () => (crew.value = []), true);
  const watchCams = wanted(api?.cams && ((on) => api.cams!(on)), () => (camWall.value = null), false);
  const watchCamLive = (userId: string | null) => {
    camLive.value = null;
    void (userId ? api?.camWatch?.(userId) : api?.camUnwatch?.());
  };
  const offCrew = [api?.onCrew?.((c) => (crew.value = c)), api?.onCams?.((w) => (camWall.value = w)), api?.onCamLive?.((l) => (camLive.value = l))];
  onBeforeUnmount(() => offCrew.forEach((f) => f?.()));
  watch(person, () => (opened.value = null));

  const ctx: TelemetryCtx = { row, ship, highestG, situation, aboard, hovered, crew, camWall, camLive, watchCrew, watchCams, watchCamLive, opened, events, trend, heard, local, trip, personPlace, kit, wornAt, body, personBody, setBody, realColours, gearSource, wikiPaths, openWiki, locked, hasLocal: computed(() => own.value && localSeen.value), now, own, personStatus: computed(() => (personFrame.value && !personFrame.value.ok ? (personFrame.value.status ?? null) : null)), state, frame, person, openPerson, followPerson, lastShipLive, theirLastShip, watchLastShip, looking };
  provide(KEY, ctx);
  return ctx;
}
