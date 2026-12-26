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
const CONTAINER = /^[a-z0-9_-]{1,80}\.socpak$/i;

export type PaintSource = { container: string; outside?: string };
export type Paint = {
  /** What VOIDLOG_PAINT names for the painter. */
  dir: string;
  /** By station id: what to read from the game, and the sum of the paint it is painted with. */
  stations: Map<string, { source: PaintSource; sum: string }>;
};

type Bundle = { v: 1; files: Record<string, Record<string, unknown>> };

const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

/** A station this app can build: an orbital station with one container. Cities need a reader of their own. */
export function sourceOf(paint: Record<string, unknown>): PaintSource | null {
  const source = paint.source as PaintSource | undefined;
  if (!source || typeof source.container !== 'string' || !CONTAINER.test(source.container)) return null;
  const { outside } = source;
  if (outside === undefined) return { container: source.container };
  if (typeof outside !== 'string' || outside.length > 200) return null;
  try {
    new RegExp(outside);
  } catch {
    return null;
  }
  return { container: source.container, outside };
}

export function readBundle(text: string): Bundle | null {
  if (text.length > MAX_BYTES) return null;
  try {
    const bundle = JSON.parse(text) as Bundle;
    if (bundle?.v !== 1 || !bundle.files || typeof bundle.files !== 'object') return null;
    // a name is a file name of ours and nothing else: it is written to disk
    if (!Object.entries(bundle.files).every(([name, file]) => NAME.test(name) && !!file && typeof file === 'object')) return null;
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
  const stations: Paint['stations'] = new Map();
  for (const [name, file] of Object.entries(bundle.files)) {
    const source = sourceOf(file);
    const family = bundle.files[`family-${String(file.family)}.json`];
    if (source && family) stations.set(name.slice(0, -5), { source, sum: sum([file, family]) });
  }
  return { dir, stations };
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
