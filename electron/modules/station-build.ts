/**
 * Stations built on this PC from the player's own game files and our paint files: the one on screen first, then the
 * rest. Own gear comes before any of them. Each is built once and kept, and again only when what it takes from the
 * game, its paint or the builder has changed. Nothing built here is ever uploaded.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { stopsWhatRuns, type Local3dWait } from '../../shared/local3d';
import { RANK } from '../../shared/local3d-order';
import type { Paint } from './station-paint';
import { gameRuns, inTheWay, pauses } from './local3d-errors';

/** Put up by one whenever the export or the painter would make something else of the same game files and paint. */
export const STATION_BUILDER = 1;
/** How often a running build looks whether it has to stop. */
const WATCH_MS = 1000;
/** A helper that ends on its own this often in a row cannot work here: no more tries this run. */
const MAX_STOPS = 3;
const forPatch = (message: string) => /helper stopped: archive changed/.test(message);
const GAME_HOLD_MS = 30_000;
// a plain name in the middle; it is only ever looked up among the files that were built
const FILE = /^[a-z0-9-]{1,60}\.[A-Za-z0-9_.-]{1,80}\.[0-9a-f]{12}\.(bin|png|webp|json)$/;

export type Listed = Record<string, { file: string; bytes: number }>;
export type StationState = {
  id: string;
  state: 'unavailable' | 'waiting' | 'building' | 'ready';
  done?: number;
  total?: number;
  files?: Listed;
};
/** `[archive entry, sum]` of everything a station was made from. */
export type Reads = Array<[string, unknown]>;
export type Made = { files: Listed; reads: Reads };

export type StationRunner = {
  /** Builds into `out`; ends early and throws when `signal` fires. */
  build(id: string, paint: Paint, out: string, signal: AbortSignal, step: (done: number, total: number) => void, part?: (files: Listed) => void): Promise<Made>;
  /** Whether what it is built from is there; when absent, always. */
  ready?(id: string, paint: Paint): Promise<boolean>;
  /** Whether every entry still has its sum, in the game files as they are now. */
  same(reads: Reads, signal: AbortSignal): Promise<boolean>;
  /** Gives back the helper, its memory and its scratch space: nothing is to be built for now. */
  close(): Promise<void>;
};

type Built = { files: Listed; reads: Reads; game: string; paint: string; builder: number };
type Index = { built: Record<string, Built>; failed: Record<string, string> };

export type Stations = {
  /** What a view asks: it moves the station to the front. */
  station(id: string): Promise<StationState>;
  /** One file of a built station, or null. */
  file(name: unknown): Promise<Buffer | null>;
  /** Looks whether there is something to do; called often. */
  tick(): void;
  /** How much of all there is has been dealt with. */
  progress(): Promise<{ done: number; total: number; current: string }>;
  /** The rank of the station being built or waiting (the lower, the sooner); Infinity when none can be. */
  rank(): number;
  /** The helper stopped too often: nothing is built until retry(). */
  gaveUp(): boolean;
  /** Why stations that are still to build wait; null when none are left or nothing holds them. */
  waiting(): Promise<Local3dWait | null>;
  retry(): void;
  dispose(): Promise<void>;
};

