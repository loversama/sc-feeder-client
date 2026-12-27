/**
 * The station builder as the app runs it: where its files are, where the paint comes from, and what it waits for.
 * local3d.ts gives it the app's own answers.
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { freemem } from 'node:os';
import path from 'node:path';
import { noRoomToBuild, type Local3dWait } from '../../shared/local3d';
import { stationBuilder, type StationState, type Stations } from './station-build';
import { loadPaint, type Paint } from './station-paint';
import type { Situation } from '../../shared/local3d-order';
import { stationRunner } from './station-run';
import { whenStopping } from './local3d-stop';

/** Looked at this often whether there is something to do. */
const TICK_MS = 10_000;
/** The paint is asked for again after this long, and sooner when there is none. */
const PAINT_MS = 6 * 3_600_000;
const PAINT_RETRY_MS = 60_000;
const MIN_FREE_BYTES = 4e9;

/**
 * What the gear builder says about itself, as far as it can: `busy` while the player's own gear or gear on screen
 * waits, `waits` why it is held back, `hold` keeps its background list still.
 */
type Gear = Partial<{ busy(): boolean; working(): boolean; waits(): Local3dWait | null; hold(on: boolean): void; apart(on: boolean): void; owed(): Promise<boolean>; rank(): number }>;

export function localStations(d: {
  work: () => string;
  archive: () => string | null | undefined;
  program: () => string;
  /** `planet-tiles.mjs` as built with the app. */
  tiles: string;
  paintUrl: () => string;
  /** Development: paint files straight from a folder (a website worktree's data/paint). */
  paintFolder: () => string | undefined;
  on: () => boolean;
  everything: () => boolean;
  version?: string;
  gear: () => object | null;
  /** The one build order: a station's rank, and whether it is in use (after the yes). */
  order?: (id: string) => number;
  /** Where the player and their party are: which of a planet's settlements are painted first. */
  situation?: () => Situation;
  gearWhy: () => Local3dWait | null;
  gameRunning: () => boolean;
  freeDisk: () => number;
  changed: (state: StationState) => void;
  /** The station builder gave up on its helper. */
  stopped?: () => void;
  warn: (message: string) => void;
}) {
  let builder: Stations | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let paint: Promise<Paint | null> | null = null;
  let paintAt = 0;
  let paused: boolean | null = null;

  const fetchPaint = async (): Promise<string> => {
    const folder = d.paintFolder();
    if (folder) {
      // a whole bundle of one's own, planets included: website scripts/paint/local-bundle.mjs
      const whole = path.join(folder, 'paint.json');
      if (existsSync(whole)) return readFileSync(whole, 'utf8');
      const names = readdirSync(folder).filter((n) => n.endsWith('.json'));
      return JSON.stringify({ v: 1, files: Object.fromEntries(names.map((n) => [n, JSON.parse(readFileSync(path.join(folder, n), 'utf8'))])) });
    }
    const answer = await fetch(d.paintUrl(), { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new Error(`${answer.status}`);
    return answer.text();
  };
  function currentPaint(): Promise<Paint | null> {
    if (paint && Date.now() - paintAt < PAINT_MS) return paint;
    paintAt = Date.now();
    paint = loadPaint(path.join(d.work(), 'station-paint'), fetchPaint, d.warn).catch((e: Error) => {
      d.warn(`the paint files cannot be used: ${e.message}`);
      return null;
    });
    void paint.then((p) => {
      if (!p) paintAt = Date.now() - PAINT_MS + PAINT_RETRY_MS;
    });
    return paint;
  }

  /** Kept with the gear builder's pause, so that it holds over a restart. */
  const isPaused = () => {
    if (paused === null) {
      try {
        paused = !!(JSON.parse(readFileSync(path.join(d.work(), 'queue.json'), 'utf8')) as { paused?: boolean }).paused;
      } catch {
        paused = false;
      }
    }
    return paused;
  };

  const gear = () => d.gear() as Gear | null;
  let working = false;

  function waits(): Local3dWait | null {
    if (isPaused()) return 'paused';
    if (d.gameRunning()) return 'game';
    const theirs = gear()?.waits?.() ?? d.gearWhy();
    // its own short memory is no reason to stop a station half way
    if (theirs && theirs !== 'memory') return theirs;
    const archive = d.archive();
    if (!archive) return 'nogame';
    // a launcher patches over many minutes
    try {
      if (Date.now() - statSync(archive).mtimeMs < 120_000) return 'update';
    } catch {
      return 'nogame';
    }
    if (noRoomToBuild(d.freeDisk())) return 'disk';
    return !working && freemem() < MIN_FREE_BYTES ? 'memory' : null;
  }

  function make(): Stations {
    const scratch = path.join(d.work(), 'station-work');
    // left over when the app closed during a build
    rmSync(scratch, { recursive: true, force: true });
    const run = stationRunner({ program: d.program, archive: () => d.archive() ?? '', work: scratch, keep: d.work(), tiles: d.tiles, freeDisk: d.freeDisk, gearWorking: () => gear()?.working?.() ?? false, gearApart: (on) => gear()?.apart?.(on), gearOwed: async () => (await gear()?.owed?.()) ?? false, situation: d.situation });
    const busy = async <T>(job: () => Promise<T>) => {
      working = true;
      try {
        return await job();
      } finally {
        working = false;
      }
    };
    const made = stationBuilder({
      root: path.join(d.work(), 'stations'),
      paint: currentPaint,
      runner: { build: (...args) => busy(() => run.build(...args)), same: (...args) => busy(() => run.same(...args)), ready: run.ready, close: run.close },
      waits,
      gearFirst: () => gear()?.busy?.() ?? false,
      order: d.order && { of: d.order, gear: () => gear()?.rank?.() ?? Infinity },
      holdGear: (on) => gear()?.hold?.(on),
      game: async () => {
        const archive = d.archive();
        if (!archive) return null;
        try {
          const s = statSync(archive);
          return `${s.size}:${Math.round(s.mtimeMs)}`;
        } catch {
          return null;
        }
      },
      everything: d.everything(),
      version: d.version,
      changed: d.changed,
      stopped: d.stopped,
      held: d.stopped,
      warn: d.warn,
    });
    timer = setInterval(() => made.tick(), TICK_MS);
    timer.unref?.();
    whenStopping(() => made.dispose(), 'stations');
    return made;
  }

  const get = () => (d.on() ? (builder ??= make()) : null);

  return {
    station: async (id: string): Promise<StationState> => (await get()?.station(id)) ?? { id, state: 'unavailable' },
    file: async (name: unknown): Promise<Buffer | null> => (await get()?.file(name)) ?? null,
    tick: () => get()?.tick(),
    rank: () => builder?.rank() ?? Infinity,
    gaveUp: () => builder?.gaveUp() ?? false,
    waiting: async (): Promise<Local3dWait | null> => (await builder?.waiting()) ?? null,
    retry: () => builder?.retry(),
    pause(stop: boolean) {
      paused = stop;
      get()?.tick();
    },
    /** 3D off or everything deleted. */
    async stop() {
      clearInterval(timer);
      const old = builder;
      builder = null;
      await old?.dispose();
    },
  };
}
