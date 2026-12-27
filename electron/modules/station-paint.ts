/**
 * Our paint files for stations, fetched from the website as one bundle ({v: 1, files: {"<name>.json": …}}) and laid
 * out as the folder the painter reads. They hold our own choices only (colours, what to leave out): no shapes and no
 * pictures of the game. The last good bundle is kept for a start without a connection.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** A bundle larger than this is not ours. */
const MAX_BYTES = 2_000_000;
const NAME = /^[a-z0-9-]{1,60}\.json$/;
/** Building types are named as the game names them. */
const PLANET_NAME = /^[a-z0-9_-]{1,80}\.json$/;
const CONTAINER = /^[a-z0-9_-]{1,80}\.socpak$/i;

/** What the approved build of a station came to (the paint file's `expect`); a build far from it does not count. */
export const EXPECTED = ['parts', 'near', 'mid', 'far', 'covered', 'radius'] as const;
export type Expected = Partial<Record<(typeof EXPECTED)[number], number>>;

/** `lamps`: the paint file's `gameLamps`, the game's own lamps are read for it. */
export type PaintSource = { container: string; outside?: string; hull?: string; reach?: number; rockPictures?: boolean; lamps?: boolean };
/** A planet whose far view is built: where its maps are and what colours it. */
export type Planet = {
  system: string;
  body: string;
  /** `far` (when absent) is the planet from afar, `tiles` its painted buildings. */
  part?: 'far' | 'tiles';
  recipe: Record<string, unknown>;
  expect?: { land?: number; cloud?: number; types?: number; sites?: number; placements?: number };
  /** `tiles`: the colours of a settlement's far model, the same list as the planet's own. */
  modelColors?: number[][];
};
export type Paint = {
  /** What VOIDLOG_PAINT names for the painter. */
  dir: string;
  /** By station id: what to read from the game, and the sum of the paint it is painted with. */
  stations: Map<string, { source?: PaintSource; planet?: Planet; sum: string; nearMin?: number; expect?: Expected }>;
  /** Stations the site has switched off: nothing is built for them. */
  off: (id: string) => boolean;
};

/** `off`: the site's switch against building, for everything or for stations by id. */
/** `planets`: by id; app versions that don't know it leave it alone. */
type Bundle = {
  v: 1;
  off?: boolean | string[];
  files: Record<string, Record<string, unknown>>;
  planets?: Record<string, unknown>;
  /** The paint files of the buildings of settlement planets, one per building type and family. */
  planetPaint?: Record<string, Record<string, unknown>>;
};

const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** A station this app can build: an orbital station with one container. Cities need a reader of their own. */
export function sourceOf(paint: Record<string, unknown>): PaintSource | null {
  // `bakedSource`: a station with a baked rock. Apps before 0.5.0 see no source in it and leave it alone, instead of
  // reading the game for minutes and then finding they cannot paint it.
  const source = (paint.bakedSource ?? paint.source) as PaintSource | undefined;
  if (!source || typeof source.container !== 'string' || !CONTAINER.test(source.container)) return null;
  const { outside, hull, reach } = source;
  const out: PaintSource = { container: source.container };
  // a station with a baked rock needs the rock's own colour and normal pictures out of the game too
  if (source.rockPictures === true) out.rockPictures = true;
  if (paint.gameLamps === true) out.lamps = true;
  if (hull !== undefined) {
    if (typeof hull !== 'string' || !CONTAINER.test(hull)) return null;
    out.hull = hull;
  }
  if (reach !== undefined) {
    if (typeof reach !== 'number' || !(reach > 0)) return null;
    out.reach = reach;
  }
  if (outside !== undefined) {
    if (typeof outside !== 'string' || outside.length > 200) return null;
    try {
      new RegExp(outside);
    } catch {
      return null;
    }
    out.outside = outside;
  }
  return out;
}

const ID = /^[a-z0-9-]{1,60}$/;
const FOLDER = /^[a-z0-9_]{1,40}$/;

