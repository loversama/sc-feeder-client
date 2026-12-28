/** Reads the signed-in player's markers from the server now and then, for the compass. Only reads: no change is sent. */
import { getFreshAccessToken, getLoggedInUser } from '../auth-manager';
import { SERVER_API_URL } from '../server-config';
import { ownMarkers, type OwnMarker } from '../../../shared/location/own-markers';

const EVERY_MS = 60_000;
let list: OwnMarker[] = [];
let owner = '';
let askedAt = -Infinity;
let asking = false;

async function read(who: string): Promise<void> {
  asking = true;
  try {
    const token = await getFreshAccessToken();
    if (!token) return;
    const res = await fetch(`${SERVER_API_URL}/api/starmap/markers/sync`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ owner: who, changes: [] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return;
    const got = ownMarkers(await res.json(), Date.now());
    if (who === owner) list = got;
  } catch {
    // out of reach: the last list stays
  } finally {
    asking = false;
  }
}

/** What is known now; a fresh list is fetched behind it. Nothing for somebody signed out. */
export function myMarkers(now: number): OwnMarker[] {
  const who = getLoggedInUser()?.userId ?? '';
  if (who !== owner) {
    owner = who;
    list = [];
    askedAt = -Infinity;
  }
  if (who && !asking && now - askedAt >= EVERY_MS) {
    askedAt = now;
    void read(who);
  }
  return list.filter((m) => !m.until || m.until > now);
}