export function stationBuilder(d: {
  /** Kept here: index.json and one folder per station. */
  root: string;
  paint: () => Promise<Paint | null>;
  runner: StationRunner;
  /** Why nothing may be built now (the game runs, paused, a patch, no disk or memory), or null. */
  waits: () => Local3dWait | null;
  /** True while gear that is the player's own or on screen waits: it comes first. */
  gearFirst: () => boolean;
  /**
   * The one order for gear and places (`shared/local3d-order.ts`), instead of `gearFirst`: `of` ranks a station,
   * `gear` is the rank of the gear that waits.
   */
  order?: { of: (id: string) => number; gear: () => number };
  /** Holds back the background list of gear while a station somebody looks at is built. */
  holdGear?: (on: boolean) => void;
  /** The game files there are now; null when they are not found. */
  game: () => Promise<string | null>;
  /** After the yes: every station, not only those looked at. */
  everything: boolean;
  /** The app's version: a station that needed a newer app is tried again after an update. */
  version?: string;
  changed: (state: StationState) => void;
  warn: (message: string) => void;
  watchMs?: number;
  /** The helper has stopped too often just now. */
  stopped?: () => void;
  /** A build in work was stopped to wait: the reason is worth reading at once. */
  held?: () => void;
  now?: () => number;
}): Stations {
  const indexFile = path.join(d.root, 'index.json');
  let index: Index = { built: {}, failed: {} };
  const loaded = (async () => {
    // what a build that was cut off by the app closing left behind
    for (const name of await fs.readdir(d.root).catch(() => [])) if (name.endsWith('.new')) await fs.rm(path.join(d.root, name), { recursive: true, force: true });
    index = { ...index, ...(JSON.parse(await fs.readFile(indexFile, 'utf8')) as Index) };
  })().catch(() => undefined);
  const save = async () => {
    await fs.mkdir(d.root, { recursive: true });
    await fs.writeFile(`${indexFile}.tmp`, JSON.stringify(index));
    await fs.rename(`${indexFile}.tmp`, indexFile);
  };
  /** Looked at this run, the latest first. */
  const asked: string[] = [];
  /** `files`: what is already there of one that is still being built, in `dir`. */
  type Job = { id: string; stop: AbortController; done?: number; total?: number; files?: Listed; dir?: string; promise: Promise<void> };
  let running: Job | null = null;
  let stops = 0;
  const now = d.now ?? Date.now;
  /** The PC in the way (disk, memory, a locked or blocked file): longer pauses, never for good. */
  const wait = pauses(now);
  const gaveUp = () => stops >= MAX_STOPS || wait.count() >= MAX_STOPS;
  /** The helper saw the game before the app did: nothing is started until the app has had time to see it. */
  let heldUntil = 0;
  let heldFor: Local3dWait = 'game';
  let disposed = false;
  /** The game files the runner was last used on. */
  let usedOn = '';
  let closing: Promise<void> = Promise.resolve();
  const rest = () => (closing = closing.then(() => d.runner.close()).catch((e: Error) => d.warn(`station scratch space: ${e.message}`)));

  /** What a station is built from now; a built one with another is stale. */
  const stampOf = (game: string, paint: string) => `${game}|${paint}|${STATION_BUILDER}`;
  const current = (built: Built | undefined, game: string, paint: string) => !!built && stampOf(built.game, built.paint) === stampOf(game, paint) && built.builder === STATION_BUILDER;

  /** Failed for good with these game files and this paint; `needs a newer app` only until the app is another one. */
  const gaveUpOn = (id: string, game: string, sum: string) => index.failed[id] === stampOf(game, sum) || index.failed[id] === `${stampOf(game, sum)}|${d.version}`;

  async function stateOf(id: string): Promise<StationState> {
    await loaded;
    const paint = await d.paint();
    const entry = paint?.stations.get(id);
    const built = index.built[id];
    // one from older game files is shown until the new one is there
    if (built) return { id, state: 'ready', files: built.files };
    if (running?.id === id) return { id, state: 'building', done: running.done, total: running.total, files: running.files };
    const game = entry && (await d.game());
    if (!entry || !game || paint!.off(id) || gaveUpOn(id, game, entry.sum)) return { id, state: 'unavailable' };
    return { id, state: 'waiting' };
  }

  const tell = (id: string) => void stateOf(id).then(d.changed);

  /** A station looked at this run is as good as on screen. */
  const rankOf = (id: string) => (asked.includes(id) ? Math.min(RANK.screen, d.order!.of(id)) : d.order!.of(id));
  let waiting = Infinity;

  async function next(paint: Paint, game: string): Promise<string | null> {
    const ids = [...new Set([...asked, ...(d.everything ? paint.stations.keys() : [])])];
    // stable: within one rank the latest looked at first, then the paint's own order
    if (d.order) ids.sort((a, b) => rankOf(a) - rankOf(b));
    for (const id of ids) {
      const entry = paint.stations.get(id);
      if (!entry || paint.off(id) || gaveUpOn(id, game, entry.sum)) continue;
      if (d.runner.ready && !(await d.runner.ready(id, paint))) continue;
      if (!current(index.built[id], game, entry.sum)) return id;
    }
    return null;
  }

  async function one(id: string, paint: Paint, game: string, stop: AbortController, step: (done: number, total: number) => void, part: (files: Listed, dir: string) => void): Promise<void> {
    const entry = paint.stations.get(id)!;
    const old = index.built[id];
    // a game update that touched nothing this station takes: kept
    if (old && old.paint === entry.sum && old.builder === STATION_BUILDER && old.reads.length && (await d.runner.same(old.reads, stop.signal))) {
      old.game = game;
      return save();
    }
    const out = path.join(d.root, `${id}.new`);
    const at = path.join(d.root, id);
    await fs.rm(out, { recursive: true, force: true });
    try {
      // stopped while the folders were cleared: the runner is not started at all
      stop.signal.throwIfAborted();
      const made = await d.runner.build(id, paint, out, stop.signal, step, (files) => part(files, out));
      await fs.rm(at, { recursive: true, force: true });
      await fs.rename(out, at);
      index.built[id] = { ...made, game, paint: entry.sum, builder: STATION_BUILDER };
      delete index.failed[id];
      await save();
    } finally {
      await fs.rm(out, { recursive: true, force: true });
    }
  }

  async function look(): Promise<void> {
    await loaded;
    const paint = await d.paint();
    const game = await d.game();
    if (disposed || running) return;
    // a game session ends what went wrong before it
    if (d.waits() === 'game') {
      stops = 0;
      wait.clear();
    }
    if (!paint || !game || d.waits() || (!d.order && d.gearFirst()) || stops >= MAX_STOPS || wait.held() || now() < heldUntil) {
      waiting = Infinity;
      return void rest();
    }
    const id = await next(paint, game);
    // another look may have started one meanwhile
    if (running || disposed) return;
    waiting = id && d.order ? rankOf(id) : Infinity;
    if (!id) return void rest();
    // gear that is needed sooner; at the same rank up to what is on screen, the gear: it is the quicker one
    if (d.order) {
      const gear = d.order.gear();
      if (gear < waiting || (gear === waiting && gear <= RANK.screen)) return void rest();
    }
    // a helper opened before a game update still reads the old list of the archive
    if (usedOn && usedOn !== game) rest();
    usedOn = game;
    await closing;
    if (running || disposed) return;
    const stop = new AbortController();
    const job: Job = { id, stop, promise: Promise.resolve() };
    running = job;
    const watch = setInterval(() => stopsWhatRuns(d.waits()) && stop.abort(), d.watchMs ?? WATCH_MS);
    watch.unref?.();
    if (!d.order && asked.includes(id)) d.holdGear?.(true);
    job.promise = one(
      id,
      paint,
      game,
      stop,
      (done, total) => {
        job.done = done;
        job.total = total;
        tell(id);
      },
      (files, dir) => {
        job.files = files;
        job.dir = dir;
        tell(id);
      },
    ).then(
      () => {
        const said = gaveUp();
        stops = 0;
        wait.clear();
        if (said) d.stopped?.();
      },
      async (e: Error) => {
        // stopped by us or by the game starting: it stays wanted
        if (stop.signal.aborted) return void d.held?.();
        // the game or a patch is a reason to wait, never a crash of the helper
        if (gameRuns(e.message) || forPatch(e.message)) {
          heldUntil = now() + GAME_HOLD_MS;
          heldFor = gameRuns(e.message) ? 'game' : 'update';
          return void d.held?.();
        }
        // neither says anything about the station: it stays wanted, and after three in a row the page says so
        const pc = inTheWay(e.message);
        if (pc || /helper (stopped|ended)/.test(e.message)) {
          d.warn(`station ${id} will be tried again: ${e.message}`);
          const said = gaveUp();
          if (pc) wait.hit();
          else stops++;
          if (!said && gaveUp()) d.stopped?.();
          return;
        }
        d.warn(`station ${id} not built: ${e.message}`);
        const stamp = stampOf(game, paint.stations.get(id)!.sum);
        index.failed[id] = /needs a newer app/.test(e.message) ? `${stamp}|${d.version}` : stamp;
        await save();
      },
    ).finally(() => {
      clearInterval(watch);
      running = null;
      d.holdGear?.(false);
      tell(id);
      if (!disposed) void look();
    });
    tell(id);
  }

  return {
    async station(id) {
      const paint = await d.paint();
      if (!paint?.stations.has(id)) return { id, state: 'unavailable' };
      const i = asked.indexOf(id);
      if (i >= 0) asked.splice(i, 1);
      asked.unshift(id);
      await look();
      return stateOf(id);
    },
    async file(name) {
      if (typeof name !== 'string' || !FILE.test(name)) return null;
      await loaded;
      const has = (files?: Listed) => Object.values(files ?? {}).some((f) => f.file === name);
      const id = Object.keys(index.built).find((key) => has(index.built[key].files));
      if (id) return fs.readFile(path.join(d.root, id, name)).catch(() => null);
      return running?.dir && has(running.files) ? fs.readFile(path.join(running.dir, name)).catch(() => null) : null;
    },
    rank: () => (running && d.order ? rankOf(running.id) : waiting),
    tick: () => void look(),
    gaveUp,
    retry() {
      stops = 0;
      wait.clear();
      heldUntil = 0;
      void look();
    },
    async waiting() {
      const why = d.waits() ?? (now() < heldUntil ? heldFor : null);
      if (!why || !d.everything) return null;
      const { done, total } = await this.progress();
      return done < total ? why : null;
    },
    async progress() {
      await loaded;
      const paint = await d.paint();
      const game = await d.game();
      const ids = [...(paint?.stations.keys() ?? [])].filter((id) => !paint!.off(id));
      const done = ids.filter((id) => game && (current(index.built[id], game, paint!.stations.get(id)!.sum) || gaveUpOn(id, game, paint!.stations.get(id)!.sum))).length;
      return { done, total: ids.length, current: running?.id ?? '' };
    },
    async dispose() {
      disposed = true;
      running?.stop.abort();
      await running?.promise;
      await rest();
    },
  };
}
