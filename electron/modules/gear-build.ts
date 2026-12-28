/**
 * Gear models built on this PC from the player's own game files (helper/local3d), in place of the server's. A packaged
 * app does so only after the player's stored yes; a development run also behind VOIDLOG_GEAR_BUILD=1.
 *
 * A view asks for a set as it always does and gets what is built, at once. What is missing goes to the front of the
 * builder; `built` says when something arrived, and the views ask again. Nothing is built while the game runs.
 * This module asks no server for anything.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pieceStamp, stampId } from '../../helper/local3d/bake/kinds.mjs';
import { BODY_CLASS, HEAD_CLASS, STAND_IN, wantedClasses, type GearBody, type GearSet } from '../../shared/telemetry/gear-set';
import { noRoomToBuild, WAIT_BELOW_BYTES, type Local3dWait } from '../../shared/local3d';
import type { GearModels } from './gear-models';
import { gearQueue } from './gear-queue';
import { RANK } from '../../shared/local3d-order';
import { gameRuns, inTheWay, pauses } from './local3d-errors';

export type Piece = { cls: string; how: 'worn' | 'rigid'; body: GearBody | 's' };
/** helper/local3d/bake/builder.mjs, as far as it is used here. */
/** `close` finishes what was asked for first; `abort` does not. */
export type Builder = { piece(piece: Piece, options?: { front?: boolean }): Promise<unknown>; close(): Promise<void>; abort(): Promise<void> };

export const gearBuildOn = (isPackaged: boolean, env: Record<string, string | undefined>, yes = false): boolean => yes || (!isPackaged && env.VOIDLOG_GEAR_BUILD === '1');

/** Worn pieces are shaped to a body; everything else is one mesh for both. The words are the game's own. */
export const pieceOf = (cls: string, body: GearBody): Piece =>
  !/_backpack_/.test(cls) && /_(helmet|core|arms|legs)_|undersuit|flightsuit/.test(cls) ? { cls, how: 'worn', body } : { cls, how: 'rigid', body: 's' };

/**
 * Whether the builder has to wait for the game. A recently written Game.log alone counts as running for the rest of
 * the app, but right after a start of the app there is nothing to wait for when no game process is there: the check
 * of the processes decides. Once this run has seen the game, the log keeps it waiting as usual.
 */
export function buildWaits(d: { verdict: () => { running: boolean; via: string | null }; check: () => Promise<{ steps: Array<{ step: string; ok: boolean; found: boolean }> }>; now?: () => number }): () => boolean {
  const now = d.now ?? Date.now;
  let seen = false;
  let absent = false;
  let checkedAt = -Infinity;
  return () => {
    const { running, via } = d.verdict();
    if (!running) {
      // what a check found before says nothing about the next start of the game
      absent = false;
      checkedAt = -Infinity;
      return false;
    }
    // 'cached' is the watcher holding on to its last yes for a minute, which may have been the log alone
    if (via !== 'game-log' && via !== 'cached') seen = true;
    if (seen) return true;
    if (now() - checkedAt >= 30_000) {
      checkedAt = now();
      void d.check().then(({ steps }) => {
        const processes = steps.filter((s) => s.step === 'tasklist' || s.step === 'powershell' || s.step === 'proc');
        if (processes.some((s) => s.found)) seen = true;
        absent = processes.some((s) => s.ok) && !processes.some((s) => s.found);
      }, () => undefined);
    }
    return !absent;
  };
}

/** Free memory below which no builder is started: it takes about 2.3 GB while it builds. */
export const MIN_FREE_BYTES = 4e9;


/** The game files must have stayed as they are this long: a launcher patches them over many minutes. */
export const SETTLE_MS = 120_000;
/** Seen for the first time and not written for this long, they are not being patched. */
const LONG_STILL_MS = 3_600_000;

export type BuildWait = Local3dWait;

