/**
 * Body cams of one wall. No Vue in here, so it can be tested with a fake socket.
 *
 * Only from people who share them with this party or org; the server checks every picture and every live view again.
 * Stills are fetched for the people on screen. Live views are asked for only while the viewer has switched them on
 * (`live`), for at most four people, and end when the page is hidden.
 *
 * A picture never blinks away. Each person is in one of three places:
 *  - 'picture': the newest one that arrived, with its age. It stays until a new one is here to replace it, or until
 *    GRACE_MS after the next was due (the sender's own rhythm) or after the live view was lost.
 *  - 'held': no picture, but its box keeps its size for HELD_MS, so one that comes back moves nothing.
 *  - slim (in neither map): the compact line.
 * Switched off, unticked, left or refused: the picture is gone at once and from memory; only the empty box is held.
 */
import type { Source, SocketLike } from './feed';
import type { Person } from './room';

export type Cam = { kind: 'live' | 'still' | 'lost'; /** When this picture was taken, on this PC's clock. */ at: number; blob: Blob; /** Grows with every picture. */ seq: number };
export type Place = 'picture' | 'held';
type Share = { at: number; live: boolean; name: string };
type Watch = { token: number; seen: number; ok: boolean };

export const MAX_LIVE = 4;
/** A picture that is late or lost is still shown for this long. */
export const GRACE_MS = 10_000;
/** After that its empty box keeps the size for this long. */
export const HELD_MS = 30_000;
/** The longest rhythm a sender can choose: how late the next picture can be before it counts as missing. */
export const MAX_GAP_MS = 60_000;
/** The server forgets a frame after this. */
export const SHARE_MS = 120_000;
/** Two times this close are one picture, told twice. */
const SAME_MS = 2_000;
/** A still that could not be fetched is asked for again after this. */
const RETRY_MS = 5_000;
/** Live, but no picture for this long: say so instead of showing the old one as live. */
export const STALL_MS = 4_000;
const BEAT_MS = 10_000;
/** Somebody whose live view was refused is not asked again for this long. */
const REFUSED_MS = 30_000;
const RELIST_MS = 5_000;

const statusOf = (e: any): number => Number(e?.status ?? e?.statusCode ?? e?.response?.status) || 0;
/** The server says no. 404 can also be a gap there, but it is never worth showing somebody who switched off. */
const refusal = (status: number) => status === 401 || status === 403 || status === 404;

export type Fetchers = { json: (path: string) => Promise<any>; blob: (path: string) => Promise<Blob> };

