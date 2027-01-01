/**
 * The link between this app and a VOIDLOG display on the same PC (the iCUE widgets). A display can ask for the things
 * listed in `ASKS`. Only one the player has allowed to in Settings (off for every new display) can also do what `ACTS`
 * lists: the player's own route and own private markers. Nothing reaches other people. No message presses a key, but
 * a route here is like one from the Map page: with automatic position on, the app asks the game where the player is.
 *
 *   ws://localhost:28460/v1, JSON texts; a file is one binary message: the question's id (uint32) + its bytes
 * (`cam`: a JPEG; `gear`: one model of a figure, built on this PC, only while 3D is on).
 * `figure` without `who`: your own; with it: somebody on the party's or an org's board, in the gear they share there.
 * `cams` without `tag`: the party's. `people`: everybody who shares their place with this player (party and orgs), by place
 * of the map; never where exactly.
 *
 * `everyone` is not among `asks`: everybody playing now, for an admin's own display. It is there only while `sees` names it:
 * the server says this account is an admin, and it is switched on for this display in Settings. The server checks the role
 * again for every answer. Else 403.
 *
 *   display -> app   hello { key? }           its key, or none: it wants to be let in
 *                    show { on }              on screen or hidden; hidden gets nothing
 *                    ask { id, what, tag?, who?, file? }    `route` and `markers`: 403 unless it may act
 *                    do { id, what, value }    `route`: the Map page's route or null to end it; `marker`: one own marker,
 *                                              new or changed; `unmark`: the id of one. Answered with `re`:
 *                                              400 refused by the app's rules, 403 not allowed to, 409 others see this
 *                                              marker, or the route leads to a person and is not a display's to end,
 *                                              429 too many, 501 the server cannot do it yet, 507 no room for another
 *                                              marker. Another `rev` of the held route is refused: new route, new id
 *   app -> display   code { code }            shown on both screens while the player decides
 *                    key { key }              let in; the display keeps it, the app keeps only its hash
 *                    ok { app, asks, acts, sees? }   `asks`: what this app answers; from here on data may flow; `acts`: what
 *                                             this display may do now; `sees`: what else it may ask, not there = nothing
 *                    may { acts, sees? }      that has changed
 *                    no { why }               and the link is closed
 *                    me { ... }               your own telemetry (OwnFrame), at most five a second
 *                    re { id, status, body? } the answer to `ask`; status as in HTTP, 0 = the server did not answer
 *
 * A newer app may add fields; one is only taken away under a new path (/v2).
 */
import type { LocalPageData, PageEvent, TelemetryPageStatus } from '../telemetry/page-types';
import type { Obj } from '../telemetry/live-model';

/** Fixed: a widget has to name it when it is installed. */
export const DISPLAY_PORT = 28460;
export const DISPLAY_PATH = '/v1';

export const ASKS = ['orgs', 'org', 'board', 'party', 'cams-on', 'cams', 'cam', 'figure', 'gear', 'people', 'route', 'markers'] as const;
export type Ask = (typeof ASKS)[number];
/** Asks that hold what only a display that may act gets to see. */
export const GATED = ['route', 'markers'] as const;
export type GatedAsk = (typeof GATED)[number];
export const isGated = (what: Ask | See): what is GatedAsk => (GATED as readonly string[]).includes(what);
/** Asks that only an admin's display gets, and only while it is told so. */
export const SEES = ['everyone'] as const;
export type See = (typeof SEES)[number];
export const isSee = (what: Ask | See): what is See => (SEES as readonly string[]).includes(what);
export const ACTS = ['route', 'marker', 'unmark'] as const;
export type Act = (typeof ACTS)[number];
/** The longest text before the key, and after it (a route is up to 32 KB). */
export const TEXT_MAX = 4096;
export const ACT_TEXT_MAX = 40_000;

/** Why a display is not let in. `off` is never said: the port is closed then. */
export type NoWhy = 'pair' | 'busy' | 'removed';

export type OwnFrame = {
  t: 'me';
  /** PC clock, epoch ms */
  at: number;
  status: TelemetryPageStatus;
  /** Telemetry switched on for the channel being played; null = not known. */
  cfg: boolean | null;
  channel: string;
  fps: number;
  lastFrameAt: number;
  name: string;
  /** Another value = another account: what was asked before is not valid any more. '' = signed out. */
  account: string;
  /** The theme the app wears now. */
  look: string;
  /** Your figure (`ask figure`): another value = ask again. */
  figure: string;
  snapshot: Obj;
  local: LocalPageData | null;
  events?: PageEvent[];
};

export type ToDisplay =
  | { t: 'code'; code: string }
  | { t: 'key'; key: string }
  | { t: 'ok'; app: string; asks: readonly Ask[]; acts: readonly Act[]; sees?: readonly See[] }
  | { t: 'may'; acts: readonly Act[]; sees?: readonly See[] }
  | { t: 'no'; why: NoWhy }
  | OwnFrame
  | { t: 're'; id: number; status: number; body?: unknown };

export type FromDisplay = { t: 'hello'; key: string; name: string } | { t: 'show'; on: boolean } | { t: 'ask'; id: number; what: Ask | See; tag: string; who: string; file: string } | { t: 'do'; id: number; what: Act; value: unknown };

/** A message from a display, or null for anything that is not exactly one of these. */
export function readMessage(text: string): FromDisplay | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const word = (v: unknown, re: RegExp): string | null => (v === undefined ? '' : typeof v === 'string' && re.test(v) ? v : null);
  if (m.t === 'hello') {
    const key = word(m.key, /^[A-Za-z0-9_-]{43}$/);
    const name = word(m.name, /^[A-Za-z0-9 ]{0,24}$/);
    return key === null || name === null ? null : { t: 'hello', key, name };
  }
  const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffffffff;
  if (m.t === 'do') return isId(m.id) && ACTS.includes(m.what as Act) && m.value !== undefined ? { t: 'do', id: m.id, what: m.what as Act, value: m.value } : null;
  if (m.t === 'show') return typeof m.on === 'boolean' ? { t: 'show', on: m.on } : null;
  if (m.t === 'ask') {
    const tag = word(m.tag, /^[A-Za-z0-9_-]{1,32}$/);
    const who = word(m.who, /^p[a-z0-9]{16}$/);
    const file = word(m.file, /^[a-z0-9_-]{1,100}(\.[a-z0-9_-]{1,32}){1,3}$/);
    if (tag === null || who === null || file === null || !isId(m.id) || ![...ASKS, ...SEES].includes(m.what as Ask)) return null;
    return { t: 'ask', id: m.id, what: m.what as Ask | See, tag, who, file };
  }
  return null;
}

/** What Settings shows. */
export type DisplayState = {
  on: boolean;
  /** Something could not be opened, in words; '' = all well. */
  problem: string;
  pairing: boolean;
  waiting: { id: number; name: string; code: string }[];
  /** The server says this account is an admin: only then can `everyone` be switched on. */
  admin: boolean;
  /** `acts`: may set the route and own markers. `everyone`: may ask for the admin map list, switched on by this account. */
  displays: { id: string; name: string; addedAt: number; connected: boolean; acts: boolean; everyone: boolean }[];
};
