/** The displays let in on this PC: a name, when, and the hash of the key each one keeps. In a file of its own. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';

export type Paired = { id: string; name: string; hash: string; addedAt: number };
export const MAX_DISPLAYS = 20;

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
const isPaired = (x: any): x is Paired => typeof x?.id === 'string' && typeof x.name === 'string' && /^[0-9a-f]{64}$/.test(x.hash) && Number.isFinite(x.addedAt);

export class DisplayStore {
  #file: string;
  #list: Paired[];
  constructor(file: string) {
    this.#file = file;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.#list = (Array.isArray(raw) ? raw : []).filter(isPaired).slice(0, MAX_DISPLAYS);
    } catch {
      this.#list = [];
    }
  }
  get list(): readonly Paired[] {
    return this.#list;
  }
  /** The key goes to the display once and is not kept here. The oldest makes room. */
  add(name: string, now = Date.now()): { id: string; key: string } {
    const key = randomBytes(32).toString('base64url');
    const id = randomBytes(8).toString('hex');
    this.#save([...this.#list, { id, name, hash: hashOf(key), addedAt: now }].slice(-MAX_DISPLAYS));
    return { id, key };
  }
  find(key: string): Paired | null {
    if (!key) return null;
    const hash = Buffer.from(hashOf(key), 'hex');
    let hit: Paired | null = null;
    for (const d of this.#list) if (timingSafeEqual(Buffer.from(d.hash, 'hex'), hash)) hit = d;
    return hit;
  }
  remove(id: string): void {
    this.#save(this.#list.filter((d) => d.id !== id));
  }
  #save(next: Paired[]): void {
    fs.writeFileSync(`${this.#file}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(`${this.#file}.tmp`, this.#file);
    this.#list = next; // only what is really written: a removed display must not come back after a restart
  }
}
