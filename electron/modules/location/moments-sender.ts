/** Hands a moment to the server, once. A server without the address, or one that is away, just misses it. */
import { getAuthStatus, getFreshAccessToken } from '../auth-manager';
import { SERVER_API_URL } from '../server-config';
import type { Moment } from '../../../shared/location/moments';

export async function sendMoment(moment: Moment): Promise<void> {
  const owner = getAuthStatus().userId;
  const token = owner ? await getFreshAccessToken() : null;
  if (!token) return;
  await fetch(`${SERVER_API_URL}/api/starmap/moments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, moments: [moment] }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}
