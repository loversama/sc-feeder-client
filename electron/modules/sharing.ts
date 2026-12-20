import { getFreshAccessToken } from './auth-manager';
import { SERVER_API_URL } from './server-config';

export type ShareSide = { orgs: string[]; party: boolean };
/** Body-cam is shown here, but this PC's own setting decides (bodycam-manager). */
export type Sharing = { telemetry: ShareSide & { all: boolean }; bodycam: { enabled: boolean; orgs: string[]; allowLive: boolean }; location: ShareSide; contracts: ShareSide; status: ShareSide; spending: ShareSide; availableOrgs: string[] };
export type SharingResult = { ok: true; sharing: Sharing } | { ok: false; reason: 'signed-out' | 'unsupported' | 'failed' };

/** The player's sharing settings live on the server, which is also where they are enforced. */
async function call(init?: { method: 'PUT'; body: string } | { method: 'DELETE' }): Promise<SharingResult> {
  const token = await getFreshAccessToken();
  if (!token) return { ok: false, reason: 'signed-out' };
  try {
    const res = await fetch(`${SERVER_API_URL}/api/activity/me/sharing`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return { ok: false, reason: 'unsupported' }; // a server from before sharing existed
    if (res.status === 401) return { ok: false, reason: 'signed-out' };
    return res.ok ? { ok: true, sharing: (await res.json()) as Sharing } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export const getSharing = () => call();
export const stopSharing = () => call({ method: 'DELETE' });
export const setSharing = (patch: Partial<Record<'telemetry' | 'location' | 'contracts' | 'status' | 'spending', ShareSide>>) => call({ method: 'PUT', body: JSON.stringify(patch) });
