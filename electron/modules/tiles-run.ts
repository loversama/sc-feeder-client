/**
 * The painted buildings of a settlement planet, built on this PC: what every building type needs is read out of the game
 * a few types at a time, those are painted side by side, and `planet-tiles.mjs` puts the files the map loads together. A
 * settlement is listed as soon as all its types are there. A type that is painted is kept, so a build that was stopped
 * goes on where it was.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { startHelper } from '../../helper/local3d/bake/builder.mjs';
import { exportStation } from '../../helper/local3d/bake/station-export.mjs';
import { noRoomToBuild } from '../../shared/local3d';
import { gameRuns, inTheWay } from './local3d-errors';
import type { Settlement } from '../../shared/local3d-order';
import type { Listed, Made } from './station-build';
import type { Planet } from './station-paint';

/** Put up by one when a type painted before would now come out differently. */
const TILES_BUILDER = 1;
const MOST_PAINTERS = 4;
/** The containers inside a tile that are its inside: never seen from the map. */
const OUTSIDE = '^(?!.*_int(_|$))';
/** A settlement that becomes complete is listed at once, but the files are put together no oftener than this. */
const PUT_TOGETHER_MS = 20_000;

type Site = Settlement & { tiles: Array<[string, unknown]> };
type Definition = { family?: string; nearMin?: number; source?: { container?: string } };
type Type = { name: string; container: string; nearMin: number; sum: string };

/**
 * What is read from the game lies on the disk until it is painted, and all types at once are several gigabytes. So they
 * are read in batches: what lies there at once is to stay under `READ_LIMIT`. A batch's size is only known once it is
 * read, so each is sized from what the ones before took, starting small.
 */
export const READ_LIMIT = 700e6;
const READ_AIM = 350e6;
const FIRST_BATCH = 2;
const MOST_TYPES = 16;

const GEAR_LOOK_MS = 500;

/**
 * Gear is built four pieces side by side and takes a lot of memory meanwhile: what is read for the buildings is never
 * read at the same time. Gear begins nothing while the reading waits or runs, so the wait ends with the pieces in work.
 */
export async function afterGear(working: (() => boolean) | undefined, signal: AbortSignal, look = GEAR_LOOK_MS): Promise<void> {
  while (working?.()) {
    signal.throwIfAborted();
    await new Promise((done) => setTimeout(done, look));
  }
}

/** A reading that takes longer than this hangs: it is ended, and gear goes on. */
const READ_MOST_MS = 10 * 60_000;

export type GearTurns = {
  /** The player's or the party's gear, or gear on screen, is still to be built. */
  gearOwed?: () => Promise<boolean>;
  /** True while gear pieces are being built. */
  gearWorking?: () => boolean;
  /** Holds gear back while the game's files are read for the buildings. */
  gearApart?: (on: boolean) => void;
  signal: AbortSignal;
};

/**
 * One reading with the PC to itself as far as gear goes. Gear that is owed is built first, so between two readings it
 * has its turn. The hold ends with the reading however it ends; `late` fires when it takes too long.
 */
export async function readAlone<T>(d: GearTurns, read: (late: AbortSignal) => Promise<T>, most = READ_MOST_MS, look = GEAR_LOOK_MS): Promise<T> {
  for (;;) {
    d.signal.throwIfAborted();
    if (!(await d.gearOwed?.())) break;
    await new Promise((done) => setTimeout(done, look));
  }
  d.gearApart?.(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await afterGear(d.gearWorking, d.signal, look);
    const late = new AbortController();
    const hung = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        late.abort();
        // worded so that the station is tried again
        reject(Error('helper ended: the reading did not finish'));
      }, most);
    });
    return await Promise.race([read(late.signal), hung]);
  } finally {
    clearTimeout(timer);
    d.gearApart?.(false);
  }
}

/** The reading helper and the largest painter together. With less planned they never run at the same time. */
const BOTH_MB = 2600;
export const readsAhead = (memoryMB: number): boolean => memoryMB >= BOTH_MB;

/** A disk with too little left: worded as the system says it, so that the build waits for room and goes on. */
const NO_ROOM = 'no space left to go on with the buildings';

/**
 * `painters` side by side over `names`. No new one is begun on a full disk; what runs may finish. One that throws
 * ends the others (`stopped`); every one has ended before this returns.
 */
