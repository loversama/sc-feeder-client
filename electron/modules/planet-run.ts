/**
 * A planet's far view built on this PC: the helper makes the files from the maps in the player's own game, coloured by
 * our recipe (the paint bundle's `planets`). It is one unit of the station builder's list, under the same rules.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Listed, Made, Reads } from './station-build';
import type { Planet } from './station-paint';
import { MISSING, sitesDir } from './tiles-run';

/** The files the map's planet engine loads, by the name each is listed under. */
export const PLANET_FILES = { height: 'height.bin', climate: 'climate.bin', depth: 'depth.bin', cover: 'coverage.bin', ecology: 'ecology.json', sites: 'sites.json', terrain: 'terrain.png', weather: 'weather.png', soil: 'soil.png', leaves: 'birch.png', crown: 'crown.png', tree0: 'birch0.json', tree1: 'birch1.json' } as const;

/** What a recipe asks for beyond every planet's files: forests and places need a `radius`, the ground close up `closeUp`. */
export function planetFiles(recipe: Planet['recipe']): [string, string][] {
  const { radius, closeUp } = recipe as { radius?: unknown; closeUp?: unknown };
  const forests = ['cover', 'ecology', 'sites'], near = ['soil', 'leaves', 'crown', 'tree0', 'tree1'];
  return Object.entries(PLANET_FILES).filter(([key]) => (forests.includes(key) ? !!radius : near.includes(key) ? !!closeUp : true));
}

type Line = { ok?: boolean; data?: unknown; error?: unknown };
type Helper = { send(jobs: string[]): Promise<Line[]> };

/** As far from the approved numbers as a station may be. */
const near = (got: number, approved?: number) => approved === undefined || (got >= approved * 0.8 && got <= approved * 1.3);

/** Why what was built is not the planet, or null. */
export function unlikePlanet(report: { land?: number; cloud?: number }, expect?: Planet['expect']): string | null {
  for (const key of ['land', 'cloud'] as const) {
    const got = report[key];
    // none or all of it only where that was approved: a planet without sea is land all over
    const whole = got !== undefined && got === expect?.[key] && (got === 0 || got === 1);
    if (!whole && (got === undefined || !(got > 0 && got < 1))) return `${key} is ${got ?? 'unknown'}`;
    if (!near(got, expect?.[key])) return `${key} is ${got}, approved ${expect![key]}`;
  }
  return null;
}

/**
 * The settlements' own files go where the painter of their buildings looks (`keep`, kept over restarts). All of them or
 * none are there: that painter starts as soon as it finds one. It is told how many are `missing`, so that it does not
 * wait for their numbers.
 */
async function keepSites(from: string, to: string, expected: boolean, missing: string[]): Promise<void> {
  if (!expected) return;
  const next = `${to}.new`;
  await fs.rm(next, { recursive: true, force: true });
  await fs.mkdir(next, { recursive: true });
  // none at all: the helper made no folder, and what is kept from before goes
  await fs.cp(from, next, { recursive: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (missing.length) await fs.writeFile(path.join(next, MISSING), JSON.stringify(missing));
  await fs.rm(to, { recursive: true, force: true });
  await fs.rename(next, to);
}

/** `helperDir`: where the helper writes. The files move to `out`, each named by what is in it. */
export async function buildPlanet(id: string, planet: Planet, helper: Helper, helperDir: string, out: string, keep: string): Promise<Made> {
  const [answer] = await helper.send([['planet-far', planet.system, planet.body, JSON.stringify(planet.recipe)].join('\t')]);
  if (!answer?.ok) throw Error(`the planet could not be made: ${String(answer?.error ?? 'no answer')}`);
  const wrong = unlikePlanet((answer.data ?? {}) as { land?: number; cloud?: number }, planet.expect);
  if (wrong) throw Error(wrong);
  const [read] = await helper.send(['reads']);
  const reads = ((read?.ok && read.data) || []) as Reads;
  await fs.mkdir(out, { recursive: true });
  const files: Listed & Record<string, { sha256?: string }> = {};
  for (const [key, name] of planetFiles(planet.recipe)) {
    const data = await fs.readFile(path.join(helperDir, 'planet', planet.body, name));
    const sha256 = createHash('sha256').update(data).digest('hex');
    const file = `${id}.${key}.${sha256.slice(0, 12)}${path.extname(name)}`;
    await fs.writeFile(path.join(out, file), data);
    files[key] = { file, bytes: data.length, sha256 };
  }
  const missing = (answer.data as { missing?: string[] } | undefined)?.missing ?? [];
  if (missing.length) console.warn(`[planet] ${id}: without buildings, not in the game's list: ${missing.join(', ')}`);
  await keepSites(path.join(helperDir, 'planet', planet.body, 'sites'), sitesDir(keep, planet.body), !!(planet.recipe as { settlements?: unknown }).settlements, missing);
  await fs.rm(path.join(helperDir, 'planet', planet.body), { recursive: true, force: true });
  return { files, reads };
}
