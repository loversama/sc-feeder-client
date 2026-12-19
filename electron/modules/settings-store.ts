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
import Store from 'electron-store';

/** How often each file was written by this app. */
const writes = new Map<string, number>();
const copies = new WeakMap<object, { at: number; data: Record<string, unknown> }>();
/** Reads from disk since start (for the test). */
export let diskReads = 0;

export default class SettingsStore<T extends Record<string, any> = Record<string, unknown>> extends Store<T> {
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