/** A planet this app can build, or null: the two names become part of a path in the game archive. */
export function planetOf(value: unknown): Planet | null {
  const p = value as Partial<Planet> | null;
  if (!p || typeof p.system !== 'string' || typeof p.body !== 'string' || !FOLDER.test(p.system) || !FOLDER.test(p.body)) return null;
  if (p.part === 'tiles') return { system: p.system, body: p.body, part: 'tiles', recipe: {}, expect: p.expect, modelColors: p.modelColors };
  if (p.part !== undefined && p.part !== 'far') return null;
  if (!p.recipe || typeof p.recipe !== 'object') return null;
  return { system: p.system, body: p.body, recipe: p.recipe, expect: p.expect };
}

/** Only the numbers it knows, and only real ones. */
function expectedOf(value: unknown): Expected | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const all = value as Record<string, unknown>;
  return Object.fromEntries(EXPECTED.filter((key) => typeof all[key] === 'number' && (all[key] as number) > 0).map((key) => [key, all[key]]));
}

export function readBundle(text: string): Bundle | null {
  if (text.length > MAX_BYTES) return null;
  try {
    const bundle = JSON.parse(text) as Bundle;
    if (bundle?.v !== 1 || !bundle.files || typeof bundle.files !== 'object') return null;
    // a name is a file name of ours and nothing else: it is written to disk
    if (!Object.entries(bundle.files).every(([name, file]) => NAME.test(name) && !!file && typeof file === 'object')) return null;
    if (!Object.entries(bundle.planetPaint ?? {}).every(([name, file]) => PLANET_NAME.test(name) && !!file && typeof file === 'object')) return null;
    // a switch that cannot be understood counts as off
    const { off } = bundle;
    if (off !== undefined && typeof off !== 'boolean' && !Array.isArray(off)) bundle.off = true;
    return bundle;
  } catch {
    return null;
  }
}

async function layOut(bundle: Bundle, folder: string): Promise<Paint> {
  const dir = path.join(folder, sum(bundle));
  const data = path.join(dir, 'data', 'paint');
  await fs.mkdir(data, { recursive: true });
  for (const [name, file] of Object.entries(bundle.files)) await fs.writeFile(path.join(data, name), JSON.stringify(file));
  const planetData = path.join(dir, 'data', 'planet-paint');
  await fs.mkdir(planetData, { recursive: true });
  for (const [name, file] of Object.entries(bundle.planetPaint ?? {})) await fs.writeFile(path.join(planetData, name), JSON.stringify(file));
  const stations: Paint['stations'] = new Map();
  for (const [name, file] of Object.entries(bundle.files)) {
    const source = sourceOf(file);
    const family = bundle.files[`family-${String(file.family)}.json`];
    if (source && family) stations.set(name.slice(0, -5), { source, nearMin: typeof file.nearMin === 'number' ? file.nearMin : undefined, sum: sum([file, family]), expect: expectedOf(file.expect) });
  }
  for (const [id, value] of Object.entries(bundle.planets ?? {})) {
    const planet = planetOf(value);
    // the buildings are painted again when one of their paint files changes
    if (planet && ID.test(id) && !stations.has(id)) stations.set(id, { planet, sum: sum(planet.part === 'tiles' ? [value, bundle.planetPaint] : value) });
  }
  const { off } = bundle;
  return { dir, stations, off: (id) => (Array.isArray(off) ? off.includes(id) : off === true) };
}

/** `fetchText` answers with the bundle's text, or throws; the kept one is used then. null when there is neither. */
export async function loadPaint(folder: string, fetchText: () => Promise<string>, warn: (message: string) => void): Promise<Paint | null> {
  const kept = path.join(folder, 'paint.json');
  let bundle: Bundle | null = null;
  try {
    const text = await fetchText();
    bundle = readBundle(text);
    if (bundle) {
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(`${kept}.tmp`, text);
      await fs.rename(`${kept}.tmp`, kept);
    } else warn('the paint files from the server cannot be read');
  } catch (e) {
    warn(`the paint files could not be fetched: ${(e as Error).message}`);
  }
  bundle ??= readBundle(await fs.readFile(kept, 'utf8').catch(() => ''));
  return bundle && layOut(bundle, folder);
}
