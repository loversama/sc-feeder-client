/**
 * The live people, ships and cams of one body cam wall. Looks twice a second at what has arrived; a panel only gets
 * new data when something on it changed. Stands still while the page is hidden.
 */
import { useSelfIds } from './self-body';
import { onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue';
import type { BoardEvent } from '../../../shared/telemetry/live-model';
import type { Doing, Trend, Trip } from './rules/ship-trip';
import { allCameras, allFeeds, type AllCamera, type AllFeed } from './rules/all';
import { happened, type Note } from './rules/note';
import { FEW } from '../people/few';
import { camFeed, camOnly, type Cam, type Place } from './rules/cams';
import type { WallClock } from './rules/clock';
import { doings } from './rules/doing';
import { commandFeed, type Contract, type FeedStatus, type SocketLike, type Source } from './rules/feed';
import { hasCard } from './rules/lens';
import type { MapPerson } from './rules/map';
import type { JumpSamples, placesOf, Spot } from './rules/places';
import { sameTiles, strangerMate, tilesOf, type Mate, type Tile } from './rules/tiles';
import { trends } from './rules/trend';
import { beatSeen } from '../parts/beat-clock';

/** The map's list is asked for only while somebody is opened or a ship is in NAV, where a jump can start. */
const PLACES_MS = 5_000;
/** The party's board, one question at a time. */
const BOARD_MS = 5_000;
/** What the opened view shows beside the panel's own data. */
export type Detail = { events: BoardEvent[]; trend: Trend | null; spot: Spot | null; contract: Contract | null };

/** Where the wall runs: the website, or the app (which asks its main process). */
export type WallHost = {
  /** The live connection; null while there is none. */
  socket: Ref<SocketLike | null>;
  /** An API path as the signed-in viewer. A refusal throws with its HTTP status in `status`. */
  json: (path: string) => Promise<any>;
  blob: (path: string) => Promise<Blob>;
  /** The viewer's own account id in an org: their own cam is never asked for live. */
  selfId: () => string | null;
};

/** Several orgs list the same member: the first list that names them counts. (Two of one name in one list stay two.) */
export function onceEach(lists: MapPerson[][]): MapPerson[] {
  const seen = new Set<string>();
  return lists.flatMap((list) => {
    const fresh = list.filter((p) => !seen.has(p.name.toLowerCase()));
    for (const p of fresh) seen.add(p.name.toLowerCase());
    return fresh;
  });
}

/** `source` as a list: several groups on one wall. `watchParty`: say in `inParty` whether there is one, shown or not. */
export function useCamsWall(source: Ref<Source | Source[] | null>, clock: WallClock, host: WallHost, watchParty = false) {
  const socketRef = host.socket;
  const status = ref<FeedStatus>('connecting');
  const tiles = shallowRef<Tile[]>([]);
  const cams = shallowReactive(new Map<string, Cam>());
  /** Who has a picture, or the box of one, by person. Absent: the compact line. */
  const place = shallowReactive(new Map<string, Place>());
  /** Running jumps, by tile. */
  const trips = shallowReactive(new Map<string, Trip>());
  /** Speed over the last two minutes, by tile. */
  const speeds = shallowReactive(new Map<string, [number, number | null][]>());
  /** What every ship is doing, by tile. */
  const doing = shallowReactive(new Map<string, Doing>());
  /** Place and last event, by person. */
  const notes = shallowReactive(new Map<string, Note>());
  const detail = shallowRef<Detail>({ events: [], trend: null, spot: null, contract: null });
  /** Somebody here offers a live cam. */
  const offered = ref(false);
  /** Live cams: off until the viewer switches them on, on every visit. */
  const live = ref(false);
  let only: string[] | null = null;
  /** Still pictures everywhere, a live view of these alone. */
  const liveOnly = (ids: string[] | null) => {
    only = ids;
    camera?.setOnly(ids);
  };
  let opened: string | null = null;
  const fetchers = { json: host.json, blob: host.blob };
  let feed: AllFeed | null = null;
  /** The party's own feed and cams, where the party is shown; `aside`: listened to only. */
  let party: ReturnType<typeof commandFeed> | null = null, partyCam: ReturnType<typeof camFeed> | null = null;
  let aside: ReturnType<typeof commandFeed> | null = null;
  const inParty = ref<boolean>();
  let boardPeople: MapPerson[] = [], otherPeople: MapPerson[] = [];
  let boards: Array<{ tag: string; has: (id: string) => boolean }> = [];
  /** Which org's board has somebody: what their page is opened through. '' = the party. */
  const orgOf = (id: string) => boards.find((b) => b.has(id))?.tag ?? '';
  let camera: AllCamera | null = null;
  let history = trends();
  let rules = doings();
  const strangers = new Map<string, Mate>();
  let places: ((now: number) => ReturnType<typeof placesOf>) | null = null;
  const jumps: JumpSamples = new Map();
  let askedAt = 0;
  let turn = 0;
  let boardAt = 0;
  let boardBusy = false;
  /** A server without the party's board says 404: not asked again in this room. */
  let noBoard = false;
  let hasBoard = false;

  /** Ages by the server's own clock, moved on by ours. */
  async function putPlaces(people: MapPerson[], generatedAt: string, mine: number) {
    const { placesOf } = await import('./rules/places');
    const [at, got] = [Date.parse(generatedAt), Date.now()];
    if (mine === turn) places = (t) => placesOf(people, at + (t - got), jumps);
  }
  const sources = () => (source.value ? [source.value].flat() : []);
  async function askPlaces(now: number) {
    // The party's board brings its places along.
    const from = sources().filter((s) => !hasBoard || s.kind === 'org');
    if (!from.length || now - askedAt < PLACES_MS) return;
    askedAt = now;
    const mine = turn;
    const answers = await Promise.all(from.map((s) => host.json(`/starmap/people?${new URLSearchParams(s.kind === 'org' ? { scope: 'org', tag: s.tag } : { scope: 'party' })}`).catch(() => null)));
    if (mine !== turn) return;
    const got = answers.filter(Boolean);
    otherPeople = onceEach(got.map((r) => r.people ?? []));
    if (got.length) await putPlaces(onceEach([boardPeople, otherPeople]), got[0].generatedAt, mine);
    else if (!hasBoard) places = null; // no map for this viewer: the wall works without it
  }
  async function askBoard(now: number) {
    if (noBoard || boardBusy || now - boardAt < BOARD_MS) return;
    boardAt = now;
    boardBusy = true;
    const mine = turn;
    try {
      const board = await host.json('/telemetry/board/party');
      if (mine !== turn || !feed) return;
      feed.full(board);
      hasBoard = true;
      boardPeople = feed.positions();
      await putPlaces(onceEach([boardPeople, otherPeople]), board.generatedAt, mine);
    } catch (e: any) {
      if (mine !== turn) return;
      const code = e?.statusCode ?? e?.status ?? e?.response?.status;
      noBoard = code === 404;
      // Refused: nothing of it stays. A failed question alone lets the last answer grow old.
      if (code === 403 || code === 404) {
        feed?.full(null);
        hasBoard = false;
        boardPeople = [];
        places = null;
      }
    } finally {
      if (mine === turn) boardBusy = false;
    }
  }
  const set = <V>(map: Map<string, V>, next: Map<string, V>, same: (a: V, b: V) => boolean) => {
    for (const k of [...map.keys()]) if (!next.has(k)) map.delete(k);
    for (const [k, v] of next) {
      const was = map.get(k);
      if (was === undefined || !same(was, v)) map.set(k, v);
    }
  };
  const tell = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  function read(now = Date.now()) {
    if (!feed || !camera || document.hidden) return;
    const f = feed.read();
    const own = (party ?? aside)?.read().status;
    if (own && own !== 'connecting') {
      const is = own === 'live';
      // a party that ends takes its pictures along; one that begins is asked who shares
      if (inParty.value === true && !is) partyCam?.forget(), (noBoard = hasBoard = false), (boardPeople = []);
      if (inParty.value === false && is) partyCam?.refresh();
      inParty.value = is;
    }
    if (party) partyCam!.setSelf(party.self());
    if (party && own === 'live') void askBoard(now);
    const c = camera.read();
    if (status.value !== f.status) status.value = f.status;
    if (f.status !== 'live') {
      tiles.value = [];
      cams.clear();
      place.clear();
      trips.clear();
      speeds.clear();
      doing.clear();
      notes.clear();
      offered.value = false;
      return;
    }
    // A cam is only shown on a wall the viewer may see.
    set(cams, c.cams, (a, b) => a === b);
    set(place, c.place, (a, b) => a === b);
    offered.value = c.offered;
    const only = camOnly(new Set(f.mates.map((m) => m.row.id)), c.names).map(({ id, name }) => {
      if (strangers.get(id)?.row.name !== name) strangers.set(id, strangerMate(id, name));
      return strangers.get(id)!;
    });
    const next = sameTiles(tiles.value, tilesOf([...f.mates, ...only], f.keys));
    if (next !== tiles.value) tiles.value = next;

    for (const t of next) if (t.ship) history.add(t.id, t.ship, now);
    const here = new Set(next.map((t) => t.id));
    history.keep(here);
    rules.keep(here);
    set(speeds, new Map(next.flatMap((t) => (t.ship ? [[t.id, history.speeds(t.id)] as const] : []))), (a, b) => a.length === b.length && a[a.length - 1]?.[0] === b[b.length - 1]?.[0]);
    if (next.length) void askPlaces(now);
    const placed = places?.(now) ?? null;
    const running = new Map<string, Trip>();
    if (placed) for (const t of next) if (t.ship) for (const m of t.mates) {
      const { trip } = placed(m.row.name);
      if (trip) {
        running.set(t.id, { ...trip, eta: trip.eta === null ? null : Math.round(trip.eta), progress: trip.progress === null ? null : Math.round(trip.progress * 100) / 100 });
        break;
      }
    }
    set(trips, running, tell);
    set(doing, new Map(next.flatMap((t) => (t.ship ? [[t.id, rules.step(t.id, t.ship, running.get(t.id) ?? null, now, Math.min(...t.mates.map((m) => now - Date.parse(m.row.live.receivedAt))))] as const] : []))), tell);

    const small = next.reduce((n, t) => n + t.mates.length, 0) <= FEW + 1; // four: their cards in a low window
    set(notes, new Map(next.flatMap((t) => t.mates.map((m) => [m.row.id, { place: placed?.(m.row.name).spot?.here, events: happened(feed!.events(m.row.id)), ...(small ? { log: feed!.events(m.row.id).slice(0, 40) } : {}) }] as const))), tell);

    if (!opened) return;
    const tile = next.find((t) => t.mates.some((m) => m.row.id === opened));
    const who = tile?.mates.find((m) => m.row.id === opened);
    const d: Detail = { events: feed.events(opened), trend: tile?.ship ? history.of(tile.id) : null, spot: (who && placed?.(who.row.name).spot) || null, contract: feed.contract(opened) };
    if (!tell(d, detail.value)) detail.value = d;
  }

  /** Live pictures go up as they come. Without a graphics card every frame is dear: then all of them together, 5 times a second. */
  const waiting = new Map<string, Cam>();
  let flush: ReturnType<typeof setTimeout> | undefined;
  const put = () => {
    flush = undefined;
    if (status.value === 'live') for (const [id, cam] of waiting) if (cams.has(id)) cams.set(id, cam);
    waiting.clear();
  };
  function picture(id: string, cam: Cam) {
    if (status.value !== 'live') return;
    if (hasCard()) return void cams.set(id, cam);
    waiting.set(id, cam);
    flush ??= setTimeout(put, 200);
  }

  const eyes = Symbol();
  const seen = () => {
    beatSeen(eyes, !document.hidden);
    camera?.setVisible(!document.hidden);
    read();
  };
  const close = () => {
    turn++;
    clearTimeout(flush);
    flush = undefined;
    waiting.clear();
    feed?.stop();
    camera?.stop();
    aside?.stop();
    feed = camera = party = aside = null;
    partyCam = null;
    boardPeople = otherPeople = [];
    places = null;
    askedAt = boardAt = 0;
    boardBusy = noBoard = hasBoard = false;
    history = trends();
    rules = doings();
    strangers.clear();
  };
  const open = () => {
    close();
    status.value = 'connecting';
    tiles.value = [];
    cams.clear();
    place.clear();
    trips.clear();
    speeds.clear();
    doing.clear();
    notes.clear();
    offered.value = false;
    const socket = socketRef.value, from = sources();
    if (!socket) return;
    if (watchParty && !from.some((s) => s.kind === 'party')) aside = commandFeed(socket, { kind: 'party' });
    if (!from.length) return;
    const each = from.map((s) => commandFeed(socket, s));
    boards = from.flatMap((s, i) => (s.kind === 'org' ? [{ tag: s.tag, has: each[i].has }] : []));
    feed = allFeeds(each);
    const lenses = from.map((s) => camFeed(socket, s, fetchers, s.kind === 'org' ? host.selfId() : null, Date.now, (id, cam) => picture(camera?.canon?.(id) ?? id, cam)));
    const at = from.findIndex((s) => s.kind === 'party');
    party = each[at] ?? null;
    partyCam = lenses[at] ?? null;
    camera = allCameras(lenses, () => feed?.who?.() ?? { same: new Map(), names: new Map() });
    camera.setOnly(only);
    camera.setLive(live.value);
  };
  watch(live, (v) => camera?.setLive(v));
  let leave: (() => void) | undefined;
  onMounted(() => {
    watch([socketRef, source], open, { immediate: true });
    leave = clock.look(read);
    document.addEventListener('visibilitychange', seen);
    beatSeen(eyes, !document.hidden);
  });
  onBeforeUnmount(() => {
    leave?.();
    document.removeEventListener('visibilitychange', seen);
    beatSeen(eyes, true);
    close();
  });
  /** Who is on screen with a cam, the most important first, and who is opened. */
  const show = (ids: string[], picked: string | null) => {
    camera?.show(ids, picked);
    if (picked === opened) return;
    opened = picked;
    detail.value = { events: picked && feed ? feed.events(picked) : [], trend: null, spot: null, contract: null };
    read();
  };
  /** The id somebody is shown under, for an id another group knows them by. */
  const shownAs = (id: string) => feed?.who?.().same.get(id) ?? id;
  useSelfIds(() => {
    void tiles.value; // the id is known once the first board is in
    const id = host.selfId();
    return id ? [id, shownAs(id)] : [];
  });
  return { status, tiles, cams, place, trips, speeds, doing, notes, detail, offered, live, show, orgOf, liveOnly, inParty, shownAs };
}