/** The builder's own names: mesh and the start of the checksum, without the server's variant. */
const BUILT_FILE_RE = /^[a-z0-9_-]{1,100}\.[0-9a-f]{12}\.bin$/;
const IDLE_MS = 30_000;
/** Pieces that arrive close together are told as one. */
const TELL_MS = 300;
/** The helper ending on its own this often in a row means it cannot work here: no more tries this run. */
const MAX_STOPS = 3;

export type BuiltGearModels = GearModels & {
  gameChanged(running: boolean): void;
  /** Pause stops everything, the piece at hand too; kept over a restart. */
  pause(paused: boolean): Promise<void>;
  /** 3D switched off: nothing is built. What is built stays. */
  setOn(on: boolean): void;
  /** The builder had stopped too often: tried again at once. */
  retry(): void;
  /** How much of everything is built, and the class being built now ('' = none). */
  progress(): Promise<{ done: number; total: number; current: string } | null>;
  dispose(): Promise<void>;
  /** For the station builder, which shares the PC with this one: the player's own gear or gear on screen waits. */
  busy(): boolean;
  /** True while pieces are being built or are about to be: the builder's memory is taken. */
  working(): boolean;
  /** Why nothing is built at the moment, also when there is nothing to do. */
  waits(): BuildWait | null;
  /** A station somebody looks at is being built: the list of everything stands still. */
  hold(on: boolean): void;
  /** The buildings' files are being read: no piece is begun, the pieces in work are finished. */
  apart(on: boolean): void;
  /** The player's or the party's gear, or gear on screen, is still to be built: a reading waits for it. */
  owed(): Promise<boolean>;
  /** The rank of the best piece that waits or is being built (the lower, the sooner); Infinity when none can be. */
  rank(): number;
};

/**
 * Whether this piece can never be built from these game files: it is not in the game data, or has nothing to draw.
 * Anything else may have been a passing fault. `body: …` is about the figure underneath, not this piece.
 */
export const neverBuilt = (error: string, cls: string): boolean =>
  error === 'no entity record' || error === 'nothing to draw' || (error.startsWith('not worn: ') && new RegExp(`"${cls}: no (such wearable item|(fe)?male mesh)"`, 'i').test(error));

