/**
 * Fetches the models of the gear being worn, and only those, and keeps the files on this PC. A file's name holds
 * its checksum, so a kept file never goes stale. Which files a class has is asked again each run; the last answers
 * are kept too, for when the server cannot be reached.
 *
 * No login is sent: the route is public.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BODY_CLASS, GEAR_FILE_RE, gearSet, HEAD_CLASS, MAX_CLASSES, STAND_IN, wantedClasses, type GearSet, type ServerGearItem } from '../../shared/telemetry/gear-set';

const MAX_FILE_BYTES = 1_000_000;
const TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;
const UNUSED_MS = 60 * DAY_MS;

export type GearModels = {
  /** The models for these classes; those without one are left out. `body`: the one they will be drawn on. */
  set(worn: readonly unknown[], body?: unknown, mine?: boolean): Promise<GearSet>;
  /** One file of a set, or null. `again`: the kept copy could not be decoded, so drop it and fetch it once more. */
  file(name: unknown, again?: unknown): Promise<Uint8Array | null>;
  /** Removes kept files that no known item names, or that nobody has drawn for 60 days. */
  tidy(): Promise<void>;
};

export function createGearModels(d: { base: string; dir: string; warn: (msg: string) => void; fetch?: typeof fetch; now?: () => number }): GearModels {
  const get = (url: string) => (d.fetch ?? fetch)(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const api = `${d.base.replace(/\/+$/, '')}/api/gear-models`;
  const keptPath = path.join(d.dir, 'known.json');
  /** This run's answers; null = the server has no model for it. */
  const answers = new Map<string, ServerGearItem | null>();
  /** File name to what it must be, for every file of every item seen. */
  const expected = new Map<string, string>();
  let kept: Record<string, ServerGearItem> | null = null;
  const now = d.now ?? Date.now;
  /** Files already fetched a second time this run. */
  const retried = new Set<string>();
  let tidied = -Infinity;

  const learn = (item: ServerGearItem) => {
    for (const f of item.files) expected.set(f.url.slice(f.url.lastIndexOf('/') + 1), f.sha256);
  };

  async function readKept(): Promise<Record<string, ServerGearItem>> {
    if (kept) return kept;
    try {
      kept = JSON.parse(await fs.readFile(keptPath, 'utf8')) as Record<string, ServerGearItem>;
    } catch {
      kept = {};
    }
    return kept;
  }

  /** Written whole or not at all. */
  async function write(file: string, data: string | Uint8Array): Promise<void> {
    await fs.mkdir(d.dir, { recursive: true });
    await fs.writeFile(`${file}.part`, data);
    await fs.rename(`${file}.part`, file);
  }

  async function ask(classes: string[]): Promise<void> {
    for (let i = 0; i < classes.length; i += MAX_CLASSES) {
      const batch = classes.slice(i, i + MAX_CLASSES);
      const res = await get(`${api}?classes=${batch.join(',')}`);
      // 404 = nothing uploaded yet: not an answer about these classes, so ask again next time
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = ((await res.json()) as { items?: Record<string, ServerGearItem> }).items ?? {};
      for (const cls of batch) {
        const item = items[cls] && Array.isArray(items[cls].files) ? items[cls] : null;
        answers.set(cls, item);
        if (item) (await readKept())[cls] = item;
        else delete (await readKept())[cls]; // the server has no model for it any more
        // asked once a run, so logged once: the list of gaps to fill
        if (!item && cls !== BODY_CLASS && cls !== HEAD_CLASS && cls !== STAND_IN) d.warn(`No gear model for ${cls}`);
      }
    }
    await write(keptPath, JSON.stringify(await readKept()));
  }

  async function tidy(): Promise<void> {
    tidied = now();
    const names = new Set<string>();
    for (const item of Object.values(await readKept())) for (const f of item.files) names.add(f.url.slice(f.url.lastIndexOf('/') + 1));
    for (const name of await fs.readdir(d.dir).catch(() => [] as string[])) {
      // only what this module wrote: a model, or half of one
      if (!GEAR_FILE_RE.test(name.replace(/\.part$/, ''))) continue;
      const at = path.join(d.dir, name);
      try {
        if (name.endsWith('.part') || !names.has(name) || now() - (await fs.stat(at)).mtimeMs > UNUSED_MS) await fs.unlink(at);
      } catch {
        /* gone or in use: next time */
      }
    }
  }

  async function file(name: unknown, again?: unknown): Promise<Uint8Array | null> {
    if (typeof name !== 'string' || !GEAR_FILE_RE.test(name)) return null;
    const at = path.join(d.dir, name);
    if (again === true) {
      if (retried.has(name) || !expected.has(name)) return null;
      retried.add(name);
      await fs.rm(at, { force: true });
    }
    try {
      const data = await fs.readFile(at);
      // the time of the last use, for tidy()
      const used = new Date(now());
      await fs.utimes(at, used, used).catch(() => undefined);
      return data;
    } catch {
      /* not kept yet */
    }
    const sha256 = expected.get(name);
    if (!sha256) return null; // only files of a set that was asked for
    try {
      const res = await get(`${api}/f/${name}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.length > MAX_FILE_BYTES || createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('not the expected file');
      await write(at, data);
      return data;
    } catch (err) {
      d.warn(`Gear model file not fetched: ${(err as Error).message}`);
      return null;
    }
  }

  return {
    tidy,
    file,

    async set(worn) {
      if (now() - tidied >= DAY_MS) await tidy().catch((err) => d.warn(`Gear models not tidied: ${(err as Error).message}`));
      const want = wantedClasses(worn);
      const missing = want.filter((c) => !answers.has(c));
      if (missing.length) await ask(missing).catch((err) => d.warn(`Gear models not fetched: ${(err as Error).message}`));
      const last = await readKept();
      const found = new Map<string, ServerGearItem>();
      for (const cls of want) {
        const item = answers.has(cls) ? answers.get(cls) : last[cls];
        if (!item) continue;
        learn(item);
        found.set(cls, item);
      }
      const set = gearSet(found);
      // a head whose file cannot be had is not offered: the body's own head is drawn, and nothing is left with a hole
      for (const [body, head] of Object.entries(set.heads ?? {})) if (!(await file(head.file))) delete set.heads![body as 'm' | 'f'];
      return set;
    },
  };
}

/** Development only: a folder of extracted models with its manifest.json, in place of the server. */
export function localGearModels(dir: string): GearModels {
  let all: Promise<GearSet> | null = null;
  return {
    async set(worn) {
      all ??= fs.readFile(path.join(dir, 'manifest.json'), 'utf8').then((s) => {
        const m = JSON.parse(s) as GearSet;
        return { bodies: m.bodies, heads: m.heads, items: Object.fromEntries(Object.entries(m.items).map(([c, i]) => [c.toLowerCase(), i])) };
      });
      const { items, bodies, heads } = await all;
      const found = wantedClasses(worn).filter((c) => c !== BODY_CLASS && c !== HEAD_CLASS && items[c]);
      return { bodies, heads, items: Object.fromEntries(found.map((c) => [c, items[c]])) };
    },
    async tidy() {},
    async file(name) {
      if (typeof name !== 'string' || !/^[a-z0-9_-]+(\.[a-z0-9_-]+){1,3}$/i.test(name)) return null;
      return fs.readFile(path.join(dir, name)).catch(() => null);
    },
  };
}