export async function sideBySide(names: string[], painters: number, one: (name: string, signal: AbortSignal) => Promise<void>, signal: AbortSignal, short: () => boolean): Promise<void> {
  const queue = [...names];
  const stopped = new AbortController();
  const both = AbortSignal.any([signal, stopped.signal]);
  async function painter(): Promise<void> {
    while (queue.length && !short()) {
      both.throwIfAborted();
      await one(queue.shift()!, both);
    }
  }
  const ends = await Promise.allSettled(
    Array.from({ length: painters }, () =>
      painter().catch((e: unknown) => {
        // the first is the reason; the others end because of it
        if (!stopped.signal.aborted) stopped.abort(e);
        throw e;
      }),
    ),
  );
  signal.throwIfAborted();
  if (ends.some((e) => e.status === 'rejected')) throw stopped.signal.reason;
  if (queue.length) throw Error(NO_ROOM);
}

/** The folder under another name without a second copy of its bytes; copied where the disk has no hard links. */
export async function linkTree(from: string, to: string): Promise<void> {
  await fs.mkdir(to, { recursive: true });
  for (const e of await fs.readdir(from, { withFileTypes: true })) {
    const [a, b] = [path.join(from, e.name), path.join(to, e.name)];
    if (e.isDirectory()) await linkTree(a, b);
    else await fs.link(a, b).catch(() => fs.copyFile(a, b));
  }
}

/** How many types to read next, and whether they may be read while the last batch still lies there. */
export function nextBatch(bytes: number, types: number, totalBytes: number, totalTypes: number): { types: number; ahead: boolean } {
  if (!totalBytes) return { types: FIRST_BATCH, ahead: false };
  // the heavier of the last batch and of all so far
  const each = Math.max(bytes / Math.max(types, 1), totalBytes / Math.max(totalTypes, 1));
  const next = Math.min(MOST_TYPES, Math.max(1, Math.floor(READ_AIM / each)));
  return { types: next, ahead: bytes + next * each <= READ_LIMIT };
}

async function bytesIn(dir: string): Promise<number> {
  let sum = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const at = path.join(dir, e.name);
    sum += e.isDirectory() ? await bytesIn(at) : ((await fs.stat(at).catch(() => null))?.size ?? 0);
  }
  return sum;
}

export const typeOf = (container: string) => container.toLowerCase().replace(/^tile_ht_a_/, '');

/** Where the places of a planet's settlements are written: one `{id, tiles: [[container, matrix]]}` file each. */
export const sitesDir = (keep: string, body: string) => path.join(keep, 'planet', body, 'sites');

/** Beside them: the settlements the recipe names that the game's list does not have, by their names. */
export const MISSING = 'missing.json';

export async function readMissing(dir: string): Promise<string[]> {
  return JSON.parse(await fs.readFile(path.join(dir, MISSING), 'utf8').catch(() => '[]')) as string[];
}

export async function readSites(dir: string): Promise<Site[]> {
  const names = (await fs.readdir(dir).catch(() => [])).filter((n) => /^[0-9]{1,9}\.json$/.test(n)).sort();
  return Promise.all(names.map(async (n) => JSON.parse(await fs.readFile(path.join(dir, n), 'utf8')) as Site));
}

/**
 * Why the places are not the planet's, or null: the numbers have to be exactly those of the entry. With `missing` ones
 * left out by name, the others have to be all there, and their types and placements no more than those of all.
 */
export function unlikeSites(sites: Site[], expect?: Planet['expect'], missing = 0): string | null {
  const got = {
    types: new Set(sites.flatMap((s) => s.tiles.map(([name]) => typeOf(name)))).size,
    sites: sites.length,
    placements: sites.reduce((sum, s) => sum + s.tiles.length, 0),
  };
  for (const key of ['types', 'sites', 'placements'] as const) {
    const want = expect?.[key];
    if (want === undefined) continue;
    const exact = !missing || key === 'sites';
    const most = key === 'sites' ? want - missing : want;
    if (exact ? got[key] !== most : got[key] > most) return `${got[key]} ${key}, expected ${most}`;
  }
  return got.placements ? null : 'no buildings are placed anywhere';
}

