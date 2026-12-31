/** One own marker set or taken away on the account, asked for by a display. No Electron import: tested in test/display. */
import type { DisplayMarker } from '../../../shared/display/marker';

export type Post = (path: 'private', body: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Own markers others see now; one an org's founder took out again is seen by nobody there. For showing only. */
export const idsShared = (mine: unknown): Set<string> => new Set((Array.isArray(mine) ? mine : []).flatMap((m: any) => (typeof m?.id === 'string' && !m.removed ? [m.id] : [])));

/**
 * `marker` null: taken away. The server itself refuses one that others may see, in the same step as the change. It has
 * an address of its own for that: a server that does not know it answers 404 and changes nothing.
 */
export async function changeOn(post: Post, owner: string, id: string, marker: DisplayMarker | null): Promise<{ status: number; answer?: unknown }> {
  const change = marker ? { id, age: 1, marker: { spot: marker.spot, ...(marker.icon ? { icon: marker.icon } : {}) } } : { id, age: 1, gone: true };
  try {
    const res = await post('private', { owner, change });
    if (!res.ok) return { status: [401, 429].includes(res.status) ? res.status : res.status === 404 ? 501 : 502 };
    const answer = (await res.json()) as { markers?: unknown; refused?: unknown } | null;
    if (!Array.isArray(answer?.markers) || !Array.isArray(answer.refused)) return { status: 502 };
    const no: any = answer.refused.find((r: any) => r?.id === id);
    return { status: !no ? 200 : no.why === 'shared' ? 409 : no.why === 'limit' ? 507 : 400, answer };
  } catch {
    return { status: 502 };
  }
}
