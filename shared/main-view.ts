/**
 * The main window's sections and what its content area is doing (pure; shared by main and renderer).
 *
 * Telemetry is drawn by the client. Every other section is a page of voidlog.gg in one WebContentsView
 * that stays alive while you are elsewhere. That view always paints above the window's own page, so it is
 * shown only when there is really something in it; loading and error states are the window's own.
 */
export const WEB_SECTIONS = ['profile', 'leaderboard', 'map', 'events', 'stats', 'missions', 'wiki', 'my-orgs', 'profile-settings'] as const;
/**
 * The Leaderboard is out of the app's menus for now (the website keeps it). `true` puts it back in the
 * window's bar, the feed and the tray; a link or a remembered section opens the page either way.
 */
export const LEADERBOARD_IN_MENUS: boolean = false;
export type WebSection = (typeof WEB_SECTIONS)[number];
/** `whats-new`: the news of this version, drawn by the client; in no menu. */
export type MainSection = 'telemetry' | 'whats-new' | WebSection;

export const isWebSection = (s: unknown): s is WebSection => (WEB_SECTIONS as readonly unknown[]).includes(s);
export const isMainSection = (s: unknown): s is MainSection => s === 'telemetry' || s === 'whats-new' || isWebSection(s);

/** `offline` = this PC has no connection; `server` = the website failed; `timeout` = no answer in time. */
/** `internal` = the view itself could not be made; `missing` = the website has no page for this tab. */
export type WebProblem = 'offline' | 'server' | 'timeout' | 'internal' | 'missing';
export type WebPhase =
  | 'idle' // nothing loaded yet
  | 'loading' // first load: the window shows a skeleton
  | 'slow' // still loading after a while: say so
  | 'ready'
  | 'error';

export type MainViewState = {
  section: MainSection;
  /** Goes up each time a section is opened from anywhere, also when it is the same one: search closes. */
  opened: number;
  /** The page was opened from Telemetry (a gear row): the bar offers the way back. */
  back?: boolean;
  web: { phase: WebPhase; problem: WebProblem | null; /** moving to another page while the last one stays on screen */ busy: boolean };
};

/** Site path of a section. `user` is the signed-in (or last known) name. */
export function sectionPath(section: WebSection, user: string | null): string {
  switch (section) {
    case 'profile':
      return user ? `/user/${encodeURIComponent(user)}` : '/profile';
    case 'profile-settings':
      return '/settings';
    default:
      return `/${section}`;
  }
}

/** The map at a place (an id of shared/places), or null for anything that is not one. */
export const placePath = (id: unknown): string | null => (typeof id === 'string' && /^[\w .'()-]{1,100}$/.test(id) ? `/map?location=${encodeURIComponent(id)}` : null);

/** The first part of the address of the pages that belong to a tab with another name. */
const UNDER: Record<string, WebSection> = {
  mission: 'missions', contracts: 'missions',
  orgs: 'my-orgs',
  ship: 'wiki', ships: 'wiki', weapon: 'wiki', weapons: 'wiki', armour: 'wiki', blueprint: 'wiki', blueprints: 'wiki', npc: 'wiki', npcs: 'wiki', location: 'wiki', locations: 'wiki', item: 'wiki', items: 'wiki', material: 'wiki', materials: 'wiki',
};

/** Which tab a page of the site belongs to; null = none in particular (keep the current one). */
export function sectionOfUrl(url: string): WebSection | null {
  let path: string;
  try {
    path = new URL(url, 'https://voidlog.gg').pathname;
  } catch {
    return null;
  }
  const first = path.split('/')[1] ?? '';
  if (first === '' || first === 'user' || first === 'profile') return 'profile';
  if (first === 'settings') return 'profile-settings';
  if (first === 'event') return 'events';
  if (Object.prototype.hasOwnProperty.call(UNDER, first)) return UNDER[first];
  return isWebSection(first) ? first : null;
}

/** The pages the Telemetry page may open besides gear: your party, proving your handle, and one org's overlay layout. */
export const isPeoplePage = (p: unknown): p is string => typeof p === 'string' && (p === '/party' || p === '/settings/account' || /^\/orgs\/[A-Za-z0-9_-]{1,32}\?tab=overlay$/.test(p));

/** The website's page of one event: exactly its id. */
export const isEventPage = (p: unknown): p is string => typeof p === 'string' && /^\/event\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p);

/** The pages a name in the feed, the timeline or an event's details may open. */
export const isWikiPage = (p: unknown): p is string => typeof p === 'string' && /^\/(ship|weapon|armour|item|material|npc|mission|blueprint|location|user|orgs)\/[A-Za-z0-9_.%-]{1,120}$/.test(p) && !p.includes('..');

/** A website address without what the app adds to load it: safe to hand to the player's browser. */
export function withoutAppParams(url: string): string {
  const u = new URL(url);
  for (const k of ['source', 'embedded', 'auth']) u.searchParams.delete(k);
  return u.href;
}

/** Only a path on our own site may be opened in the view. */
export function safeSitePath(p: unknown): string | null {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || p.length > 500) return null;
  try {
    const u = new URL(p, 'https://voidlog.gg');
    return u.origin === 'https://voidlog.gg' ? u.pathname + u.search : null;
  } catch {
    return null;
  }
}

/** Chromium net errors that mean "this PC is not connected" rather than "the site is down". */
const OFFLINE_ERRORS = new Set([-21 /* network changed */, -105 /* name not resolved */, -106 /* disconnected */, -109 /* unreachable */, -137 /* dns */]);
const ABORTED = -3;

export function problemFromError(code: number, online: boolean): WebProblem | null {
  if (code === ABORTED || code === 0) return null;
  if (!online || OFFLINE_ERRORS.has(code)) return 'offline';
  return code === -7 || code === -118 ? 'timeout' : 'server';
}

/**
 * A page that did arrive: 5xx means the site (or the proxy in front of it) is down. 4xx is the site's own
 * page, except where it is the Org tab's own address: that one gets this window's message and Try again.
 */
export function problemFromStatus(status: number, url = ''): WebProblem | null {
  if (status >= 500) return 'server';
  return status === 404 && /\/my-orgs\/?($|\?)/.test(url) ? 'missing' : null;
}

/** A page kept in the background this long is loaded afresh when it is shown again. */
export const STALE_PAGE_MS = 30 * 60_000;

/** Wait before trying again by itself: 10 s, 20 s, 40 s, then every minute. */
export const retryDelay = (attempt: number) => Math.min(60_000, 10_000 * 2 ** Math.min(attempt, 5));
