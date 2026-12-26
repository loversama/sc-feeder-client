/**
 * The flat picture of an item, as on its wiki page: what a gun looks like while 3D is off. Pictures only; no model
 * is ever fetched. A file's name holds its checksum, so a kept picture never goes stale.
 *
 * No login is sent: the route is public.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_CLASSES, type ServerGearItem } from '../../shared/telemetry/gear-set';

/** The small cut-out of the two pictures an item has. */
const VIEW = 'view-001';
const PICTURE_RE = /^[a-z0-9_-]{1,100}\.view-001\.[0-9a-f]{12}\.webp$/;
const CLASS_RE = /^[a-z0-9_-]{2,100}$/;
const MAX_BYTES = 300_000;
const TIMEOUT_MS = 20_000;
/** Asked for close together: one request. */
const GATHER_MS = 50;

type Picture = { url: string; sha256: string };

export function gearPictures(d: { base: string; dir: string; warn: (msg: string) => void; fetch?: typeof fetch }) {
  const base = d.base.replace(/\/+$/, '');
  const get = (url: string) => (d.fetch ?? fetch)(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const keptPath = path.join(d.dir, 'known.json');
  let kept: Promise<Record<string, Picture>> | null = null;
  const known = (): Promise<Record<string, Picture>> => (kept ??= fs.readFile(keptPath, 'utf8').then((t): Record<string, Picture> => JSON.parse(t), (): Record<string, Picture> => ({})));
  /** This run's answers; null = the server has no picture of it. */
  const answers = new Map<string, Picture | null>();
  let gathering: { classes: Set<string>; done: Promise<void> } | null = null;

  async function ask(classes: string[]): Promise<void> {
    for (let i = 0; i < classes.length; i += MAX_CLASSES) {
      const batch = classes.slice(i, i + MAX_CLASSES);
      const res = await get(`${base}/api/gear-models?classes=${batch.join(',')}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = ((await res.json()) as { items?: Record<string, ServerGearItem> }).items ?? {};
      const known_ = await known();
      for (const cls of batch) {
        const file = items[cls]?.files?.find((f) => f.variant === VIEW && PICTURE_RE.test(f.url.slice(f.url.lastIndexOf('/') + 1)));
        const picture = file ? { url: file.url, sha256: file.sha256 } : null;
        answers.set(cls, picture);
        if (picture) known_[cls] = picture;
        else delete known_[cls];
      }
    }
    await fs.mkdir(d.dir, { recursive: true });
    await fs.writeFile(keptPath, JSON.stringify(await known()));
  }

  async function find(cls: string): Promise<Picture | null> {
    if (answers.has(cls)) return answers.get(cls)!;
    if (!gathering) {
      const classes = new Set<string>();
      const done = new Promise<void>((r) => setTimeout(r, GATHER_MS)).then(() => {
        gathering = null;
        return ask([...classes]);
      });
      gathering = { classes, done };
    }
    gathering.classes.add(cls);
    try {
      await gathering.done;
    } catch (e) {
      d.warn(`Item pictures could not be asked for: ${(e as Error).message}`);
      // without the server: what was there last time
      return (await known())[cls] ?? null;
    }
    return answers.get(cls) ?? null;
  }

  return {
    /** The picture of an item (webp), or null. */
    async picture(name: unknown): Promise<Uint8Array | null> {
      const cls = typeof name === 'string' ? name.toLowerCase() : '';
      if (!CLASS_RE.test(cls)) return null;
      const found = await find(cls);
      if (!found) return null;
      const file = path.join(d.dir, found.url.slice(found.url.lastIndexOf('/') + 1));
      const whole = (data: Uint8Array) => createHash('sha256').update(data).digest('hex') === found.sha256;
      const have = await fs.readFile(file).catch(() => null);
      if (have && whole(have)) return have;
      try {
        const res = await get(`${base}${found.url}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        if (data.byteLength > MAX_BYTES || !whole(data)) throw new Error('not the expected picture');
        await fs.mkdir(d.dir, { recursive: true });
        await fs.writeFile(`${file}.part`, data);
        await fs.rename(`${file}.part`, file);
        return data;
      } catch (e) {
        d.warn(`No picture of ${cls}: ${(e as Error).message}`);
        return null;
      }
    },
  };
}
