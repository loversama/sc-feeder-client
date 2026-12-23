/**
 * Several orgs on one wall ("All"): one feed and one cam feed per org, read as one. Somebody in two of them is there
 * once, their cam is asked for through the first org that has it, and no more than MAX_LIVE views run altogether.
 */
import { camFeed, MAX_LIVE, type Cam, type Place } from './cams';
import type { commandFeed, FeedStatus, FeedView } from './feed';
import type { ShipKeys } from './board-ships';
import type { Mate } from './tiles';

type Feed = ReturnType<typeof commandFeed>;
type Camera = ReturnType<typeof camFeed>;
const first = <T, R>(list: T[], get: (x: T) => R | null | undefined): R | null => {
  for (const x of list) {
    const got = get(x);
    if (got != null) return got;
  }
  return null;
};

export function allFeeds(feeds: Feed[]): Feed {
  if (feeds.length === 1) return feeds[0];
  /** A person's card comes from one org's board; the contract they share may be another's. */
  const joined = new WeakMap<Mate, Mate>();
  const withContract = (m: Mate): Mate => {
    const contract = m.extra?.contract ? null : first(feeds, (f) => f.contract(m.row.id));
    if (!contract) return m;
    let j = joined.get(m);
    if (j?.extra?.contract !== contract) joined.set(m, (j = { ...m, extra: { ...m.extra, contract } }));
    return j;
  };
  return {
    has: (id) => feeds.some((f) => f.has(id)),
    events: (id) => first(feeds, (f) => (f.events(id).length ? f.events(id) : null)) ?? [],
    contract: (id) => first(feeds, (f) => f.contract(id)),
    full: (board) => feeds.forEach((f) => f.full(board)),
    positions: () => feeds.flatMap((f) => f.positions()),
    self: () => first(feeds, (f) => f.self()),
    read(): FeedView {
      const views = feeds.map((f) => f.read());
      const mates = new Map<string, Mate>();
      const keys: ShipKeys = {};
      for (const v of views) {
        if (v.status !== 'live') continue;
        Object.assign(keys, v.keys);
        // The org that still has their data wins over one that lost them.
        for (const m of v.mates) if (!mates.has(m.row.id) || mates.get(m.row.id)!.person.state === 'lost') mates.set(m.row.id, m);
      }
      const is = (s: FeedStatus) => views.some((v) => v.status === s);
      return { status: is('live') ? 'live' : is('connecting') ? 'connecting' : 'denied', mates: [...mates.values()].map(withContract), keys };
    },
    stop: () => feeds.forEach((f) => f.stop()),
  };
}

export function allCameras(cameras: Camera[]): Camera {
  if (cameras.length === 1) return cameras[0];
  /** Whose cam each person is, as of the last read. */
  let owner = new Map<string, Camera>();
  let offering = new Set<string>();
  let shown: string[] = [];
  let focus: string | null = null;
  const share = () => {
    const best = new Set(shown.filter((id) => offering.has(id)).slice(0, MAX_LIVE));
    for (const c of cameras) {
      const own = shown.filter((id) => owner.get(id) === c);
      c.setMost(own.filter((id) => best.has(id)).length);
      c.show(own, focus);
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
      // Whose cam: the first that names them. One that only holds an empty box gives way.
      for (const held of [false, true])
        for (const [c, r] of reads)
          for (const [id, name] of r.names) if (!next.has(id) && (held || r.place.get(id) !== 'held')) next.set(id, c), out.names.set(id, name);
      for (const [c, r] of reads) {
        out.offered ||= r.offered;
        for (const id of r.live) out.live.add(id);
        for (const [id, cam] of r.cams) if (next.get(id) === c) out.cams.set(id, cam);
        for (const [id, place] of r.place) if (next.get(id) === c) out.place.set(id, place);
      }
      const moved = [...next].some(([id, c]) => owner.get(id) !== c) || [...out.live].join() !== [...offering].join();
      owner = next;
      offering = out.live;
      if (moved) share();
      return out;
    },
    stop: () => cameras.forEach((c) => c.stop()),
  };
}
