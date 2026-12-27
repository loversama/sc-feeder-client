/** The programs behind one station: the helper reads it out of the game archive, then the helper paints it. */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startHelper } from '../../helper/local3d/bake/builder.mjs';
import { exportStation } from '../../helper/local3d/bake/station-export.mjs';
import { buildPlanet } from './planet-run';
import { settlementOrder, type Situation } from '../../shared/local3d-order';
import { buildTiles, readSites, sitesDir } from './tiles-run';
import type { Listed, StationRunner } from './station-build';
import { EXPECTED, type Expected } from './station-paint';

// the helper works it out from this PC's cores and free memory
const THREADS = 'auto';
/** About as long as painting takes. */
const CREEP_MS = 20_000;
/** After so many stations one reading is closed and begun anew: what it keeps grows with every one. */
const MAX_SHARED = 12;
/**
 * Holding more than this between two stations, the helper is begun anew: with a painter on top (at most about 0.7 GB
 * for a station) all of it has to stay under 2 GB. With the game archive open and nothing read it holds about 800 MB,
 * and 830 to 1050 MB after each of thirteen stations: a smaller number would begin anew before every one, and read
 * again what the stations share.
 */
export const KEEP_MB = 1200;

/** What the helper holds in memory, in MB: it says so itself, no other program is asked. */
export async function helperMB(helper: Pick<ReturnType<typeof startHelper>, 'send'>): Promise<number> {
  const [answer] = await helper.send(['memory']);
  return answer.ok ? Number(answer.data) || 0 : 0;
}

/** Less of the top picture than this is nothing to look at (a long thin station covers a few percent). */
const MIN_COVERED = 0.005;
/** How far a build may be from the approved one, in every number the paint file gives. */
const LEAST = 0.8;
const MOST = 1.3;

type Report = { parts?: number; radius?: number; covered?: number; triangles?: { near?: number; mid?: number; far?: number } };

/**
 * Why what was built is not the station, or null. Nobody looks at a player's build: it has to have something at every
 * distance, and be about what was approved (`expect`, the paint file's numbers). A game patch that moves or renames
 * parts shows up here too.
 */
export function unlike(report: Report, expect?: Expected): string | null {
  const is = { ...report.triangles, parts: report.parts, radius: report.radius, covered: report.covered };
  for (const level of ['near', 'mid', 'far'] as const) if (!((is[level] ?? 0) > 0)) return `nothing drawn at ${level}`;
  if (is.covered !== undefined && is.covered < MIN_COVERED) return 'the picture is almost empty';
  for (const key of EXPECTED) {
    const approved = expect?.[key];
    if (approved === undefined) continue;
    const got = is[key];
    if (got === undefined || got < approved * LEAST || got > approved * MOST) return `${key} is ${got ?? 'unknown'}, approved ${approved}`;
  }
  return null;
}

/** How far the painter says it is (0 to 1), or null for every other line. */
export function stepShare(line: string): number | null {
  if (!line.startsWith('{"event":"step"')) return null;
  try {
    const { done, total } = JSON.parse(line) as { done: number; total: number };
    return total > 0 && done >= 0 ? Math.min(done / total, 1) : null;
  } catch {
    return null;
  }
}

/** Ends with the helper's painter; its last line is the report. */
function paintWith(program: string, args: string[], signal: AbortSignal, step: (share: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, ['paint', ...args], { stdio: ['ignore', 'pipe', 'pipe'], signal, windowsHide: true });
    // the helper lowers itself on Windows; elsewhere it is done for it
    if (process.platform !== 'win32' && child.pid) {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW);
      } catch {
        // already gone
      }
    }
    let said = '';
    const keep = (b: Buffer) => (said = (said + b.toString()).slice(-2000));
    child.stdout.on('data', keep);
    // `{"event":"step","done":2,"total":7}`, one line each, from a painter that says how far it is
    let line = '';
    // why the painter gave up, which it says as an event of its own
    let why = '';
    child.stdout.on('data', (b: Buffer) => {
      const lines = (line + b.toString()).split('\n');
      line = lines.pop() ?? '';
      for (const said of lines) {
        const share = stepShare(said);
        if (share !== null) step(share);
        else if (said.includes('"event":"error"')) why = said;
      }
    });
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('close', (status) => (status === 0 ? resolve() : reject(Error(`the painter ended with ${status}: ${why || said.trim().split('\n').pop()}`))));
  });
}

