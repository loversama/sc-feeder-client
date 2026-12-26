/**
 * Development only: gear models built on this PC from the player's own game files (helper/local3d), in place of the
 * server's. Behind VOIDLOG_GEAR_BUILD=1; a packaged app never takes it, and helper/ is not part of one.
 *
 * A view asks for a set as it always does and gets what is built, at once. What is missing goes to the front of the
 * builder; `built` says when something arrived, and the views ask again. Nothing is built while the game runs.
 * This module asks no server for anything.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { BODY_CLASS, HEAD_CLASS, STAND_IN, wantedClasses, type GearBody, type GearSet } from '../../shared/telemetry/gear-set';
import type { GearModels } from './gear-models';

export type Piece = { cls: string; how: 'worn' | 'rigid'; body: GearBody | 's' };
/** helper/local3d/bake/builder.mjs, as far as it is used here. */
/** `close` finishes what was asked for first; `abort` does not. */
export type Builder = { piece(piece: Piece, options?: { front?: boolean }): Promise<unknown>; close(): Promise<void>; abort(): Promise<void> };

export const gearBuildOn = (isPackaged: boolean, env: Record<string, string | undefined>): boolean => !isPackaged && env.VOIDLOG_GEAR_BUILD === '1';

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
    if (!running) return false;
    if (via !== 'game-log') seen = true;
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

/** Why nothing is being built although something waits. */
export type BuildWait = 'game' | 'update' | 'memory' | 'helper';

/** The builder's own names: mesh and the start of the checksum, without the server's variant. */
const BUILT_FILE_RE = /^[a-z0-9_-]{1,100}\.[0-9a-f]{12}\.bin$/;
const IDLE_MS = 30_000;
/** Pieces that arrive close together are told as one. */
const TELL_MS = 300;
/** The helper ending on its own this often in a row means it cannot work here: no more tries this run. */
const MAX_STOPS = 3;

export type BuiltGearModels = GearModels & { gameChanged(running: boolean): void; dispose(): Promise<void> };

export function builtGearModels(d: {
  /** Where the builder leaves its models and manifest.json. */
  models: string;
  open: () => Promise<Builder>;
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
  freeBytes?: () => number;
  warn: (msg: string) => void;
  idleMs?: number;
  tellMs?: number;
}): BuiltGearModels {
  /** Asked for and not yet handed to a builder: kept while the game runs. In the order to build. */
  let wanted = new Map<string, Piece>();
  const inFlight = new Set<string>();
  const failed = new Map<string, Piece>();
  const told = new Set<string>();
  let builder: Promise<Builder> | null = null;
  let closing: Promise<void> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | undefined;
  let tell: ReturnType<typeof setTimeout> | undefined;
  let stops = 0;
  let gameOn = false;
  let why: BuildWait | null = null;
  const now = d.now ?? Date.now;
  /** The game files as last looked at; undefined before the first look. */
  let files: string | null | undefined;
  let since = -Infinity;
  /** `cls.body` of every piece without a model, with its class. */
  const open = new Map<string, string>();
  const tellPending = () => d.pending?.([...open].filter(([key, cls]) => cls === STAND_IN || !failed.has(key)).map(([key]) => key));

  async function look(): Promise<void> {
    if (!d.archive) return;
    const at = await d.archive().catch(() => null);
    const id = at?.id ?? null;
    if (id === files) return;
    since = files === undefined && at && now() - at.writtenAt > LONG_STILL_MS ? -Infinity : now();
    if (files !== undefined) {
      // other game files: what could not be built may be buildable now, and a builder on the old ones ends
      for (const [key, piece] of failed) wanted.set(key, piece);
      failed.clear();
      stops = 0;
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

  function flush(): void {
    // short of memory: waits for other programs to give it back instead of starting and failing
    const reason: BuildWait | null = !wanted.size ? null
      : d.gameRunning() ? 'game'
      : !settled() ? 'update'
      : stops >= MAX_STOPS ? 'helper'
      : !builder && d.freeBytes && d.freeBytes() < MIN_FREE_BYTES ? 'memory'
      : null;
    if (reason !== why) {
      why = reason;
      if (reason === 'memory') d.warn('Gear models wait: less than 4 GB of memory is free');
      d.waiting?.(reason);
    }
    if (reason || !wanted.size) return;
    clearTimeout(idle);
    builder ??= closing.then(d.open);
    const using = builder;
    const pieces = [...wanted];
    wanted = new Map();
    for (const [key] of pieces) inFlight.add(key);
    void using.then(
      (b) => {
        // each goes to the front, so the last one handed over is built first
        for (const [key, piece] of pieces.reverse()) {
          void b.piece(piece, { front: true }).then(
            () => {
              stops = 0;
              open.delete(key);
              tellPending();
              arrived(piece.cls);
              done(key);
            },
            (e) => {
              if (stopped(e)) {
                // the game started, a patch, or the helper died: wanted again, by the next builder
                wanted.set(key, piece);
                if (builder === using) {
                  if (!d.gameRunning()) stops++;
                  void drop();
                }
              } else if (!failed.has(key)) {
                failed.set(key, piece);
                d.warn(`Gear model not built for ${piece.cls}: ${(e as Error).message}`);
                tellPending();
                // drawn again, now as a piece without a model
                arrived(piece.cls);
              }
              done(key);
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
        stops = stopped(e) ? stops + 1 : MAX_STOPS;
        d.warn(`Gear models are not being built: ${(e as Error).message}`);
      },
    );
  }

  function done(key: string): void {
    inFlight.delete(key);
    if (!inFlight.size) idle = setTimeout(() => void drop(), d.idleMs ?? IDLE_MS);
  }

  return {
    async set(worn, body) {
      const who: GearBody = body === 'f' ? 'f' : 'm';
      const have = await manifest();
      const from = await read<Record<string, string>>('built-from.json', {});
      await look();
      const found: GearSet = { items: {}, bodies: have.bodies, heads: have.heads };
      const missing: Array<[string, Piece]> = [];
      // the stand-in undersuit is the one that brings the body: first
      const classes = wantedClasses(worn).filter((c) => c !== BODY_CLASS && c !== HEAD_CLASS);
      for (const cls of classes) {
        const piece = pieceOf(cls, who);
        const item = have.items[cls];
        const built = !!item?.files[piece.body] && (cls !== STAND_IN || !!have.bodies[who]);
        // never the other body's shape on this one
        const key = `${cls}.${piece.body}`;
        // built from the game as it was before an update: shown until the new one is there
        const stale = built && files != null && from[key] !== files;
        if (built) {
          found.items[cls] = item;
          open.delete(key);
        } else open.set(key, cls);
        if ((!built || stale) && !failed.has(key)) missing.push([key, piece]);
      }
      tellPending();
      if (missing.length) {
        // what was asked for last is what is on screen: ahead of what still waits
        wanted = new Map([...missing, ...[...wanted].filter(([key]) => !missing.some(([k]) => k === key))]);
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
    gameChanged(running) {
      if (running) void drop('abort');
      else {
        if (gameOn) stops = 0;
        void look().then(flush);
      }
      gameOn = running;
    },
    dispose() {
      clearTimeout(tell);
      return drop('abort');
    },
  };
}
