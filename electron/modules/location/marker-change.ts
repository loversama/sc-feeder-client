/** One own marker set or taken away on the account, asked for by a display. No Electron import: tested in test/display. */
import type { DisplayMarker } from '../../../shared/display/marker';

export type Post = (path: 'shared' | 'sync', body: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Own markers others see now; one an org's founder took out again is seen by nobody there. */
export const idsShared = (mine: unknown): Set<string> => new Set((Array.isArray(mine) ? mine : []).flatMap((m: any) => (typeof m?.id === 'string' && !m.removed ? [m.id] : [])));

/**
 * `marker` null: taken away. One that others see is refused (409): changing it would change it for them. When the
 * server does not say who sees what, nothing is changed. `may`: still allowed, and still the same account.
 */
export async function changeOn(post: Post, owner: string, id: string, marker: DisplayMarker | null, may: () => boolean): Promise<{ status: number; answer?: unknown }> {
  const failed = (status: number) => ({ status: status === 429 ? 429 : status === 401 ? 401 : 502 });
  try {
    const shares = await post('shared', { owner });
    if (!shares.ok) return failed(shares.status);
    const mine = ((await shares.json()) as { mine?: unknown } | null)?.mine;
    if (!Array.isArray(mine)) return { status: 502 };
    if (idsShared(mine).has(id)) return { status: 409 };
    if (!may()) return { status: 403 };
    const change = marker ? { id, age: 1, marker: { spot: marker.spot, ...(marker.icon ? { icon: marker.icon } : {}) } } : { id, age: 1, gone: true };
    const res = await post('sync', { owner, changes: [change] });
    if (!res.ok) return failed(res.status);
    const answer = (await res.json()) as { refused?: unknown };
    const no = (Array.isArray(answer?.refused) ? answer.refused : []).find((r: any) => r?.id === id);
    return { status: !no ? 200 : no.why === 'limit' ? 507 : 400, answer };
  } catch {
    return { status: 502 };
  }
}
