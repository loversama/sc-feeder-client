/**
 * Keeps one copy of the server's learned places (shared/places/learned.ts) for the main process: the last copy from
 * disk at start, then the server's, revalidated with its ETag. A failed or odd answer keeps the copy we have. No
 * Electron here so it can be tested; electron/modules/learned-places.ts gives it fetch and the file.
 */
import { isLearnedView, type LearnedPlacesView } from './learned';

export interface LearnedCache { etag: string | null; view: LearnedPlacesView }
export interface LearnedLoaderIo {
  url: string;
  fetch: (url: string, init: { headers: Record<string, string>; signal: AbortSignal; cache: 'force-cache' }) => Promise<{ status: number; ok: boolean; headers: { get(n: string): string | null }; json(): Promise<unknown> }>;
  read: () => Promise<string | null>;
  write: (text: string) => Promise<void>;
  /** called with every new copy (from disk or the server) */
  apply: (view: LearnedPlacesView) => void;
  timeoutMs?: number;
}

export function createLearnedLoader(io: LearnedLoaderIo) {
  let cache: LearnedCache | null = null;
  const take = (c: LearnedCache) => { cache = c; io.apply(c.view); };

  /** The copy saved by an earlier run, if any. */
  async function loadSaved(): Promise<void> {
    try {
      const raw = JSON.parse((await io.read()) ?? 'null');
      if (raw && isLearnedView(raw.view)) take({ etag: typeof raw.etag === 'string' ? raw.etag : null, view: raw.view });
    } catch {
      // no copy or a broken file: start empty
    }
  }

  /** Ask the server; returns what happened, for the log. */
  async function refresh(): Promise<'new' | 'same' | 'failed'> {
    try {
      const res = await io.fetch(io.url, {
        headers: cache?.etag ? { 'If-None-Match': cache.etag } : {},
        signal: AbortSignal.timeout(io.timeoutMs ?? 8000),
        // Node's fetch has no HTTP cache; with any other mode it turns our If-None-Match into a no-store request
        // (Cache-Control: no-cache) and the server answers 200 every time instead of 304
        cache: 'force-cache',
      });
      if (res.status === 304) return 'same';
      if (!res.ok) return 'failed';
      const view = await res.json();
      if (!isLearnedView(view)) return 'failed';
      take({ etag: res.headers.get('etag'), view });
      await io.write(JSON.stringify(cache)).catch(() => undefined);
      return 'new';
    } catch {
      return 'failed';
    }
  }

  return { loadSaved, refresh, current: (): LearnedPlacesView | null => cache?.view ?? null };
}
