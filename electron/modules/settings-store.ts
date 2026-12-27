/**
 * electron-store that keeps the parsed file in memory.
 *
 * The plain one reads and parses the whole file again for EVERY `get`. With a grown config.json (hundreds of
 * KB of cached profiles) that is milliseconds each, and settings are read many times a second while the game
 * streams: it was most of what the app cost during play.
 *
 * Several modules open the same file through stores of their own (with their own defaults), so each store has
 * its copy and a write by any of them makes all of them read again. Only this app writes these files; an edit by hand counts at the next start, or after the
 * next write. Objects come out as copies, as before, so changing one does not change the setting.
 */
import fs from 'node:fs';
import path from 'node:path';
import electron from 'electron';
import Store from 'electron-store';

/** How often each file was written by this app. */
const writes = new Map<string, number>();
const copies = new WeakMap<object, { at: number; data: Record<string, unknown> }>();
/** Reads from disk since start (for the test). */
export let diskReads = 0;

// ---- a damaged file never stops the app ----

/** The file with the player's choices: a last good copy of it is kept beside it. */
const COPIED = 'config';
const COPY_AFTER_MS = 1000;
/**
 * Switches that start ON: where the damaged text still says one is off, it stays off. Defaults must not undo a "no"
 * that can still be read.
 */
const KEPT_OFF = ['telemetryEnabled', 'telemetryShare', 'telemetryShareBalance', 'locationAutoAsk', 'locationFromClipboard'];
/** What happened to damaged files, for the app log. */
export const damagedNotes: string[] = [];

type Options = { cwd?: string; name?: string };
const fileOf = (o: Options) => path.join(o.cwd ?? electron.app.getPath('userData'), `${o.name ?? COPIED}.json`);
const goodOf = (file: string) => file.replace(/\.json$/, '.good.json');
const isDamage = (err: unknown) => err instanceof SyntaxError || (err as Error)?.message?.startsWith('Config schema violation');

function opens(options: object): boolean {
  try {
    new Store(options);
    return true;
  } catch (err) {
    if (!isDamage(err)) throw err; // a file that cannot be read just now is not a damaged one
    return false;
  }
}

/** A damaged file is set aside (kept, renamed); the last good copy takes its place, else the defaults. */
function repaired<O extends Options>(options: O): O {
  if (opens(options)) return options;
  const file = fileOf(options);
  const aside = file.replace(/\.json$/, `.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const text = fs.readFileSync(file, 'utf8');
  fs.renameSync(file, aside);
  if (fs.existsSync(goodOf(file))) {
    fs.copyFileSync(goodOf(file), file);
    if (opens(options)) {
      damagedNotes.push(`${path.basename(file)} was damaged: kept as ${path.basename(aside)}, the last good copy is in use`);
      return options;
    }
    fs.rmSync(file);
  }
  const off = KEPT_OFF.filter((key) => new RegExp(`"${key}"\\s*:\\s*false`).test(text));
  if (off.length) fs.writeFileSync(file, JSON.stringify(Object.fromEntries(off.map((key) => [key, false]))));
  damagedNotes.push(`${path.basename(file)} was damaged: kept as ${path.basename(aside)}, no good copy, starting with the defaults`);
  return options;
}

const waiting = new Map<string, unknown>();
function writeCopy(file: string, data: unknown): void {
  try {
    const tmp = `${goodOf(file)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, goodOf(file));
  } catch {
    /* the next write tries again */
  }
}
/** Soon after a write, not on every one of them. */
function copyLater(file: string, data: unknown): void {
  if (path.basename(file) !== `${COPIED}.json`) return;
  const scheduled = waiting.has(file);
  waiting.set(file, data);
  if (scheduled) return;
  setTimeout(() => {
    writeCopy(file, waiting.get(file));
    waiting.delete(file);
  }, COPY_AFTER_MS).unref?.();
}

export default class SettingsStore<T extends Record<string, any> = Record<string, unknown>> extends Store<T> {
  constructor(options: ConstructorParameters<typeof Store<T>>[0] = {}) {
    super(repaired(options as Options) as typeof options);
    if (path.basename(this.path) === `${COPIED}.json`) writeCopy(this.path, this.store);
  }
  get store(): T {
    const at = writes.get(this.path) ?? 0;
    const copy = copies.get(this);
    if (copy?.at === at) return { ...copy.data } as T;
    diskReads++;
    const data = super.store;
    copies.set(this, { at, data });
    return { ...data };
  }
  set store(value: T) {
    // Whatever happens while writing, the file is the truth afterwards.
    writes.set(this.path, (writes.get(this.path) ?? 0) + 1);
    super.store = value;
    copyLater(this.path, value);
  }

  get<K extends keyof T>(key: K): T[K];
  get<K extends keyof T>(key: K, fallback: Required<T>[K]): Required<T>[K];
  get<K extends string, V = unknown>(key: Exclude<K, keyof T>, fallback?: V): V;
  get(key: any, fallback?: any): any {
    const kept = this.store as Record<string, unknown>;
    // Plain keys only take this way; "a.b" is looked up by the base class.
    const value = key in kept ? kept[key] : key.includes('.') ? super.get(key, fallback) : fallback;
    return value !== null && typeof value === 'object' ? structuredClone(value) : value;
  }
}
