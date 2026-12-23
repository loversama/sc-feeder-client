/**
 * The search box's one request (GET /api/search/all). No sign-in goes with it: everybody gets what a signed-out visitor
 * may see. The search text is never written to a log, so nothing here logs, and no error is passed on.
 */
import { cleanQuery, isKind, MIN_CHARS, PAGE_SIZE, queryParams } from '../../shared/search/searchCore';

export const SEARCH_TIMEOUT_MS = 6000;

export type SearchReply = { success: true; data: unknown } | { success: false; /** a newer search took over */ superseded?: true; status?: number };

export function siteSearch(get: typeof fetch, base: () => string, withKinds: () => string = () => '') {
  let running: AbortController | null = null;
  /** `only`: one kind in pages. Without it everything, 7 of a kind: one may stand large, 6 in its group. */
  return async (text: unknown, only?: unknown): Promise<SearchReply> => {
    const q = cleanQuery(text);
    if (q.length < MIN_CHARS) return { success: false, superseded: true };
    running?.abort();
    const mine = (running = new AbortController());
    try {
      const { kind, page } = (only ?? {}) as { kind?: unknown; page?: unknown };
      const asked = withKinds();
      const query = isKind(kind) ? { q, kind, page: Math.min(200, Math.max(1, Math.trunc(Number(page)) || 1)), limit: PAGE_SIZE } : { q, limit: 100, per: 7 };
      const params = new URLSearchParams(Object.entries(queryParams({ ...query, with: asked })).map(([k, v]) => [k, String(v)]));
      const response = await get(`${base()}/api/search/all?${params}`, { signal: AbortSignal.any([mine.signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]) });
      if (!response.ok) return { success: false, status: response.status };
      return { success: true, data: await response.json() };
    } catch {
      return mine.signal.aborted ? { success: false, superseded: true } : { success: false };
    }
  };
}