export function stationRunner(d: {
  program: () => string;
  archive: () => string;
  /** Scratch space, emptied when a run of stations ends. */
  work: string;
  /** Kept over restarts: the places of a planet's settlements, and the building types painted so far. */
  keep: string;
  /** True while gear pieces are being built. */
  gearWorking?: () => boolean;
  gearApart?: (on: boolean) => void;
  gearOwed?: () => Promise<boolean>;
  /** Bytes free on the disk the stations are built on. */
  freeDisk?: () => number;
  /** `planet-tiles.mjs` as built with the app. */
  tiles: string;
  /** What is known of where the player and their party are: which settlements are painted first. */
  situation?: () => Situation;
}): StationRunner {
  /** One helper and one folder for the stations built one after another: what they share is read once. */
  type Reading = {
    helper: ReturnType<typeof startHelper>;
    dir: string;
    cache: string;
    shared: Record<string, unknown>;
    stations: number;
  };
  let open: Reading | null = null;

  async function close(): Promise<void> {
    const was = open;
    open = null;
    await was?.helper.abort();
    await fs.rm(d.work, { recursive: true, force: true });
  }

  async function reading(signal: AbortSignal): Promise<Reading> {
    if (open && open.stations < MAX_SHARED && (await helperMB(open.helper)) <= KEEP_MB) return open;
    await close();
    await fs.mkdir(d.work, { recursive: true });
    signal.throwIfAborted();
    const dir = path.join(d.work, 'helper');
    const helper = startHelper(dir, { program: d.program(), archive: d.archive() });
    open = { helper, dir, cache: path.join(d.work, 'cache'), shared: {}, stations: 0 };
    return open;
  }

  /** Runs `use` with the helper; when it fails or is stopped, everything is closed and the next one begins anew. */
  async function withReading<T>(signal: AbortSignal, use: (at: Reading) => Promise<T>): Promise<T> {
    const stop = () => void open?.helper.abort();
    signal.addEventListener('abort', stop);
    try {
      const at = await reading(signal);
      await at.helper.started;
      signal.throwIfAborted();
      return await use(at);
    } catch (e) {
      await close();
      throw e;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  return {
    close,
    // the buildings wait for the places they stand in, which another build writes
    async ready(id, paint) {
      const planet = paint.stations.get(id)?.planet;
      return planet?.part !== 'tiles' || (await readSites(sitesDir(d.keep, planet.body))).length > 0;
    },
    async same(reads, signal) {
      return withReading(signal, async ({ helper }) => {
        const [sums] = await helper.send([['sums', ...reads.map(([name]) => name)].join('\t')]);
        const now = sums.data as unknown[] | undefined;
        return !!sums.ok && !!now && reads.every(([, sum], i) => now[i] === sum);
      });
    },
    async build(id, paint, out, signal, step, part) {
      const entry = paint.stations.get(id)!;
      if (entry.planet?.part === 'tiles') {
        // it reads with a helper of its own, and wants the memory for its painters
        await close();
        const painted = path.join(paint.dir, 'data', 'planet-paint');
        const first = d.situation ? settlementOrder(await readSites(sitesDir(d.keep, entry.planet.body)), d.situation()) : [];
        return buildTiles({ id, planet: entry.planet, program: d.program(), archive: d.archive(), script: d.tiles, paint: painted, keep: d.keep, out, signal, first, step: (done, total) => step(done, total), part, gearWorking: d.gearWorking, gearApart: d.gearApart, gearOwed: d.gearOwed, freeDisk: d.freeDisk });
      }
      return withReading(signal, async (at) => {
        console.log(`[station] ${id}: the helper holds ${await helperMB(at.helper)} MB, ${at.stations} read before`);
        if (entry.planet) {
          step(10, 100);
          return buildPlanet(id, entry.planet, at.helper, at.dir, out, d.keep);
        }
        const made = await exportStation({
          helper: at.helper,
          helperDir: at.dir,
          cache: at.cache,
          shared: at.shared,
          source: entry.source!,
          // parts narrower than this are not painted with their own material: the painter goes by the same number
          nearMin: entry.nearMin,
          raw: true,
          // the pictures are most of the reading
          step: (name, done, total) => step(name === 'meshes' ? 10 : name === 'materials' ? 30 : 30 + Math.round((40 * done) / Math.max(total, 1)), 100),
        });
        if (!made.rows) throw Error('nothing of it is in the game files');
        at.stations++;
        signal.throwIfAborted();
        step(70, 100);
        await fs.mkdir(out, { recursive: true });
        // the bar follows the painter's steps; until the first one it creeps, slower the longer it takes
        const began = Date.now();
        const creep = setInterval(() => step(70 + Math.floor(29 * (1 - Math.exp((began - Date.now()) / CREEP_MS))), 100), 1000);
        try {
          await paintWith(d.program(), [path.join(paint.dir, 'data', 'paint'), id, made.placements, at.cache, out, THREADS], signal, (share) => {
            clearInterval(creep);
            step(70 + Math.floor(29 * share), 100);
          });
        } finally {
          clearInterval(creep);
        }
        const wrong = unlike({ ...(JSON.parse(await fs.readFile(path.join(out, 'report.json'), 'utf8')) as Report), parts: made.rows }, entry.expect);
        if (wrong) throw Error(wrong);
        const published = JSON.parse(await fs.readFile(path.join(out, 'publish.json'), 'utf8')) as { bodies: Record<string, Listed> };
        const files = published.bodies[id];
        if (!files) throw Error('the painter listed no files');
        return { files, reads: made.reads ?? [] };
      });
    },
  };
}
