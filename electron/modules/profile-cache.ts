/**
 * Public profiles looked up for the feed, in a file of their own. They used to sit in config.json, which every
 * new name rewrote on the spot and every setting read had to parse. It is a cache: a file that cannot be read
 * is simply empty again.
 */
import fs from 'node:fs';
import * as logger from './logger';
import type { ProfileData } from '../../shared/types';

const MODULE_NAME = 'ProfileCache';

export type Profiles = Record<string, { data: ProfileData; lastFetched: number }>;
export const PROFILE_CACHE_MAX = 1000;
const MAX_AGE_MS = 30 * 86_400_000;

const isEntry = (e: any): boolean => !!e && typeof e.lastFetched === 'number' && !!e.data && typeof e.data === 'object';

export class ProfileCacheFile {
  #file: string;
  #delayMs: number;
  #now: () => number;
  #profiles: Profiles | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  /** What has been changed, and how much of that is on disk. */
  #changes = 0;
  #saved = 0;
  /** Counts saves, so that a slow background write never replaces a newer one. */
  #saves = 0;

  constructor(file: string, o: { delayMs?: number; now?: () => number } = {}) {
    this.#file = file;
    this.#delayMs = o.delayMs ?? 5000;
    this.#now = o.now ?? Date.now;
  }

  /** The live object: change it, then call changed(). */
  all(): Profiles {
    return (this.#profiles ??= this.#read());
  }

  replace(profiles: Profiles): void {
    this.#profiles = profiles;
    this.changed();
  }

  /** Something was added: save soon. Later changes join the same save. */
  changed(): void {
    this.#changes++;
    this.#timer ??= setTimeout(() => void this.#write(), this.#delayMs);
  }

  /** Save now, if anything is waiting (on quit). */
  flush(): boolean {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#saved === this.#changes) return true;
    const save = ++this.#saves;
    const tmp = `${this.#file}.${save}.tmp`;
    try {
      fs.writeFileSync(tmp, this.#serialise());
      fs.renameSync(tmp, this.#file);
      this.#saved = this.#changes;
      return true;
    } catch (err) {
      logger.warn(MODULE_NAME, `Profile cache not saved: ${(err as Error).message}`);
      return false;
    }
  }

  /** Takes over the profiles that were in the settings. They are removed there only once the file holds them. */
  adopt(old: Profiles | undefined, remove: () => void): void {
    if (!old) return;
    const profiles = this.all();
    for (const [name, e] of Object.entries(old)) if (isEntry(e) && !(profiles[name]?.lastFetched >= e.lastFetched)) profiles[name] = e;
    this.#changes++;
    if (this.flush()) remove();
  }

  async #write(): Promise<void> {
    this.#timer = null;
    const save = ++this.#saves;
    const tmp = `${this.#file}.${save}.tmp`;
    const writing = this.#changes;
    try {
      await fs.promises.writeFile(tmp, this.#serialise());
      // flush() may have written something newer meanwhile. The rename itself is instant, so it cannot overlap.
      if (save !== this.#saves) return fs.rmSync(tmp, { force: true });
      fs.renameSync(tmp, this.#file);
      this.#saved = writing;
    } catch (err) {
      // Tried again with the next change, or on quit.
      logger.warn(MODULE_NAME, `Profile cache not saved: ${(err as Error).message}`);
    }
  }

  #read(): Profiles {
    try {
      const read = JSON.parse(fs.readFileSync(this.#file, 'utf8'));
      if (!read || typeof read !== 'object' || Array.isArray(read)) return {};
      return Object.fromEntries(Object.entries(read).filter(([, e]) => isEntry(e))) as Profiles;
    } catch {
      return {};
    }
  }

  /** Drops what is old or over the limit, then gives the text to write. */
  #serialise(): string {
    const profiles = this.all();
    const oldest = this.#now() - MAX_AGE_MS;
    const newestFirst = Object.keys(profiles).sort((a, b) => profiles[b].lastFetched - profiles[a].lastFetched);
    newestFirst.forEach((name, i) => {
      if (i >= PROFILE_CACHE_MAX || profiles[name].lastFetched < oldest) delete profiles[name];
    });
    return JSON.stringify(profiles);
  }
}