export function camFeed(socket: SocketLike, source: Source, fetchers: Fetchers, self: string | null = null, now: () => number = Date.now, onPicture: (id: string, cam: Cam) => void = () => undefined) {
  const base = source.kind === 'org' ? `/telemetry/bodycam/org/${encodeURIComponent(source.tag)}` : '/telemetry/bodycam/party';
  const inParty = source.kind === 'party';
  const shares = new Map<string, Share>();
  const pictures = new Map<string, Cam>();
  const watches = new Map<string, Watch>();
  const refused = new Map<string, number>();
  /** Per person: the newest still asked for, so the same one is never fetched twice. */
  const asked = new Map<string, number>();
  const failed = new Map<string, number>();
  /** When a live picture stopped coming. */
  const lost = new Map<string, number>();
  /** Until when an empty box keeps its size. */
  const holds = new Map<string, number>();
  /** The time between a sender's last two pictures. */
  const gaps = new Map<string, number>();
  const names = new Map<string, string>();
  /** Who has had a picture here. */
  const had = new Set<string>();
  /** When each person was last taken away: an answer asked for before that says nothing. */
  const cleared = new Map<string, number>();
  const drops = new Map<string, number>();
  let shown: string[] = [];
  let focus: string | null = null;
  let live = false;
  /** Live only for these (a page that shows stills, and a live view on the one pointed at); null: for anybody shown. */
  let only: string[] | null = null;
  let most = MAX_LIVE;
  let visible = true;
  let stopped = false;
  let listedAt = -Infinity;
  let beatAt = 0;
  let seq = 0;
  let token = 0;

  const gapOf = (id: string) => gaps.get(id) ?? MAX_GAP_MS;
  /** When a picture that is not coming in any more has to go. */
  const deadline = (id: string, p: Cam) => (lost.get(id) ?? p.at + gapOf(id)) + GRACE_MS;

  function store(id: string, cam: Cam) {
    pictures.set(id, cam);
    had.add(id);
    holds.delete(id);
    lost.delete(id);
  }

  function expire(t: number) {
    for (const [id, p] of pictures) {
      if (p.kind === 'live') continue;
      const end = deadline(id, p);
      if (t < end) continue;
      pictures.delete(id);
      lost.delete(id);
      holds.set(id, end + HELD_MS);
    }
    for (const [id, end] of holds) if (t >= end) holds.delete(id);
  }

  /** Not shared with this viewer (any more): nothing of the picture stays. */
  function drop(id: string) {
    const t = now();
    cleared.set(id, t);
    drops.set(id, (drops.get(id) ?? 0) + 1);
    expire(t);
    if (pictures.delete(id)) holds.set(id, t + HELD_MS);
    for (const map of [shares, asked, failed, lost, gaps, refused]) map.delete(id);
    had.delete(id);
    if (watches.delete(id)) socket.emit('bodycam_live_unwatch', { userId: id });
  }
  const dropAll = () => [...new Set([...shares.keys(), ...pictures.keys()])].forEach(drop);

  /** Somebody shares a picture taken at `at`. */
  function heard(id: string, at: number, live: boolean, name: string) {
    const was = shares.get(id);
    if (was && at - was.at < SAME_MS) at = was.at;
    else if (was) gaps.set(id, Math.min(MAX_GAP_MS, at - was.at));
    shares.set(id, { at, live, name });
    if (name) names.set(id, name);
  }

  async function list() {
    const from = (listedAt = now());
    let rows: any[];
    try {
      rows = (await fetchers.json(base))?.frames ?? [];
    } catch (e) {
      // no cams for this viewer; or the server is away: what is here stays for its time
      if (!stopped && refusal(statusOf(e))) dropAll();
      return;
    }
    if (stopped) return;
    const t = now();
    const ids = new Set<string>();
    for (const f of rows) {
      if (typeof f?.userId !== 'string' || f.ageMs > SHARE_MS || (cleared.get(f.userId) ?? -1) > from) continue;
      ids.add(f.userId);
      heard(f.userId, t - Math.max(0, f.ageMs ?? 0), f.live === true, f.username ?? '');
    }
    // Missing: not shared any more. (Somebody heard of while this was on its way is newer than the list.)
    for (const id of [...new Set([...shares.keys(), ...pictures.keys()])]) if (!ids.has(id) && !watches.get(id)?.ok && !((shares.get(id)?.at ?? -1) > from)) drop(id);
    update();
  }

  async function still(id: string) {
    const share = shares.get(id);
    if (!share || (asked.get(id) ?? -1) >= share.at) return;
    const cur = pictures.get(id);
    if (cur && cur.at >= share.at) return;
    // Already overdue when first heard of: never shown.
    if (!cur && now() >= share.at + gapOf(id) + GRACE_MS) return;
    asked.set(id, share.at);
    failed.delete(id);
    const epoch = drops.get(id) ?? 0;
    const gone = () => stopped || (drops.get(id) ?? 0) !== epoch;
    let blob: Blob;
    try {
      blob = await fetchers.blob(`${base}/${encodeURIComponent(id)}/frame`);
    } catch (e) {
      if (gone()) return;
      const status = statusOf(e);
      if (refusal(status) && (status !== 404 || !watches.get(id)?.ok)) drop(id);
      else failed.set(id, now());
      return;
    }
    // Taken away, or beaten by a newer one while it was on its way: not shown.
    if (gone() || !blob?.size) return;
    const have = pictures.get(id);
    if (have && (have.at >= share.at || (have.kind === 'live' && watches.has(id)))) return;
    store(id, { kind: 'still', at: share.at, blob, seq: ++seq });
  }

  function watch(id: string) {
    const mine = ++token;
    watches.set(id, { token: mine, seen: now(), ok: false });
    socket.emit('bodycam_live_watch', { ...(inParty ? { party: true } : { tag: source.tag }), userId: id, room: true }, (a: any) => {
      const w = watches.get(id);
      if (w?.token !== mine) {
        if (a?.ok && !w) socket.emit('bodycam_live_unwatch', { userId: id });
        return;
      }
      if (a?.ok) {
        w.ok = true;
        w.seen = now();
        return;
      }
      watches.delete(id);
      refused.set(id, now());
      update(); // the place goes to the next one
    });
  }
  function unwatch(id: string) {
    watches.delete(id);
    socket.emit('bodycam_live_unwatch', { userId: id });
    backToStill(id);
  }
  /** The last live picture stays as a still until a newer one is here. */
  function keep(id: string) {
    const p = pictures.get(id);
    if (p?.kind === 'live') pictures.set(id, { ...p, kind: 'still', seq: ++seq });
  }
  function backToStill(id: string) {
    keep(id);
    asked.delete(id);
    if (shown.includes(id)) void still(id);
  }

  const canLive = (id: string) => id !== self && shares.get(id)?.live === true && now() - (refused.get(id) ?? -Infinity) > REFUSED_MS;
  /** Bring what is asked for in line with who is on screen. */
  function update() {
    if (stopped || !visible) return;
    const want = live && socket.connected ? shown.filter((id) => canLive(id) && (!only || only.includes(id))).slice(0, most) : [];
    for (const id of [...watches.keys()]) if (!want.includes(id)) unwatch(id);
    for (const id of want) if (!watches.has(id)) watch(id);
    // Also while a live view is accepted but sends nothing: a newer still says more than an old one.
    for (const id of shown) if (pictures.get(id)?.kind !== 'live') void still(id);
  }

  // The two boards share these names: a party notice says so.
  const mine = (m: any) => typeof m?.userId === 'string' && (m.party === true) === inParty;
  const onUpdated = (m: any) => {
    if (!mine(m)) return;
    const was = shares.get(m.userId);
    heard(m.userId, now(), m.live ?? was?.live ?? false, was?.name ?? names.get(m.userId) ?? '');
    if (!was) void (now() - listedAt > RELIST_MS && list());
    update();
  };
  const onCleared = (m: any) => {
    if (!mine(m)) return;
    drop(m.userId);
    update();
  };
  const onFrame = (m: any) => {
    const w = watches.get(m?.userId);
    if (!w || !m.frame) return;
    w.ok = true;
    w.seen = now();
    const cam: Cam = { kind: 'live', at: w.seen, blob: new Blob([m.frame as BlobPart], { type: 'image/jpeg' }), seq: ++seq };
    store(m.userId, cam);
    if (shown.includes(m.userId)) onPicture(m.userId, cam);
  };
  const onEnded = (m: any) => {
    if (!watches.delete(m?.userId)) return;
    refused.set(m.userId, now());
    backToStill(m.userId);
    void list(); // stopped sharing, or only this view? The list knows.
  };
  /** The server drops every live view with the connection. */
  const onDisconnect = () => {
    for (const id of watches.keys()) lose(id);
    watches.clear();
  };
  const lose = (id: string) => {
    if (pictures.get(id)?.kind !== 'live') return;
    keep(id);
    lost.set(id, now());
  };
  const onConnect = () => {
    refused.clear();
    void list();
  };

  const on: Array<[string, any]> = [['bodycamUpdated', onUpdated], ['bodycamCleared', onCleared], ['bodycamLiveFrame', onFrame], ['bodycamLiveEnded', onEnded], ['disconnect', onDisconnect], ['connect', onConnect]];
  for (const [ev, fn] of on) socket.on(ev, fn);
  void list();

  const beat = () => {
    beatAt = now();
    socket.emit('bodycam_live_heartbeat', { visible, ...(visible && focus && watches.has(focus) ? { focus } : {}) }, (a: any) => {
      if (stopped || !visible || !Array.isArray(a?.watching)) return;
      const still = new Set(a.watching.map((w: any) => w.userId));
      // The server ended a view and its notice was lost.
      for (const [id, w] of watches) if (w.ok && now() - w.seen > STALL_MS && !still.has(id)) onEnded({ userId: id });
    });
  };

  return {
    /** Who is on screen with a cam, the most important first, and who is picked. */
    show(ids: string[], picked: string | null) {
      if (ids.join('\n') === shown.join('\n') && picked === focus) return;
      const moved = picked !== focus;
      // Back on screen with a newer picture to fetch: its box first, so nothing jumps when it arrives.
      const t = now();
      for (const id of ids) {
        const share = shares.get(id);
        if (!shown.includes(id) && !pictures.has(id) && !holds.has(id) && had.has(id) && share && t < share.at + gapOf(id) + GRACE_MS) holds.set(id, t + HELD_MS);
      }
      shown = ids;
      focus = picked;
      update();
      if (moved && watches.size) beat();
    },
    /** The group is gone (a party that ended): none of its pictures stays. */
    forget: () => (dropAll(), holds.clear(), names.clear()),
    /** The group is there (again): ask who shares. */
    refresh: (): void => void list(),
    /** Your own id in this room: your cam is never asked for live. */
    setSelf(id: string | null) {
      self = id;
    },
    /** Fewer live views than MAX_LIVE, when several cam feeds share one wall. */
    setMost(n: number) {
      if (n === most) return;
      most = n;
      update();
    },
    setOnly(ids: string[] | null) {
      only = ids;
      update();
    },
    setLive(v: boolean) {
      live = v;
      refused.clear();
      update();
    },
    setVisible(v: boolean) {
      if (v === visible) return;
      visible = v;
      if (!v) {
        if (watches.size) beat();
        for (const id of watches.keys()) keep(id), asked.delete(id);
        watches.clear();
        return;
      }
      // Too old to show after being away: its box waits for the new one, counted from now.
      const t = now();
      for (const [id, p] of pictures) if (t >= deadline(id, p)) pictures.delete(id), lost.delete(id), asked.delete(id), holds.set(id, t + HELD_MS);
      void list();
    },
    /** The cams now, where each one stands, and who shares one without anything else. Called a few times a second at most. */
    read() {
      const t = now();
      if (watches.size && visible && t - beatAt > BEAT_MS) beat();
      for (const [id, w] of watches) if (w.ok && t - w.seen > STALL_MS) lose(id);
      if (visible) expire(t);
      for (const [id, s] of shares) if (t - s.at > SHARE_MS && !watches.get(id)?.ok) shares.delete(id), asked.delete(id), failed.delete(id);
      for (const [id, at] of failed)
        if (visible && t - at >= RETRY_MS && shown.includes(id)) {
          asked.delete(id);
          failed.delete(id);
          void still(id);
        }
      for (const id of [...names.keys()]) if (!shares.has(id) && !pictures.has(id) && !holds.has(id)) names.delete(id);
      const place = new Map<string, Place>([...holds.keys()].map((id) => [id, 'held']));
      for (const id of pictures.keys()) place.set(id, 'picture');
      return { cams: new Map(pictures), place, names: new Map([...new Set([...shares.keys(), ...place.keys()])].map((id) => [id, names.get(id) ?? ''])), offered: [...shares].some(([id, s]) => s.live && id !== self), live: new Set([...shares].filter(([id, s]) => s.live && id !== self).map(([id]) => id)) };
    },
    stop() {
      stopped = true;
      for (const [ev, fn] of on) socket.off(ev, fn);
      for (const id of watches.keys()) socket.emit('bodycam_live_unwatch', { userId: id });
      watches.clear();
      pictures.clear();
    },
  };
}

/** People who share a cam and no telemetry: the picture is their whole panel. */
export const camOnly = (known: Set<string>, names: Map<string, string>): Array<{ id: string; name: string }> =>
  [...names].filter(([id, name]) => name && !known.has(id)).map(([id, name]) => ({ id, name }));

const RANK = { dead: 0, down: 0, hurt: 1, ok: 2, lost: 3 } as const;
/** Who gets a live view first: the picked person, then whoever is in trouble, then the wall's own order. */
export const camOrder = (people: Person[], picked: string | null): string[] =>
  people.map((p, i) => ({ id: p.id, k: (p.id === picked ? -1 : RANK[p.state]) * 1000 + i })).sort((a, b) => a.k - b.k).map((x) => x.id);

/** "LIVE" only while pictures arrive; anything else says how old it is. */
export const camStamp = (c: Cam, now: number): string => {
  if (c.kind === 'live') return 'LIVE';
  return `${Math.max(1, Math.round((now - c.at) / 1000))} s ago`;
};
