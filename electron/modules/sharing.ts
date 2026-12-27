import { getFreshAccessToken } from './auth-manager';
import { SERVER_API_URL } from './server-config';

export type ShareSide = { orgs: string[]; party: boolean };
/** Body-cam is shown here, but this PC's own setting decides (bodycam-manager). */
/** `gameParty`: use the player's in-game party (absent: a server from before it). */
export type Sharing = { partyNoticeDue?: boolean; gearNoticeDue?: boolean; gearOrgNoticeDue?: boolean; partyAllNoticeDue?: boolean; gear?: ShareSide; gameParty?: boolean; sendExact?: boolean; telemetry: ShareSide & { all: boolean }; bodycam: { enabled: boolean; orgs: string[]; allowLive: boolean; party?: boolean; partyLive?: boolean }; location: ShareSide; contracts: ShareSide; status: ShareSide; spending: ShareSide; availableOrgs: string[] };
export type SharingResult = { ok: true; sharing: Sharing } | { ok: false; reason: 'signed-out' | 'unsupported' | 'failed' };

/** Whether this player's position and quantum trips go to the star map (rule: shared/map-share-prompt.ts). */
export { sharesLocationTelemetry } from '../../shared/map-share-prompt';

/** The last sharing settings read or saved (null: unknown or signed out). */
let known: Sharing | null = null;
export const knownSharing = (): Sharing | null => known;

/** The player's sharing settings live on the server, which is also where they are enforced. */
async function call(init?: { method: 'PUT'; body: string } | { method: 'DELETE' } | { method: 'POST'; body?: string }, path = ''): Promise<SharingResult> {
  const token = await getFreshAccessToken();
  if (!token) {
    known = null;
    return { ok: false, reason: 'signed-out' };
  }
  try {
    const res = await fetch(`${SERVER_API_URL}/api/activity/me/sharing${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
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
/** The one line was on screen. `gear`: it was the line that names gear and injuries, for the party and the orgs. */
export const seePartyNotice = (gear: boolean) => call({ method: 'POST', ...(gear ? { body: JSON.stringify({ gear: true, orgs: true }) } : {}) }, '/party-notice');
/** The line that names everything for the in-game party was on screen (`decline`: answered "Don't share"). */
export const answerPartyAll = (more: { orgs?: true; decline?: true }) => call({ method: 'POST', body: JSON.stringify({ partyAll: true, ...more }) }, '/party-notice');
export const stopSharing = () => call({ method: 'DELETE' });
export const setSharing = (patch: Partial<Record<'telemetry' | 'location' | 'contracts' | 'status' | 'spending' | 'gear', Partial<ShareSide>>> & { gameParty?: boolean }) => call({ method: 'PUT', body: JSON.stringify(patch) });