export function builtGearModels(d: {
  /** Where the builder leaves its models and manifest.json. */
  models: string;
  /** A builder that works on `atOnce` pieces side by side. */
  open: (atOnce: number) => Promise<Builder>;
  /** How many pieces that is; one when left out. */
  atOnce?: number;
  gameRunning: () => boolean;
  /** Classes that have a model now. */
  built: (classes: string[]) => void;
  /**
   * `cls.body` (`.s` for one mesh for both) of what waits or is being built. What could not be built is left out,
   * except the body: without it there is no figure to show.
   */
  pending?: (keys: string[]) => void;
  /** Told when the reason changes; null when nothing keeps the builder waiting. */
  waiting?: (why: BuildWait | null) => void;
  /**
   * The game files there are now, and when they were last written. A model built from others is built again, and
   * shown until then.
   */
  archive?: () => Promise<{ id: string; writtenAt: number } | null>;
  now?: () => number;
  /**
   * Set once the player has said yes: all gear is then built while nothing on screen waits. `classes` is everything
   * there is, `own` what the player wears now.
   */
  everything?: { classes: () => Promise<string[]>; own: () => string[] };
  freeBytes?: () => number;
  /**
   * The order everything is built in (`shared/local3d-order.ts`). Without it: the queue's own, and only the player's
   * body. With it the other body's pieces are built too, after everything else.
   */
  order?: { version: () => number; rank: (classes: readonly string[]) => (piece: { cls: string; key: string; otherBody: boolean }) => number };
  /** The rank of the station that waits or is being built: nothing of the list that ranks behind it is started. */
  stationRank?: () => number;
  /** Free space where the models are kept. */
  freeDisk?: () => number;
  /** Something that `progress` or `waiting` tells of has changed. */
  changed?: () => void;
  warn: (msg: string) => void;
  idleMs?: number;
  tellMs?: number;
}): BuiltGearModels {
  /** Asked for and not yet handed to a builder: kept while the game runs. In the order to build. */
  let wanted = new Map<string, Piece>();
  const inFlight = new Set<string>();
  const failed = new Map<string, Piece>();
  /** How often the helper died while on a piece. */
  const deaths = new Map<string, number>();
  /** `cls.body` of what can never be built, with the game files that was found in. */
  const hopeless = new Map<string, string>();
  /** Why the last tries failed where the PC was in the way; nothing of it is remembered. */
  let trouble: ReturnType<typeof inTheWay> = null;
  const told = new Set<string>();
  let builder: Promise<Builder> | null = null;
  /** The helper died with several pieces in it: one at a time from then on, so that the piece at fault is known. */
  let alone = false;
  const atOnce = () => (alone ? 1 : (d.atOnce ?? 1));
  let closing: Promise<void> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | undefined;
  let tell: ReturnType<typeof setTimeout> | undefined;
  let stops = 0;
  let gameOn = false;
  /** The helper quit because it saw the game; the app's own look may be seconds behind. Until the next look. */
  let helperSawGame = false;
  let why: BuildWait | null = null;
  let on = true;
  /** Ended for good: the app quits or installs an update, and the helper's file must stay free. */
  let ended = false;
  /** The list of everything stands still for a station. */
  let held = false;
  let reading = false;
  /** A reading waits for the player's and the party's gear: no place goes before those. */
  let owing = false;
  /** Without a queue to keep it in (no yes: development only). */
  let pausedHere = false;
  const now = d.now ?? Date.now;
  const wait = pauses(now);
  /** The game files as last looked at; undefined before the first look. */
  let files: string | null | undefined;
  let since = -Infinity;
  /** `cls.body` of every piece without a model, with its class. */
  const open = new Map<string, string>();
  const queue = d.everything && gearQueue(path.join(d.models, '..', 'queue.json'), now);
  /** What is left of everything, in order; made again when the game files change. */
  let todo: string[] | null = null;
  let feeding = false;
  let more = true;
  /** What a view asked for this run: only that is worth drawing again when it is built. */
  const onView = new Set<string>();
  /** Those of the player's own figure: ahead of anybody else's. */
  const own = new Set<string>();
  const tellPending = () => d.pending?.([...open].filter(([key, cls]) => cls === STAND_IN || !failed.has(key)).map(([key]) => key));

  async function look(): Promise<void> {
    if (!d.archive) return;
    const at = await d.archive().catch(() => null);
    // with the builder's version: what a newer builder has not tried is tried again
    const id = at ? stampId(at.id) : null;
    if (id === files) return;
    since = files === undefined && at && now() - at.writtenAt > LONG_STILL_MS ? -Infinity : now();
    if (files !== undefined) {
      // other game files: what could not be built may be buildable now, and a builder on the old ones ends
      for (const [key, piece] of failed) wanted.set(key, piece);
      failed.clear();
      deaths.clear();
      stops = 0;
      wait.clear();
      todo = null;
      more = true;
      void drop('abort');
    }
    files = id;
  }
  const settled = () => !d.archive || (files != null && now() - since >= SETTLE_MS);
  const read = async <T,>(name: string, none: T): Promise<T> => {
    try {
      return JSON.parse(await fs.readFile(path.join(d.models, '..', name), 'utf8')) as T;
    } catch {
      return none;
    }
  };

  const manifest = async (): Promise<GearSet> => {
    try {
      return JSON.parse(await fs.readFile(path.join(d.models, 'manifest.json'), 'utf8')) as GearSet;
    } catch {
      return { items: {}, bodies: {} };
    }
  };

  /** manifest.json and built-from.json, read once and then taken from what the builder says it wrote. */
  let listed: Promise<{ have: GearSet; from: Record<string, string> }> | null = null;
  const onDisk = () => (listed ??= Promise.all([manifest(), read<Record<string, string>>('built-from.json', {})]).then(([have, from]) => ({ have, from })));
  const relist = (answer: unknown) => {
    const now = answer as { manifest?: GearSet; from?: Record<string, string> } | undefined;
    listed = now?.manifest && now.from ? Promise.resolve({ have: now.manifest, from: now.from }) : null;
  };

  function drop(how: 'close' | 'abort' = 'close'): Promise<void> {
    clearTimeout(idle);
    const old = builder;
    builder = null;
    if (old) closing = old.then((b) => b[how]()).catch(() => undefined);
    return closing;
  }

  function arrived(cls: string): void {
    told.add(cls);
    tell ??= setTimeout(() => {
      tell = undefined;
      const classes = [...told];
      told.clear();
      d.built(classes);
    }, d.tellMs ?? TELL_MS);
  }

  const stopped = (e: unknown) => /helper (stopped|ended)|baking ended/.test((e as Error).message);

  const forGame = (e: unknown) => gameRuns((e as Error).message);

  /** The helper crashed (no word why it stops: out of memory, a fault) while on this piece. */
  const diedOn = (e: unknown) => (e as { during?: boolean }).during === true && /helper ended with/.test((e as Error).message);

  const paused = () => (queue ? queue.state.paused : pausedHere);

  /** What keeps a builder from being given work. */
  const blocked = (): BuildWait | null =>
    paused() ? 'paused'
    : d.gameRunning() || helperSawGame ? 'game'
    : files === null ? 'nogame'
    : !settled() ? 'update'
    : stops >= MAX_STOPS ? 'helper'
    : d.freeDisk && noRoomToBuild(d.freeDisk()) ? 'disk'
    // after three in a row the page offers Try again; it is tried again by itself all the same
    : wait.held() ? (trouble !== 'disk' && wait.count() >= MAX_STOPS ? 'helper' : trouble)
    // short of memory: waits for other programs to give it back instead of starting and failing
    : !builder && d.freeBytes && d.freeBytes() < MIN_FREE_BYTES ? 'memory'
    : null;

  /** Builders that did not open, so that one failure is counted once. */
  const openFailed = new WeakSet<Promise<unknown>>();

  type Planned = { cls: string; piece: Piece; key: string; body: GearBody; rank: number };
  let planned: { list: Planned[]; version: number; todo: string[]; body: GearBody } | null = null;
  /** The rank of the piece last chosen from the list. */
  let listRank = Infinity;

  /** Everything, in the order to build: asked for again when something it goes by has changed. */
  function plan(body: GearBody): Planned[] {
    const version = d.order?.version() ?? 0;
    if (planned && planned.version === version && planned.todo === todo && planned.body === body) return planned.list;
    // what is worn now is in the list even if it was not when the list was made
    const classes = [...new Set([STAND_IN, ...(d.order ? d.everything!.own() : []), ...todo!])];
    const rank = d.order?.rank(classes);
    const list: Planned[] = [];
    const seen = new Set<string>();
    for (const who of d.order ? [body, body === 'f' ? 'm' : 'f'] as GearBody[] : [body]) {
      for (const cls of classes) {
        const piece = pieceOf(cls, who);
        const key = `${cls}.${piece.body}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ cls, piece, key, body: who, rank: rank?.({ cls, key, otherBody: who !== body && piece.body !== 's' }) ?? 0 });
      }
    }
    // stable: within one rank the queue's own order, and the figure's stand-in before what is worn on it
    list.sort((a, b) => a.rank - b.rank);
    // what ranks nowhere is not built; the other body's stand-in comes with the first piece that is worn on it
    const kept = list.filter((p) => p.rank !== Infinity);
    for (const p of list) {
      if (p.cls !== STAND_IN || p.rank !== Infinity) continue;
      const first = kept.find((k) => k.body === p.body && k.piece.body === p.piece.body);
      if (first) kept.splice(kept.indexOf(first), 0, { ...p, rank: first.rank });
    }
    planned = { list: kept, version, todo: todo!, body };
    return kept;
  }

  /** The next piece nobody asked for that is not built from these game files yet. */
  async function nextPiece(): Promise<[string, Piece] | null> {
    await queue!.loaded;
    todo ??= queue!.order(await d.everything!.classes(), d.everything!.own());
    const { have, from } = await onDisk();
    const list = plan(queue!.state.body);
    const wants = ({ cls, piece, key, body }: Planned) => {
      const built = !!have.items[cls]?.files[piece.body] && (cls !== STAND_IN || !!have.bodies[body]) && (files == null || from[key] === pieceStamp(files, cls));
      return !built && !failed.has(key) && !wanted.has(key) && !inFlight.has(key) && queue!.state.failed[key] !== (files ?? '');
    };
    let next = list.find(wants);
    // the stand-in undersuit brings the body: before anything that is worn on it
    if (next && next.piece.body !== 's' && next.cls !== STAND_IN) {
      const body = next.piece.body;
      const stand = list.find((p) => p.cls === STAND_IN && p.piece.body === body);
      if (stand && wants(stand)) next = { ...stand, rank: next.rank };
    }
    listRank = next?.rank ?? Infinity;
    return next ? [next.key, next.piece] : null;
  }

  /** No more in the builder than it works on at once, so that what a view asks for is at most one piece away. */
  async function feed(): Promise<void> {
    if (!queue || feeding) return;
    feeding = true;
    try {
      await queue.loaded;
      let added = false;
      while (on && !held && !reading && !blocked() && wanted.size + inFlight.size < atOnce()) {
        const next = await nextPiece();
        more = !!next || wanted.size + inFlight.size > 0;
        // a view may have asked meanwhile
        if (!next || wanted.size + inFlight.size >= atOnce()) break;
        // a place that is needed sooner: it has the PC to itself once the pieces in work are done
        if (!(owing && listRank <= RANK.partyGear) && (d.stationRank?.() ?? Infinity) < listRank) {
          if (!wanted.size && !inFlight.size) return void drop(); // and its memory
          break;
        }
        wanted.set(...next);
        added = true;
      }
      if (added) flush();
    } catch (e) {
      d.warn(`Gear models: the list of everything could not be made: ${(e as Error).message}`);
    } finally {
      feeding = false;
    }
  }

  function flush(): void {
    const reason = on && !ended && (wanted.size || inFlight.size || (queue && more)) ? blocked() : null;
    if (reason !== why) {
      why = reason;
      if (reason === 'memory') d.warn('Gear models wait: less than 4 GB of memory is free');
      if (reason === 'disk') d.warn(`Gear models wait: less than ${WAIT_BELOW_BYTES / 1e6} MB of disk space is free`);
      d.waiting?.(reason);
      d.changed?.();
    }
    if (!on || ended || reason || reading || !wanted.size) return;
    clearTimeout(idle);
    builder ??= closing.then(() => d.open(atOnce()));
    const using = builder;
    const pieces = [...wanted];
    wanted = new Map();
    for (const [key] of pieces) inFlight.add(key);
    void using.then(
      (b) => {
        // your own go to the front (the last handed over is built first), others' behind what the builder has
        for (const [key, piece] of [...pieces.filter(([k]) => own.has(k)).reverse(), ...pieces.filter(([k]) => !own.has(k))]) {
          void b.piece(piece, { front: own.has(key) }).then(
            (answer) => {
              relist(answer);
              stops = 0;
              deaths.delete(key);
              open.delete(key);
              tellPending();
              if (onView.has(key)) arrived(piece.cls);
              wait.clear();
              done(key);
              d.changed?.();
            },
            (e) => {
              // the body may have been built on the way
              relist(undefined);
              if (stopped(e)) {
                // the game started, a patch, or the helper died: wanted again, by the next builder
                let twice = false;
                if (builder === using) {
                  // the game is a reason to wait, never a failure of the helper
                  if (forGame(e)) helperSawGame = true;
                  else if (!d.gameRunning()) {
                    const several = atOnce() > 1 && inFlight.size > 1;
                    if (several && diedOn(e)) alone = true;
                    const times = !several && diedOn(e) ? (deaths.get(key) ?? 0) + 1 : 0;
                    if (times) deaths.set(key, times);
                    // one more try; a second death is the piece's, and one piece counts once towards giving up
                    twice = times >= 2;
                    if (!twice) stops++;
                  }
                  void drop();
                }
                if (!twice) wanted.set(key, piece);
                else {
                  // for this run only: it may have been memory, so a restart tries again
                  deaths.delete(key);
                  failed.set(key, piece);
                  d.warn(`Gear model not built for ${piece.cls}: the builder ended twice on it`);
                  tellPending();
                  if (onView.has(key)) arrived(piece.cls);
                }
              } else if (inTheWay((e as Error).message)) {
                // says nothing about the piece: it waits and is tried again
                wanted.set(key, piece);
                trouble = inTheWay((e as Error).message);
                if (!wait.held()) wait.hit();
                d.warn(`Gear models wait: ${(e as Error).message}`);
                flush();
              } else if (!failed.has(key)) {
                failed.set(key, piece);
                const never = neverBuilt((e as Error).message, piece.cls);
                if (never) hopeless.set(key, files ?? '');
                void queue?.failed(key, files ?? '', never);
                d.warn(`Gear model not built for ${piece.cls}: ${(e as Error).message}`);
                tellPending();
                // drawn again, now as a piece without a model
                if (onView.has(key)) arrived(piece.cls);
              }
              done(key);
              if (helperSawGame) flush();
              d.changed?.();
            },
          );
        }
      },
      (e) => {
        for (const [key, piece] of pieces) {
          inFlight.delete(key);
          wanted.set(key, piece);
        }
        if (builder === using) builder = null;
        if (forGame(e)) helperSawGame = true;
        // every batch handed over while it opened hears of the same failure: it counts once
        else if (!openFailed.has(using)) {
          openFailed.add(using);
          trouble = inTheWay((e as Error).message);
          if (trouble) wait.hit();
          else stops = stopped(e) ? stops + 1 : MAX_STOPS;
          d.warn(`Gear models are not being built: ${(e as Error).message}`);
        }
        flush();
      },
    );
  }

  function done(key: string): void {
    inFlight.delete(key);
    if (inFlight.size) return void feed();
    clearTimeout(idle);
    idle = setTimeout(() => void drop(), held || reading ? 0 : (d.idleMs ?? IDLE_MS));
    void feed();
  }

  return {
    async set(worn, body, mine = true) {
      const who: GearBody = body === 'f' ? 'f' : 'm';
      const { have, from } = await onDisk();
      await look();
      const found: GearSet = { items: {}, bodies: have.bodies, heads: have.heads };
      const missing: Array<[string, Piece]> = [];
      // the stand-in undersuit is the one that brings the body: first
      const classes = wantedClasses(worn).filter((c) => c !== BODY_CLASS && c !== HEAD_CLASS);
      // the background build keeps to the player's own body, whoever else is looked at
      await queue?.asked(classes.filter((c) => c !== STAND_IN), d.everything!.own(), who, mine);
      const none: string[] = [];
      for (const cls of classes) {
        const piece = pieceOf(cls, who);
        const item = have.items[cls];
        const built = !!item?.files[piece.body] && (cls !== STAND_IN || !!have.bodies[who]);
        // never the other body's shape on this one
        const key = `${cls}.${piece.body}`;
        onView.add(key);
        if (mine) own.add(key);
        // built from the game as it was before an update: shown until the new one is there
        const stale = built && files != null && from[key] !== pieceStamp(files, cls);
        // without the body there is no figure: that one is asked for and shown as waiting whatever it said
        const never = cls !== STAND_IN && (hopeless.get(key) === (files ?? '') || queue?.state.never[key] === (files ?? ''));
        if (built) found.items[cls] = item;
        else if (never) none.push(cls);
        if (built || never) open.delete(key);
        else open.set(key, cls);
        if ((!built || stale) && !never && !failed.has(key)) missing.push([key, piece]);
      }
      if (none.length) found.none = none;
      tellPending();
      if (missing.length) {
        // what was asked for last is what is on screen: ahead of what still waits, but your own figure ahead of others'
        const next = [...missing, ...[...wanted].filter(([key]) => !missing.some(([k]) => k === key))];
        wanted = new Map([...next.filter(([key]) => own.has(key)), ...next.filter(([key]) => !own.has(key))]);
        flush();
      }
      return found;
    },
    async file(name) {
      if (typeof name !== 'string' || !BUILT_FILE_RE.test(name)) return null;
      return fs.readFile(path.join(d.models, name)).catch(() => null);
    },
    async tidy() {},
    // told at every look for the game, not only when it changes
    gameChanged(detected) {
      // a log that was only just written is no game: the same judgement as before starting, or every look would
      // throw the piece at hand away
      const running = detected && d.gameRunning();
      if (running) {
        void drop('abort');
        flush();
      } else {
        helperSawGame = false;
        if (gameOn) {
          stops = 0;
          wait.clear();
        }
        void look().then(flush).then(feed);
      }
      gameOn = running;
    },
    async pause(stop) {
      pausedHere = stop;
      await queue?.pause(stop);
      if (stop) void drop('abort');
      flush();
      d.changed?.();
      if (!stop) await feed();
    },
    setOn(yes) {
      if (on === yes) return;
      on = yes;
      if (!on) void drop('abort');
      flush();
      if (on) void look().then(flush).then(feed);
    },
    retry() {
      stops = 0;
      wait.clear();
      flush();
      void look().then(flush).then(feed);
    },
    async progress() {
      if (!queue) return null;
      await queue.loaded;
      todo ??= queue.order(await d.everything!.classes(), d.everything!.own());
      const { have, from } = await onDisk();
      const all = plan(queue.state.body);
      let done = 0;
      for (const { cls, piece, key } of all) {
        // what cannot be built counts as dealt with: the count must be able to reach its end
        if ((have.items[cls]?.files[piece.body] && (files == null || from[key] === pieceStamp(files, cls))) || failed.has(key) || queue.state.failed[key] === (files ?? '')) done++;
      }
      const [first] = inFlight;
      return { done, total: all.length, current: first?.slice(0, first.lastIndexOf('.')) ?? '' };
    },
    busy: () => on && [...wanted.keys(), ...inFlight].some((key) => onView.has(key)),
    working: () => on && !blocked() && inFlight.size + (reading ? 0 : wanted.size) > 0,
    rank() {
      if (!on || blocked()) return Infinity;
      const asked = [...wanted.keys(), ...inFlight].filter((key) => onView.has(key));
      if (asked.length) return asked.some((key) => own.has(key)) ? RANK.own : RANK.screen;
      return queue && more && !held && !reading ? listRank : Infinity;
    },
    waits: blocked,
    hold(yes) {
      if (held === yes) return;
      held = yes;
      if (!held) void feed();
      // nothing of its own at hand: the helper's memory is the station's
      else if (!wanted.size && !inFlight.size) void drop();
    },
    async owed() {
      let due = on && !blocked() && [...wanted.keys(), ...inFlight].some((key) => onView.has(key));
      // known by the order, not asked for by a view: still in the list
      if (!due && on && !blocked() && !held && queue && d.order) due = !!(await nextPiece()) && listRank <= RANK.partyGear;
      owing = due;
      if (due) void feed();
      return due;
    },
    apart(yes) {
      if (reading === yes) return;
      reading = yes;
      if (!reading) {
        flush();
        void feed();
      } else if (!inFlight.size) void drop();
    },
    async dispose() {
      ended = true;
      clearTimeout(tell);
      await drop('abort');
      await queue?.settled();
    },
  };
}