/** Why a painted type does not count, or null. Without its materials it comes out in one pale colour, with no error. */
export function unlikeType(report: { gameFiles?: number; triangles?: { near?: number; mid?: number; far?: number } }): string | null {
  if (!report.gameFiles) return 'no material was read for it';
  for (const level of ['near', 'mid', 'far'] as const) if (!report.triangles?.[level]) return `nothing drawn at ${level}`;
  return null;
}

/** The sites whose every type is painted, or has nothing to draw. */
export function complete(sites: Site[], done: ReadonlySet<string>): string[] {
  return sites.filter((s) => s.tiles.every(([name]) => done.has(typeOf(name)))).map((s) => String(s.id));
}

/**
 * The settlements named in `first` (the ones needed, the most wanted first), then the ones with the fewest types, so
 * that whole settlements appear early.
 */
export function paintOrder(sites: Site[], pending: ReadonlySet<string>, first: string[] = []): string[] {
  const order: string[] = [];
  const left = new Set(pending);
  const needs = (s: Site) => new Set(s.tiles.map(([n]) => typeOf(n)).filter((t) => left.has(t)));
  while (left.size) {
    const wanted = first.flatMap((id) => sites.filter((s) => String(s.id) === id)).map(needs).find((n) => n.size);
    const next = wanted ?? sites.map(needs).filter((n) => n.size).sort((a, b) => a.size - b.size)[0] ?? left;
    for (const type of [...next]) {
      order.push(type);
      left.delete(type);
    }
  }
  return order;
}

const sum = (...parts: string[]) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);

function lower(pid: number | undefined): void {
  // the helper lowers itself on Windows; elsewhere it is done for it
  if (process.platform === 'win32' || !pid) return;
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_LOW);
  } catch {
    // already gone
  }
}

/** How many paint at once and with how many threads each, by the helper's own look at this PC. */
function painting(program: string): Promise<{ painters: number; threads: number; memoryMB: number }> {
  return new Promise((resolve) => {
    execFile(program, ['plan'], { windowsHide: true }, (error, out) => {
      let plan: { painters?: number; threads?: number; memoryMB?: number } = {};
      try {
        if (!error) plan = JSON.parse(out.trim()) as typeof plan;
      } catch {
        // one painter then
      }
      const painters = Math.max(1, Math.min(MOST_PAINTERS, plan.painters ?? 1));
      resolve({ painters, threads: Math.max(1, Math.floor((plan.threads ?? 4) / painters)), memoryMB: plan.memoryMB ?? 0 });
    });
  });
}

/** The painter's exit code when it saw the game itself. */
const GAME_SEEN = 10;

export function paintType(program: string, args: string[], signal: AbortSignal): Promise<void> {
  // as the reading helper: VOIDLOG_STOP_FOR names a stand-in for the game in tests
  const extra = process.env.VOIDLOG_STOP_FOR ? ['--also-stop-for', process.env.VOIDLOG_STOP_FOR] : [];
  return new Promise((resolve, reject) => {
    const child = spawn(program, ['paint', ...args, ...extra], { stdio: ['ignore', 'pipe', 'pipe'], signal, windowsHide: true });
    lower(child.pid);
    let said = '';
    const keep = (b: Buffer) => (said = (said + b.toString()).slice(-2000));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('close', (status) => (status === 0 ? resolve() : status === GAME_SEEN ? reject(Error('helper stopped: game running')) : reject(Error(`the painter ended with ${status}: ${said.split('\n').find((l) => l.includes('"event":"error"')) ?? said.trim().split('\n').pop()}`))));
  });
}

function putTogether(script: string, args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(script, { argv: args, stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 768 } });
    let said = '';
    worker.stdout.on('data', () => undefined);
    worker.stderr.on('data', (b: Buffer) => (said = (said + b.toString()).slice(-2000)));
    const stop = () => void worker.terminate();
    signal.addEventListener('abort', stop);
    worker.on('error', reject);
    worker.on('exit', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(signal.reason as Error);
      else if (code === 0) resolve();
      else reject(Error(`the files could not be put together: ${said.trim().split('\n').pop()}`));
    });
  });
}

