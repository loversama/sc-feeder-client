import { getFreshAccessToken } from './auth-manager';
import { SERVER_API_URL } from './server-config';

export type ShareSide = { orgs: string[]; party: boolean };
/** Body-cam is shown here, but this PC's own setting decides (bodycam-manager). */
export type Sharing = { telemetry: ShareSide & { all: boolean }; bodycam: { enabled: boolean; orgs: string[]; allowLive: boolean }; location: ShareSide; contracts: ShareSide; status: ShareSide; spending: ShareSide; availableOrgs: string[] };
export type SharingResult = { ok: true; sharing: Sharing } | { ok: false; reason: 'signed-out' | 'unsupported' | 'failed' };

/**
 * Whether this player's live telemetry goes to an org or party they CHOSE (not the old default "all"): only then do
 * their position and quantum trips go to the server for the star map. The server checks the same rule.
 */
export const sharesLocationTelemetry = (s: Sharing | null | undefined): boolean => !!s && !s.telemetry.all && (s.telemetry.orgs.length > 0 || s.telemetry.party);

/** The last sharing settings read or saved (null: unknown or signed out). */
let known: Sharing | null = null;
export const knownSharing = (): Sharing | null => known;

/** The player's sharing settings live on the server, which is also where they are enforced. */
async function call(init?: { method: 'PUT'; body: string } | { method: 'DELETE' }): Promise<SharingResult> {
  const token = await getFreshAccessToken();
  if (!token) {
    known = null;
    return { ok: false, reason: 'signed-out' };
  }
  try {
    const res = await fetch(`${SERVER_API_URL}/api/activity/me/sharing`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return { ok: false, reason: 'unsupported' }; // a server from before sharing existed
    if (res.status === 401) {
      known = null;
      return { ok: false, reason: 'signed-out' };
    }
    if (!res.ok) return { ok: false, reason: 'failed' };
    known = (await res.json()) as Sharing;
    return { ok: true, sharing: known };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export const getSharing = () => call();
export const stopSharing = () => call({ method: 'DELETE' });
export const setSharing = (patch: Partial<Record<'telemetry' | 'location' | 'contracts' | 'status' | 'spending', ShareSide>>) => call({ method: 'PUT', body: JSON.stringify(patch) });
