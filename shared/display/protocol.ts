/**
 * The link between this app and a VOIDLOG display on the same PC (the iCUE widgets). Read-only: a display can ask
 * for the things listed in `ASKS` and nothing else; there is no message that changes, sends or presses anything.
 *
 *   ws://localhost:28460/v1, JSON texts; a file is one binary message: the question's id (uint32) + its bytes
 * (`cam`: a JPEG; `gear`: one model of a figure, built on this PC, only while 3D is on).
 * `figure` without `who`: your own; with it: somebody on the party's or an org's board, in the gear they share there.
 * `cams` without `tag`: the party's. `people`: everybody who shares their place with this player (party and orgs), by place
 * of the map; never where exactly.
 *
 *   display -> app   hello { key? }           its key, or none: it wants to be let in
 *                    show { on }              on screen or hidden; hidden gets nothing
 *                    ask { id, what, tag?, who?, file? }
 *   app -> display   code { code }            shown on both screens while the player decides
 *                    key { key }              let in; the display keeps it, the app keeps only its hash
 *                    ok { app, asks }         `asks`: what this app answers; from here on data may flow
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

export const ASKS = ['orgs', 'org', 'board', 'party', 'cams-on', 'cams', 'cam', 'figure', 'gear', 'people'] as const;
export type Ask = (typeof ASKS)[number];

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
  | { t: 'ok'; app: string; asks: readonly Ask[] }
  | { t: 'no'; why: NoWhy }
  | OwnFrame
  | { t: 're'; id: number; status: number; body?: unknown };

export type FromDisplay = { t: 'hello'; key: string; name: string } | { t: 'show'; on: boolean } | { t: 'ask'; id: number; what: Ask; tag: string; who: string; file: string };

/** A message from a display, or null for anything that is not exactly one of the three. */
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
  if (m.t === 'show') return typeof m.on === 'boolean' ? { t: 'show', on: m.on } : null;
  if (m.t === 'ask') {
    const tag = word(m.tag, /^[A-Za-z0-9_-]{1,32}$/);
    const who = word(m.who, /^p[a-z0-9]{16}$/);
    const file = word(m.file, /^[a-z0-9_-]{1,100}(\.[a-z0-9_-]{1,32}){1,3}$/);
    if (tag === null || who === null || file === null || !Number.isInteger(m.id) || (m.id as number) < 0 || (m.id as number) > 0xffffffff || !ASKS.includes(m.what as Ask)) return null;
    return { t: 'ask', id: m.id as number, what: m.what as Ask, tag, who, file };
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
  displays: { id: string; name: string; addedAt: number; connected: boolean }[];
};
