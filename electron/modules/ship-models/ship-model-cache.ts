/**
 * Ship 3D models on this PC: fetched on demand from voidlog.gg (GET /api/ship-models, then /api/ship-models/f/<file>),
 * checked against the manifest's sha256, kept in <userData>/ship-models with a size cap (least recently used go
 * first). Only models something asked for are fetched: the ships the map or the Telemetry page shows, and your own.
 * Never a bulk download.
 *
 * Ship models: Star Citizen © Cloud Imperium Games (FleetYards only hosts them).
 * No Electron imports here, so it can be tested under plain Node (test/ship-models).
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export type Lod = 'map' | 'view';
export interface ManifestLod { url: string; bytes: number; sha256: string; triangles: number }
export interface ShipManifest {
  version: 1;
  generatedAt: string;
  credit: string;
  ships: Record<string, { name?: string; length?: number; beam?: number; height?: number; lods: Partial<Record<Lod, ManifestLod>> }>;
}
export interface ShipModel {
  /** The class the manifest knows it by (after dropping variant suffixes), e.g. aegs_gladius. */
  key: string;
  lod: Lod;
  bytes: Uint8Array;
  sha256: string;
  length?: number;
  beam?: number;
  height?: number;
  credit: string;
}

export interface CacheOptions {
  dir: string;
  /** API origin, e.g. https://api.voidlog.gg */
  api: string;
  maxBytes?: number;
  manifestTtlMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

const FILE_RE = /^[a-z0-9_-]{2,80}\.(map|view)\.[0-9a-f]{12}\.glb$/;
const INDEX = 'index.json';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** `AEGS_Gladius_123456` / `aegs_gladius` -> `aegs_gladius_123456` etc.; null for anything that is not a class name. */
export const normalizeClass = (c: unknown): string | null => {
  const s = String(c ?? '').trim().toLowerCase();
  return /^[a-z0-9_-]{2,120}$/.test(s) ? s : null;
};

/** Exact class first, then with trailing tokens dropped (`aegs_idris_p_pirate` -> `aegs_idris_p`). */
export const findShip = (m: ShipManifest, cls: unknown): string | null => {
  const key = normalizeClass(cls);
  if (!key) return null;
  const parts = key.split('_');
  for (let n = parts.length; n >= 2; n--) {
    const k = parts.slice(0, n).join('_');
    if (m.ships[k]) return k;
  }
  return null;
};

export class ShipModelCache {
  readonly #o: Required<Omit<CacheOptions, 'fetch'>> & { fetch: typeof fetch };
  #manifest: { at: number; m: ShipManifest } | null = null;
  #manifestLoad: Promise<ShipManifest | null> | null = null;
  /** file -> { bytes, last use }; persisted in index.json. */
  #index: Record<string, { bytes: number; usedAt: number }> | null = null;
  readonly #inflight = new Map<string, Promise<Uint8Array | null>>();

  constructor(o: CacheOptions) {
    this.#o = {
      maxBytes: 150 * 1024 * 1024,
      manifestTtlMs: 30 * 60_000,
      now: Date.now,
      ...o,
      api: o.api.replace(/\/$/, ''),
      fetch: o.fetch ?? fetch,
    };
  }

