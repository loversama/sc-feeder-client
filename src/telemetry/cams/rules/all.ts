/**
 * Several groups on one wall (party and orgs): one feed and one cam feed per group, read as one. Somebody in two of
 * them is there once, their cam is asked for through the first group that has it, and no more than MAX_LIVE views run
 * altogether.
 */
import { camFeed, MAX_LIVE, type Cam, type Place } from './cams';
import type { commandFeed, FeedStatus, FeedView } from './feed';
import type { ShipKeys } from './board-ships';
import type { Mate } from './tiles';

type Feed = ReturnType<typeof commandFeed>;
type Camera = ReturnType<typeof camFeed>;
/** Who is who across groups: a party makes its own member ids, an org uses the account's. */
export type Who = { same: Map<string, string>; names: Map<string, string> };
export type AllFeed = Feed & { who?: () => Who };
export type AllCamera = Camera & { canon?: (id: string) => string };
const first = <T, R>(list: T[], get: (x: T) => R | null | undefined): R | null => {
  for (const x of list) {
    const got = get(x);
    if (got != null) return got;
  }
  return null;
};
/** Which of two entries of one person says more. */
const worth = (m: Mate) => (m.person.state !== 'lost' ? 2 : 0) + (m.basic ? 0 : 1);

/**
 * Several groups on one wall. Somebody in two of them is there once, under the id of the first, with the readings of
 * whichever says more and everything any of them shares. A ship they share is one ship.
 */
export function allFeeds(feeds: Feed[]): AllFeed {
  if (feeds.length === 1) return feeds[0];
  const who: Who = { same: new Map(), names: new Map() };
  /** Every id a person has, by the one they are shown under. */
  let ids = new Map<string, string[]>();
  const joined = new WeakMap<Mate, { said: string; mate: Mate }>();
  const each = (id: string) => ids.get(id) ?? [id];
  const contract = (id: string) => first(feeds, (f) => first(each(id), (i) => f.contract(i)));
  return {
    who: () => who,
    has: (id) => feeds.some((f) => each(id).some((i) => f.has(i))),
    events: (id) => first(feeds, (f) => first(each(id), (i) => (f.events(i).length ? f.events(i) : null))) ?? [],
    contract,
    full: (board) => feeds.forEach((f) => f.full(board)),
    positions: () => feeds.flatMap((f) => f.positions()),
    self: () => first(feeds, (f) => f.self()),
    read(): FeedView {
      const views = feeds.map((f) => f.read());
      // by name, counted within one group: two of one name in one list stay two
      const people = new Map<string, Array<{ mate: Mate; ship: string }>>();
      for (const v of views) {
        if (v.status !== 'live') continue;
        const counted = new Map<string, number>();
        for (const mate of v.mates) {
          const name = mate.row.name.toLowerCase();
          const n = counted.get(name) ?? 0;
          counted.set(name, n + 1);
          const key = `${name}\n${n}`;
          if (!people.has(key)) people.set(key, []);
          people.get(key)!.push({ mate, ship: v.keys[mate.row.id] ?? '' });
        }
      }
      // ships: the same person aboard says that two groups' keys mean one ship
      const root = new Map<string, string>();
      const find = (k: string): string => (root.has(k) ? find(root.get(k)!) : k);
      for (const list of people.values()) {
        const keys = list.map((e) => e.ship).filter(Boolean);
        for (const k of keys.slice(1)) {
          const [a, b] = [find(keys[0]), find(k)].sort();
          if (a !== b) root.set(b, a);
        }
      }
      who.same.clear();
      who.names.clear();
      ids = new Map();
      const mates: Mate[] = [];
      const keys: ShipKeys = {};
      for (const list of people.values()) {
        const id = list[0].mate.row.id;
        ids.set(id, [...new Set(list.map((e) => e.mate.row.id))]);
        for (const other of ids.get(id)!) if (other !== id) who.same.set(other, id);
        const name = list[0].mate.row.name.toLowerCase();
        if (!who.names.has(name)) who.names.set(name, id);
        const ship = first(list, (e) => e.ship || null);
        if (ship) keys[id] = find(ship);
        const best = list.reduce((a, b) => (worth(b.mate) > worth(a.mate) ? b : a)).mate;
        const extra = Object.assign({}, ...list.map((e) => e.mate.extra).reverse(), best.extra);
        const told = extra.contract ?? contract(id);
        if (told) extra.contract = told;
        if (best.row.id === id && JSON.stringify(extra) === JSON.stringify(best.extra ?? {})) {
          mates.push(best);
          continue;
        }
        const said = `${id}\n${JSON.stringify(extra)}`;
        let j = joined.get(best);
        if (j?.said !== said) joined.set(best, (j = { said, mate: { ...best, row: { ...best.row, id }, person: { ...best.person, id }, extra } }));
        mates.push(j.mate);
      }
      const is = (s: FeedStatus) => views.some((v) => v.status === s);
      return { status: is('live') ? 'live' : is('connecting') ? 'connecting' : is('denied') ? 'denied' : 'none', mates, keys };
    },
    stop: () => feeds.forEach((f) => f.stop()),
  };
}