export async function buildTiles(d: {
  id: string;
  planet: Planet;
  program: string;
  archive: string;
  /** `planet-tiles.mjs` as built with the app. */
  script: string;
  /** The folder of the planet's paint files. */
  paint: string;
  /** Kept over restarts: the places, and what is painted. */
  keep: string;
  out: string;
  signal: AbortSignal;
  gearOwed?: GearTurns['gearOwed'];
  /** True while gear pieces are being built. */
  gearWorking?: () => boolean;
  /** Holds gear back while the game's files are read for the buildings. */
  gearApart?: (on: boolean) => void;
  /** Bytes free on the disk the buildings are built on. */
  freeDisk?: () => number;
  /** Settlements needed first (their site numbers), the most wanted first. */
  first?: string[];
  step: (done: number, total: number) => void;
  /** The files there are so far; they are in `out`. */
  part?: (files: Listed) => void;
  warn?: (message: string) => void;
}): Promise<Made> {
  const warn = d.warn ?? ((m: string) => console.warn(`[planet] ${m}`));
  const began = Date.now();
  const sites = await readSites(sitesDir(d.keep, d.planet.body));
  const wrong = unlikeSites(sites, d.planet.expect, (await readMissing(sitesDir(d.keep, d.planet.body))).length);
  if (wrong) throw Error(wrong);

  const root = path.join(d.keep, 'planet', d.planet.body, 'tiles-cache');
  const [read, painted, painting_, placed, together, jobs] = ['read', 'painted', 'painting', 'placements', 'together', 'sites'].map((n) => path.join(root, n));
  for (const dir of [read, painting_, together, jobs]) await fs.rm(dir, { recursive: true, force: true });
  for (const dir of [painted, painting_, placed, together, jobs, d.out]) await fs.mkdir(dir, { recursive: true });
  for (const site of sites) await fs.writeFile(path.join(jobs, `${site.id}.json`), JSON.stringify(site));

  // a type painted from other game files is painted again
  const archive = await fs.stat(d.archive);
  const game = `${archive.size}:${Math.round(archive.mtimeMs)}`;
  // what every kept type was made from, over all the runs on these game files
  const readsFile = path.join(root, 'reads.json');
  const before = JSON.parse(await fs.readFile(readsFile, 'utf8').catch(() => '{}')) as { game?: string; reads?: Made['reads'] };
  const taken = new Map(before.game === game ? before.reads : []);

  const failed: Record<string, string> = {};
  /** Painted, or nothing to draw. */
  const done = new Set<string>();
  const pending = new Map<string, Type>();
  const names = new Map(sites.flatMap((s) => s.tiles.map(([name]) => [typeOf(name), name.toLowerCase()] as const)));
  for (const [name] of [...names].sort()) {
    try {
      const text = await fs.readFile(path.join(d.paint, `${name}.json`), 'utf8');
      const def = JSON.parse(text) as Definition;
      const family = await fs.readFile(path.join(d.paint, `family-${def.family}.json`), 'utf8');
      const nearMin = def.nearMin ?? (JSON.parse(family) as Definition).nearMin;
      const container = def.source?.container;
      if (!container) throw Error('its paint file names no container');
      if (typeof nearMin !== 'number') throw Error('its paint file gives no nearMin');
      const type = { name, container, nearMin, sum: sum(String(TILES_BUILDER), game, text, family) };
      const kept = JSON.parse(await fs.readFile(path.join(painted, name, 'done.json'), 'utf8').catch(() => '{}')) as { sum?: string; empty?: boolean };
      if (kept.sum === type.sum) done.add(name);
      else pending.set(name, type);
    } catch (e) {
      failed[name] = (e as Error).message;
    }
  }

  // ---- painting, and the files of what is complete
  const files: Listed & Record<string, { sha256?: string }> = {};
  let listed = '';
  let listedAt = 0;
  async function publish(): Promise<void> {
    const ids = complete(sites, done);
    if (!ids.length || ids.join() === listed) return;
    const sites_ = ids.join();
    // only what has something in it: the script reads every folder as a painted type
    const folder = path.join(together, 'types');
    const out = path.join(together, 'out');
    await fs.rm(together, { recursive: true, force: true });
    await fs.mkdir(folder, { recursive: true });
    for (const name of done) {
      if (await fs.stat(path.join(painted, name, 'publish.json')).catch(() => null)) await linkTree(path.join(painted, name), path.join(folder, name));
    }
    const args = [folder, d.paint, placed, jobs, out, '--partial', '--sites', sites_];
    const colours = (d.planet as { modelColors?: unknown }).modelColors;
    if (Array.isArray(colours)) {
      const planet = path.join(together, 'planet.json');
      await fs.writeFile(planet, JSON.stringify({ modelColors: colours }));
      args.push('--planet', planet);
    }
    await putTogether(d.script, args, d.signal);
    for (const key of (await fs.readdir(out)).sort()) {
      const data = await fs.readFile(path.join(out, key));
      const sha256 = createHash('sha256').update(data).digest('hex');
      const file = `${d.id}.${key}.${sha256.slice(0, 12)}${path.extname(key)}`;
      await fs.writeFile(path.join(d.out, file), data);
      files[key] = { file, bytes: data.length, sha256 };
    }
    if (!listed) console.log(`[planet] ${d.id}: first settlement after ${Math.round((Date.now() - began) / 1000)} s`);
    listed = sites_;
    listedAt = Date.now();
    d.part?.({ ...files });
  }

  const { painters, threads, memoryMB } = await painting(d.program);
  const short = () => !!d.freeDisk && noRoomToBuild(d.freeDisk());
  // settlements with the fewest types missing first, so that each batch completes some
  const order = paintOrder(sites, new Set(pending.keys()), d.first);
  const nearMin = Math.min(...[...pending.values()].map((t) => t.nearMin));
  let handled = 0;
  let readMs = 0;
  const step = () => d.step(Math.floor((95 * handled) / Math.max(order.length, 1)), 100);

  type Batch = { dir: string; types: Type[]; placements: Map<string, string>; bytes: number };
  /** One batch, read from the game into its own folder: what of it there is to paint, by name, with its placements. */
  const readBatch = (types: Type[], dir: string): Promise<Batch> => readAlone(d, (late) => readApart(types, dir, late));
  async function readApart(types: Type[], dir: string, late: AbortSignal): Promise<Batch> {
    if (short()) throw Error(NO_ROOM);
    const began = Date.now();
    const placements = new Map<string, string>();
    const helperDir = path.join(dir, 'helper');
    const cache = path.join(dir, 'cache');
    await fs.mkdir(dir, { recursive: true });
    const helper = startHelper(helperDir, { program: d.program, archive: d.archive });
    const stop = () => void helper.abort();
    d.signal.addEventListener('abort', stop);
    late.addEventListener('abort', stop);
    try {
      await helper.started;
      d.signal.throwIfAborted();
      const out = await exportStation({
        helper,
        helperDir,
        cache,
        shared: {},
        source: { containers: types.map((t) => t.container), outside: OUTSIDE },
        nearMin,
        raw: true,
        levels: [],
      });
      for (const [name, value] of out.reads ?? []) taken.set(name, value);
      // written before the first type is kept: a build stopped while painting still knows it
      await fs.writeFile(readsFile, JSON.stringify({ game, reads: [...taken] }));
      for (const [kind, list] of Object.entries(out.failed)) warn(`${d.id}: ${list.length} ${kind} could not be read, first ${list[0]}`);
      for (const type of types) {
        const own = out.containers?.[type.container];
        if (!own) failed[type.name] = 'its container could not be read';
        else if (!own.rows) {
          // a tile with nothing in the game files: there is nothing to draw
          await fs.mkdir(path.join(painted, type.name), { recursive: true });
          await fs.writeFile(path.join(painted, type.name, 'done.json'), JSON.stringify({ sum: type.sum, empty: true }));
          done.add(type.name);
        } else placements.set(type.name, own.placements);
      }
    } finally {
      d.signal.removeEventListener('abort', stop);
      // its memory is wanted for the painters
      await helper.abort();
    }
    d.signal.throwIfAborted();
    readMs += Date.now() - began;
    return { dir, types, placements, bytes: await bytesIn(dir) };
  }

  let publishing = Promise.resolve();
  let publishFailed: Error | null = null;
  const later = () => {
    publishing = publishing.then(publish).catch((e: Error) => void (publishFailed = e));
  };
  async function paintBatch({ dir, placements }: Batch): Promise<void> {
    async function one(name: string, signal: AbortSignal): Promise<void> {
      const type = pending.get(name)!;
      const out = path.join(painting_, name);
      try {
        await fs.copyFile(placements.get(name)!, path.join(placed, `${name}.json`));
        await paintType(d.program, [d.paint, name, placements.get(name)!, path.join(dir, 'cache'), out, String(threads)], signal);
        const report = JSON.parse(await fs.readFile(path.join(out, 'report.json'), 'utf8')) as Parameters<typeof unlikeType>[0] & { nothing?: boolean };
        const why = report.nothing ? null : unlikeType(report);
        if (why) throw Error(why);
        await fs.writeFile(path.join(out, 'done.json'), JSON.stringify({ sum: type.sum, ...(report.nothing && { empty: true }) }));
        await fs.rm(path.join(painted, name), { recursive: true, force: true });
        await fs.rename(out, path.join(painted, name));
        done.add(name);
        if (Date.now() - listedAt > PUT_TOGETHER_MS) later();
      } catch (e) {
        // the game, a full disk or a blocked file says nothing about the type: the whole build waits
        const { message } = e as Error;
        if (signal.aborted || gameRuns(message) || inTheWay(message)) throw e;
        failed[name] = message;
      }
      handled++;
      step();
    }
    await sideBySide([...placements.keys()], painters, one, d.signal, short);
  }

  // what an earlier run painted can be shown at once
  later();
  // read and painted in batches; the next is read while one is painted if both fit under the limit
  let at = 0;
  let batches = 0;
  let size = nextBatch(0, 0, 0, 0);
  let totalBytes = 0;
  let totalTypes = 0;
  let peak = 0;
  const take = (count: number) => {
    const types = order.slice(at, at + count).map((name) => pending.get(name)!);
    at += types.length;
    return types;
  };
  const begin = () => readBatch(take(size.types), path.join(read, String(batches++)));
  let ahead: Promise<Batch> | null = null;
  try {
    while (ahead || at < order.length) {
      const batch: Batch = await (ahead ?? begin());
      ahead = null;
      totalBytes += batch.bytes;
      totalTypes += batch.types.length;
      peak = Math.max(peak, batch.bytes);
      size = nextBatch(batch.bytes, batch.types.length, totalBytes, totalTypes);
      if (size.ahead && readsAhead(memoryMB) && at < order.length) {
        ahead = begin().then((b) => ((peak = Math.max(peak, batch.bytes + b.bytes)), b));
        // awaited in the next round; a failure must not count as unhandled until then
        ahead.catch(() => undefined);
      }
      handled += batch.types.length - batch.placements.size;
      await paintBatch(batch);
      await publishing;
      await fs.rm(batch.dir, { recursive: true, force: true });
    }
  } finally {
    // nothing is taken away while a read or a putting together still runs
    await (ahead as Promise<Batch> | null)?.catch(() => undefined);
    await publishing;
    await fs.rm(read, { recursive: true, force: true });
  }
  if (batches) console.log(`[planet] ${d.id}: read in ${batches} batches, ${Math.round(readMs / 1000)} s of reading, ${Math.round(totalBytes / 1e6)} MB in all, at most ${Math.round(peak / 1e6)} MB at once`);
  d.signal.throwIfAborted();

  for (const [name, why] of Object.entries(failed)) warn(`${d.id}: ${name} is not painted: ${why}`);
  await publish();
  if (publishFailed && !Object.keys(files).length) throw publishFailed;
  if (!Object.keys(files).length) throw Error(`no settlement is complete: ${Object.keys(failed).length} types failed`);
  console.log(`[planet] ${d.id}: ${done.size} types, ${complete(sites, done).length} of ${sites.length} settlements, ${Math.round((Date.now() - began) / 1000)} s`);
  // files of earlier, shorter lists
  const kept = new Set(Object.values(files).map((f) => f.file));
  for (const name of await fs.readdir(d.out)) if (!kept.has(name)) await fs.rm(path.join(d.out, name), { force: true });
  // what was read is large and only needed for painting
  for (const dir of [painting_, together]) await fs.rm(dir, { recursive: true, force: true });
  // the painted types are only needed to put the files together again. A type that failed in reading or painting may
  // work another time (those are in `pending`, a fault of a paint file is not): then what is painted stays.
  if (!Object.keys(failed).some((name) => pending.has(name))) {
    for (const dir of [painted, placed, jobs]) await fs.rm(dir, { recursive: true, force: true });
  }
  return { files, reads: [...taken] };
}
