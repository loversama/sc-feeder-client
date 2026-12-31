/**
 * The signed-in player's markers for the compass, and those others share with them. Only reads, except for what a
 * display on this PC does that the player has allowed to (changeMarker, display/acts.ts).
 * Three ways in: the app's own Map page hands its list over the moment it changes, the server says `markers_changed`
 * after a change made anywhere else, and once a minute the list is read in any case.
 */
import { ipcMain } from 'electron';
import { getFreshAccessToken, getLoggedInUser } from '../auth-manager';
import { SERVER_API_URL } from '../server-config';
import { getServerLink } from '../server-connection';
import { handedMarkers, ownMarkers, sharedMarkers, type OwnMarker } from '../../../shared/location/own-markers';
import { changeOn, idsShared } from './marker-change';
import { readMarkers, type DisplayMarker } from '../../../shared/display/marker';

const EVERY_MS = 60_000;
/** After a word that something changed: at most one read a second; after a change of the party, one in ten. */
const SOON_MS = 1000;
const PARTY_MS = 10_000;
/** The page sends a change to the server a moment after it shows it: until then the server's list is the older one. */
const HELD_MS = 3000;

let moments: OwnMarker[] = [];
let own: OwnMarker[] = [];
let shared: OwnMarker[] = [];
/** The account's own list as it is kept; null = not read yet. And which of them the party or an org sees. */
let list: DisplayMarker[] | null = null;
let seen = new Set<string>();
let owner = '';
let askedAt = -Infinity;
/** How long after the last read the next one may go; EVERY_MS unless something changed. */
let wait = EVERY_MS;
let heldUntil = 0;
let asking: Promise<void> | null = null;
/** While the first read for a display has not come through. */
const AGAIN_MS = 10_000;
/** When a display last asked for the list, and how long after that it counts as shown. */
let listedAt = -Infinity;
const LISTED_MS = 2 * 60_000;

function account(): string {
  const who = getLoggedInUser()?.userId ?? '';
  if (who !== owner) {
    owner = who;
    moments = own = shared = [];
    list = null;
    seen = new Set();
    askedAt = -Infinity;
    heldUntil = 0;
    wait = EVERY_MS;
  }
  return who;
}

const changed = (within: number) => { wait = Math.min(wait, within); };

async function post(path: string, token: string, body: unknown): Promise<Response> {
  return fetch(`${SERVER_API_URL}/api/starmap/markers/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

async function readOwn(who: string, token: string): Promise<void> {
  const res = await post('sync', token, { owner: who, changes: [] });
  // too many at once: again shortly
  if (res.status === 429) changed(5000);
  if (!res.ok) return;
  const answer = (await res.json()) as { markers?: unknown };
  const got = ownMarkers(answer, Date.now());
  if (who !== owner) return;
  if (Date.now() >= heldUntil || !list) list = readMarkers(answer.markers);
  moments = got.filter((m) => m.until);
  if (Date.now() >= heldUntil) own = got.filter((m) => !m.until);
  else changed(SOON_MS);
}

async function readShared(who: string, token: string): Promise<void> {
  const res = await post('shared', token, { owner: who });
  const refused = res.status === 401 || res.status === 403 || res.status === 409;
  if (res.status === 429) changed(5000);
  if (!res.ok && !refused) return;
  const answer = refused ? {} : ((await res.json()) as { mine?: unknown });
  const got = sharedMarkers(answer);
  if (who !== owner) return;
  seen = idsShared(answer.mine);
  if (Date.now() >= heldUntil) shared = got;
  else changed(SOON_MS);
}

async function read(who: string): Promise<void> {
  try {
    const token = await getFreshAccessToken();
    // out of reach: the last lists stay
    if (token) await Promise.allSettled([readOwn(who, token), readShared(who, token)]);
  } catch {
    // not signed in just now: the same
  }
}

/** For a display that may act: the own list as last read, and a fresh one behind it. Null: the server did not answer. */
export async function listMarkers(): Promise<DisplayMarker[] | null> {
  const who = account();
  // the first display in a while: what the page handed over meanwhile is not in the list
  if (Date.now() - listedAt >= LISTED_MS) changed(SOON_MS);
  listedAt = Date.now();
  if (who && !list) changed(AGAIN_MS);
  myMarkers(Date.now());
  if (!list) await asking; // one read for everybody who asks
  return who === owner && list ? list.map((m) => (seen.has(m.id) ? { ...m, shared: true as const } : m)) : null;
}

/** One own private marker set or taken away (null) by a display that may; a status as in HTTP (marker-change.ts). */
export async function changeMarker(id: string, marker: DisplayMarker | null, may: () => boolean): Promise<number> {
  const who = account();
  const token = who && (await getFreshAccessToken().catch(() => null));
  if (!token || who !== account()) return 401;
  if (!may()) return 403;
  const { status, answer } = await changeOn((path, body) => post(path, token, body), who, id, marker);
  if (answer && who === owner) {
    const got = ownMarkers(answer, Date.now());
    moments = got.filter((m) => m.until);
    own = got.filter((m) => !m.until);
    list = readMarkers((answer as { markers?: unknown }).markers);
  }
  return status;
}

/** What is known now; a fresh list is fetched behind it. Nothing for somebody signed out. */
export function myMarkers(now: number): OwnMarker[] {
  const who = account();
  if (who && !asking && now >= heldUntil && now - askedAt >= wait) {
    askedAt = now;
    wait = EVERY_MS;
    asking = read(who).finally(() => (asking = null));
  }
  return [...moments, ...own, ...shared].filter((m) => !m.until || m.until > now);
}

/** `fromMap`: only the app's own Map page may hand a list over. */
export function initOwnMarkers(fromMap: (frame: Electron.WebFrameMain | null) => boolean): void {
  ipcMain.on('voidlog-map:markers-set', (e, raw: unknown) => {
    if (!fromMap(e.senderFrame)) return;
    const got = handedMarkers(raw, account());
    if (!got) return;
    own = got.own;
    // `list` waits for the server's, as the page leaves the icons out. The page hands over every 30 seconds, changed or
    // not: only somebody with a display that shows markers reads that often.
    if (Date.now() - listedAt < LISTED_MS) changed(SOON_MS);
    shared = got.shared ?? shared;
    heldUntil = Date.now() + HELD_MS;
  });
  const link = getServerLink();
  link.on('authenticated', () => changed(SOON_MS));
  link.onServer('markers_changed', () => changed(SOON_MS));
  // somebody left or joined: what is shared with the party changes with it
  link.onServer('overlay_party', () => changed(PARTY_MS));
  link.onServer('overlay_revoked', () => changed(PARTY_MS));
}