  /** The manifest (cached for 30 minutes; the last one on disk when offline). */
  async manifest(): Promise<ShipManifest | null> {
    const o = this.#o;
    if (this.#manifest && o.now() - this.#manifest.at < o.manifestTtlMs) return this.#manifest.m;
    this.#manifestLoad ??= (async () => {
      const file = path.join(o.dir, 'manifest.json');
      try {
        const res = await o.fetch(`${o.api}/api/ship-models`, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const m = (await res.json()) as ShipManifest;
        if (m?.version !== 1 || typeof m.ships !== 'object') throw new Error('not a manifest');
        await fs.mkdir(o.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(m));
        this.#manifest = { at: o.now(), m };
        return m;
      } catch {
        const disk = await fs.readFile(file, 'utf8').then((t) => JSON.parse(t) as ShipManifest).catch(() => null);
        // Try the network again in a minute, not in 30.
        if (disk) this.#manifest = { at: o.now() - o.manifestTtlMs + 60_000, m: disk };
        return disk ?? this.#manifest?.m ?? null;
      }
    })().finally(() => (this.#manifestLoad = null));
    return this.#manifestLoad;
  }

  /** A ship's model at one LOD: from disk when cached and intact, otherwise fetched and checked. null = none. */
  async get(cls: unknown, lod: Lod = 'view'): Promise<ShipModel | null> {
    if (lod !== 'map' && lod !== 'view') return null;
    const m = await this.manifest();
    if (!m) return null;
    const key = findShip(m, cls);
    const ship = key ? m.ships[key] : null;
    const entry = ship?.lods[lod];
    if (!key || !ship || !entry) return null;
    const file = entry.url.split('/').pop() ?? '';
    if (!FILE_RE.test(file)) return null;
    const bytes = await this.#file(file, entry);
    if (!bytes) return null;
    return { key, lod, bytes, sha256: entry.sha256, length: ship.length, beam: ship.beam, height: ship.height, credit: m.credit };
  }

  /** Bytes in the cache now. */
  async size(): Promise<number> {
    const idx = await this.#loadIndex();
    return Object.values(idx).reduce((n, e) => n + e.bytes, 0);
  }

  async #loadIndex() {
    if (this.#index) return this.#index;
    const raw = await fs.readFile(path.join(this.#o.dir, INDEX), 'utf8').catch(() => '{}');
    try {
      this.#index = JSON.parse(raw);
    } catch {
      this.#index = {};
    }
    return this.#index!;
  }
  async #saveIndex() {
    await fs.mkdir(this.#o.dir, { recursive: true });
    await fs.writeFile(path.join(this.#o.dir, INDEX), JSON.stringify(this.#index ?? {}));
  }

  #file(file: string, entry: ManifestLod): Promise<Uint8Array | null> {
    let p = this.#inflight.get(file);
    if (!p) {
      p = this.#readOrFetch(file, entry).finally(() => this.#inflight.delete(file));
      this.#inflight.set(file, p);
    }
    return p;
  }

  async #readOrFetch(file: string, entry: ManifestLod): Promise<Uint8Array | null> {
    const o = this.#o;
    const idx = await this.#loadIndex();
    const p = path.join(o.dir, file);
    const disk = await fs.readFile(p).catch(() => null);
    if (disk && sha(disk) === entry.sha256) {
      idx[file] = { bytes: disk.length, usedAt: o.now() };
      await this.#saveIndex();
      return new Uint8Array(disk);
    }
    if (disk) await fs.rm(p, { force: true }); // damaged: fetch again
    if (entry.bytes > 10 * 1024 * 1024) return null;
    const url = new URL(entry.url, o.api).href;
    if (new URL(url).origin !== new URL(o.api).origin) return null; // only from our own server
    const res = await o.fetch(url).catch(() => null);
    if (!res?.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== entry.bytes || sha(bytes) !== entry.sha256) return null;
    await fs.mkdir(o.dir, { recursive: true });
    await fs.writeFile(`${p}.part`, bytes);
    await fs.rename(`${p}.part`, p);
    idx[file] = { bytes: bytes.length, usedAt: o.now() };
    await this.#evict(file);
    await this.#saveIndex();
    return bytes;
  }

  /** Drop least recently used files until the cache fits; never the one just stored. */
  async #evict(keep: string) {
    const idx = this.#index!;
    let total = Object.values(idx).reduce((n, e) => n + e.bytes, 0);
    const order = Object.entries(idx).filter(([f]) => f !== keep).sort((a, b) => a[1].usedAt - b[1].usedAt);
    for (const [f, e] of order) {
      if (total <= this.#o.maxBytes) break;
      await fs.rm(path.join(this.#o.dir, f), { force: true });
      delete idx[f];
      total -= e.bytes;
    }
  }
}
