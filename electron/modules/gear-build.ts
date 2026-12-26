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
  warn: (msg: string) => void;
  idleMs?: number;
  tellMs?: number;
}): BuiltGearModels {
  /** Asked for and not yet handed to a builder: kept while the game runs. In the order to build. */
  let wanted = new Map<string, Piece>();
  const inFlight = new Set<string>();
  const failed = new Set<string>();
  const told = new Set<string>();
  let builder: Promise<Builder> | null = null;
  let closing: Promise<void> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | undefined;
  let tell: ReturnType<typeof setTimeout> | undefined;
  let stops = 0;
  let gameOn = false;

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
    if (!wanted.size || d.gameRunning() || stops >= MAX_STOPS) return;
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
                failed.add(key);
                d.warn(`Gear model not built for ${piece.cls}: ${(e as Error).message}`);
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
      const found: GearSet = { items: {}, bodies: have.bodies, heads: have.heads };
      const missing: Array<[string, Piece]> = [];
      // the stand-in undersuit is the one that brings the body: first
      const classes = wantedClasses(worn).filter((c) => c !== BODY_CLASS && c !== HEAD_CLASS);
      for (const cls of classes) {
        const piece = pieceOf(cls, who);
        const item = have.items[cls];
        const built = !!item?.files[piece.body] && (cls !== STAND_IN || !!have.bodies[who]);
        // never the other body's shape on this one
        if (built) found.items[cls] = item;
        else if (!failed.has(`${cls}.${piece.body}`)) missing.push([`${cls}.${piece.body}`, piece]);
      }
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
        flush();
      }
      gameOn = running;
    },
    dispose() {
      clearTimeout(tell);
      return drop('abort');
    },
  };
}
