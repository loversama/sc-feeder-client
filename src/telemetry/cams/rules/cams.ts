/**
 * Body cams of one wall. No Vue in here, so it can be tested with a fake socket.
 *
 * Only from people who share them with this party or org; the server checks every picture and every live view again.
 * Stills are fetched for the people on screen. Live views are asked for only while the viewer has switched them on
 * (`live`), for at most four people, and end when the page is hidden.
 */
import type { Source, SocketLike } from './feed';
import type { Person } from './room';

export type Cam = { kind: 'live' | 'still' | 'lost'; /** When this picture was taken, on this PC's clock. */ at: number; blob: Blob; /** Grows with every picture. */ seq: number };
type Share = { at: number; live: boolean; name: string };
type Watch = { token: number; seen: number; ok: boolean };

export const MAX_LIVE = 4;
/** Older stills are not shown: the server forgets them too. */
export const STILL_MS = 60_000;
/** Live, but no picture for this long: say so instead of showing the old one as live. */
export const STALL_MS = 4_000;
const BEAT_MS = 10_000;
/** Somebody whose live view was refused is not asked again for this long. */
const REFUSED_MS = 30_000;
const RELIST_MS = 5_000;

export type Fetchers = { json: (path: string) => Promise<any>; blob: (path: string) => Promise<Blob> };

export function camFeed(socket: SocketLike, source: Source, fetchers: Fetchers, self: string | null = null, now: () => number = Date.now, onPicture: (id: string, cam: Cam) => void = () => undefined) {
  const base = source.kind === 'org' ? `/telemetry/bodycam/org/${encodeURIComponent(source.tag)}` : '/telemetry/bodycam/party';
  const inParty = source.kind === 'party';
  const shares = new Map<string, Share>();
  const pictures = new Map<string, Cam>();
  const watches = new Map<string, Watch>();
  const refused = new Map<string, number>();
  /** Per person: the still being fetched or shown, so the same one is never fetched twice. */
  const asked = new Map<string, number>();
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

  const forget = (id: string) => {
    shares.delete(id);
    asked.delete(id);
    pictures.delete(id);
    refused.delete(id);
    if (watches.delete(id)) socket.emit('bodycam_live_unwatch', { userId: id });
  };

  async function list() {
    listedAt = now();
    let rows: any[];
    try {
      rows = (await fetchers.json(base))?.frames ?? [];
    } catch {
      return; // no cams for this viewer, or the server is away: the room works without them
    }
    if (stopped) return;
    const t = now();
    const ids = new Set<string>();
    for (const f of rows) {
      if (typeof f?.userId !== 'string' || f.ageMs > STILL_MS) continue;
      ids.add(f.userId);
      shares.set(f.userId, { at: t - Math.max(0, f.ageMs ?? 0), live: f.live === true, name: f.username ?? '' });
    }
    for (const id of [...shares.keys()]) if (!ids.has(id) && !watches.get(id)?.ok) forget(id);
    update();
  }

  async function still(id: string) {
    const share = shares.get(id);
    if (!share || (asked.get(id) ?? -1) >= share.at) return;
    asked.set(id, share.at);
    let blob: Blob;
    try {
      blob = await fetchers.blob(`${base}/${encodeURIComponent(id)}/frame`);
    } catch {
      if (!stopped && asked.get(id) === share.at && !watches.get(id)?.ok) forget(id); // no picture any more, or not for us
      return;
    }
    // Stopped, replaced or switched off while it was on its way: not shown.
    if (stopped || asked.get(id) !== share.at || !blob?.size) return;
    if (pictures.get(id)?.kind !== 'live' || !watches.has(id)) pictures.set(id, { kind: 'still', at: share.at, blob, seq: ++seq });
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
  /** After a live view: the member's newest still, or nothing. */
  function backToStill(id: string) {
    pictures.delete(id);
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
    for (const [id, p] of pictures) if (!shown.includes(id)) (p.kind === 'still' && asked.delete(id), pictures.delete(id));
  }

  // The two boards share these names: a party notice says so.
  const mine = (m: any) => typeof m?.userId === 'string' && (m.party === true) === inParty;
  const onUpdated = (m: any) => {
    if (!mine(m)) return;
    const had = shares.get(m.userId);
    shares.set(m.userId, { at: now(), live: m.live ?? had?.live ?? false, name: had?.name ?? '' });
    if (!had) void (now() - listedAt > RELIST_MS && list());
    update();
  };
  const onCleared = (m: any) => mine(m) && forget(m.userId);
  const onFrame = (m: any) => {
    const w = watches.get(m?.userId);
    if (!w || !m.frame) return;
    w.ok = true;
    w.seen = now();
    const cam: Cam = { kind: 'live', at: w.seen, blob: new Blob([m.frame as BlobPart], { type: 'image/jpeg' }), seq: ++seq };
    pictures.set(m.userId, cam);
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
    const p = pictures.get(id);
    if (p?.kind === 'live') pictures.set(id, { ...p, kind: 'lost', seq: ++seq });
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
      shown = ids;
      focus = picked;
      update();
      if (moved && watches.size) beat();
    },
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
        for (const id of watches.keys()) pictures.delete(id), asked.delete(id);
        watches.clear();
      } else void list();
    },
    /** The cams now, and who shares one without anything else. Called a few times a second at most. */
    read() {
      const t = now();
      if (watches.size && visible && t - beatAt > BEAT_MS) beat();
      for (const [id, w] of watches) if (w.ok && t - w.seen > STALL_MS) lose(id);
      for (const [id, s] of shares) if (t - s.at > STILL_MS && !watches.get(id)?.ok) forget(id);
      for (const [id, p] of pictures) if (p.kind !== 'live' && t - p.at > STILL_MS) pictures.delete(id);
      return { cams: new Map(pictures), names: new Map([...shares].map(([id, s]) => [id, s.name])), offered: [...shares].some(([id, s]) => s.live && id !== self), live: new Set([...shares].filter(([id, s]) => s.live && id !== self).map(([id]) => id)) };
    },
    stop() {
      stopped = true;
      for (const [ev, fn] of on) socket.off(ev, fn);
      for (const id of watches.keys()) socket.emit('bodycam_live_unwatch', { userId: id });
      watches.clear();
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