export function allCameras(cameras: Camera[], who: () => Who = () => ({ same: new Map(), names: new Map() })): AllCamera {
  if (cameras.length === 1) return cameras[0];
  /** Each group's own id for a person, and the one they are shown under. */
  let raw = new Map<Camera, Map<string, string>>();
  let back = new Map<string, string>();
  /** Whose cam each person is, as of the last read. */
  let owner = new Map<string, Camera>();
  let offering = new Set<string>();
  let shown: string[] = [];
  let focus: string | null = null;
  const share = () => {
    const best = new Set(shown.filter((id) => offering.has(id)).slice(0, MAX_LIVE));
    for (const c of cameras) {
      const own = shown.filter((id) => owner.get(id) === c);
      const theirs = (id: string) => raw.get(c)?.get(id) ?? id;
      c.setMost(own.filter((id) => best.has(id)).length);
      c.show(own.map(theirs), focus === null ? null : theirs(focus));
    }
  };
  return {
    show(ids, picked) {
      shown = ids;
      focus = picked;
      share();
    },
    setSelf: (id) => cameras.forEach((c) => c.setSelf(id)),
    setOnly: (ids: string[] | null) => cameras.forEach((c) => c.setOnly(ids)),
    setLive: (v) => cameras.forEach((c) => c.setLive(v)),
    setMost: (n) => cameras.forEach((c) => c.setMost(n)),
    setVisible: (v) => cameras.forEach((c) => c.setVisible(v)),
    read() {
      const out = { cams: new Map<string, Cam>(), place: new Map<string, Place>(), names: new Map<string, string>(), offered: false, live: new Set<string>() };
      const next = new Map<string, Camera>();
      const reads = cameras.map((c) => [c, c.read()] as const);
      // the same person under another group's id: the feeds know, else the name does
      const { same, names } = who();
      const known = new Set(names.values());
      const strangers = new Map<string, string>();
      const nextRaw = new Map<Camera, Map<string, string>>();
      back = new Map();
      for (const [c, r] of reads) {
        const mine = new Map<string, string>();
        const taken = new Set<string>();
        for (const [id, name] of r.names) {
          const low = name.toLowerCase();
          let as = same.get(id) ?? (known.has(id) ? id : (names.get(low) ?? strangers.get(low) ?? id));
          if (taken.has(as)) as = id;
          taken.add(as);
          if (low && !strangers.has(low)) strangers.set(low, as);
          mine.set(as, id);
          back.set(id, as);
        }
        nextRaw.set(c, mine);
      }
      raw = nextRaw;
      // Whose cam: the first that names them. One that only holds an empty box gives way.
      for (const held of [false, true])
        for (const [c, r] of reads)
          for (const [as, id] of raw.get(c)!) if (!next.has(as) && (held || r.place.get(id) !== 'held')) next.set(as, c), out.names.set(as, r.names.get(id)!);
      for (const [c, r] of reads) {
        out.offered ||= r.offered;
        for (const id of r.live) out.live.add(back.get(id) ?? id);
        for (const [as, id] of raw.get(c)!) {
          if (next.get(as) !== c) continue;
          const cam = r.cams.get(id), place = r.place.get(id);
          if (cam) out.cams.set(as, cam);
          if (place) out.place.set(as, place);
        }
      }
      const moved = [...next].some(([id, c]) => owner.get(id) !== c) || [...out.live].join() !== [...offering].join();
      owner = next;
      offering = out.live;
      if (moved) share();
      return out;
    },
    stop: () => cameras.forEach((c) => c.stop()),
    canon: (id) => back.get(id) ?? id,
    forget: () => cameras.forEach((c) => c.forget()),
    refresh: () => cameras.forEach((c) => c.refresh()),
  };
}
