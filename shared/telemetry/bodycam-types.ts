/**
 * Body cams on the Telemetry page (electron/modules/telemetry/page-bodycams.ts -> BodycamsWidget.vue).
 * Pictures travel as data URLs: the access token never leaves the main process.
 */

import type { Row } from './live-model';

/**
 * Vitals under a cam card: only from the live telemetry the player already shares with you (the org boards).
 * Null on a card = they share the cam but not their telemetry ("vitals not shared").
 */
export type CamVitals = {
  condition: 'ok' | 'downed' | 'dead';
  /** When downed / dead started (ISO), if known. */
  conditionAt: string | null;
  health: number | null;
  oxygen: number | null;
  /** BPM; null when the game sends none. */
  heartRate: number | null;
  /** 'In ship' | 'On foot' | 'EVA' | 'Seated' | 'Unknown' */
  status: string;
  /** Ship or vehicle model when aboard. */
  ship: string;
  /** Seat role, e.g. Pilot. */
  role: string;
  /** Telemetry freshness. */
  signal: 'ok' | 'warn' | 'lost';
};

/** A board row -> what a cam card shows. */
export function camVitals(r: Row): CamVitals {
  return {
    condition: r.condition,
    conditionAt: r.conditionAt,
    health: r.health,
    oxygen: r.oxygen,
    heartRate: r.heartRate > 0 ? Math.round(r.heartRate) : null,
    status: r.status,
    ship: r.ship?.name || r.vehicle?.name || '',
    role: r.role,
    signal: r.signal,
  };
}

/** One org mate who shares their body cam with this player (the server decides who is listed). */
export type CamPerson = {
  /** Opaque user id from the server's listing. */
  userId: string;
  /** The org the still and the live view come from (access is checked per org). */
  org: string;
  username: string;
  /** Ship model from the live board, when the player also shares telemetry ('' = unknown). */
  ship: string;
  /** Age of the still when it was listed, ms (the widget counts on from `listedAt`). */
  ageMs: number;
  listedAt: number;
  /** JPEG data URL of the newest still; null while it loads. */
  image: string | null;
  /** The player allows live view. */
  canLive: boolean;
  /** From their shared live telemetry; null = not shared with you. */
  vitals: CamVitals | null;
};

export type CamWallStatus =
  /** Not signed in: nothing is asked of the server. */
  | 'signed-out'
  /** First listing on its way. */
  | 'loading'
  | 'ready'
  /** The server's body-cam feature is off. */
  | 'disabled'
  /** Signed in but not a verified member of any org. */
  | 'no-orgs'
  /** No answer from the server; the last people stay listed (see `stale`). */
  | 'offline'
  /** The server answered with an error (`httpStatus`); the last people stay listed. */
  | 'server-error';

/** The player's own camera, from this app. */
export type SelfCam = { sharing: boolean; live: boolean; viewers: number; stoppedOnWebsite: boolean };

export type CamWall = { status: CamWallStatus; people: CamPerson[]; self: SelfCam | null; stale: boolean; httpStatus?: number };

export type CamLiveStatus = 'connecting' | 'live' | 'ended' | 'error';
export type CamLive = {
  userId: string;
  status: CamLiveStatus;
  /** Newest live frame (JPEG data URL). */
  image: string | null;
  /** Local time of the newest frame (or of the accepted watch): a stall shows after a few seconds. */
  lastFrameAt: number | null;
  message: string;
};

export const CAM_STALE_MS = 60_000;
export const CAM_STALL_MS = 4000;

/** Server answers -> what the player reads (the same wording as the website's org page). */
export const LIVE_ERRORS: Record<string, string> = {
  disabled: 'Live view is switched off on the server.',
  forbidden: 'Only verified members of this org can watch.',
  'not available': 'This player is not sharing a live view right now.',
  'too many viewers': 'This stream already has the most viewers allowed.',
  'too many streams': 'Too many live views are running. Try again in a moment.',
  'too many watches': 'You are watching the most live views allowed at once. Stop one to start another.',
  'try again later': 'You watched this player a moment ago. Wait a little, then try again.',
  'rate limited': 'Too many requests. Wait a moment, then try again.',
};
export const LIVE_ENDED: Record<string, string> = {
  stopped: 'They stopped sharing.',
  'time-limit': 'The viewing time limit was reached. You can start it again.',
  removed: 'You are no longer allowed to watch this.',
  'sharer-left': 'They went offline.',
  'not-shared': 'They no longer share their camera with you.',
  hidden: 'Stopped.',
  disconnected: 'Connection lost. Start the live view again.',
  'signed-out': 'Signed out.',
};
export const liveError = (e: unknown): string =>
  typeof e === 'string' && /^too many (live views|watches)/.test(e) ? LIVE_ERRORS['too many watches'] : LIVE_ERRORS[String(e ?? '')] ?? 'The live view could not be started.';

/**
 * How the Body cams widget fills its box: the column count that makes `n` 16:9 tiles as large as possible in
 * `w` x `h` (gap between tiles). With live open, the live picture takes what it can (16:9, leaving at least
 * `stripMin` for the others) and the tiles fill the rest: a strip in landscape, a grid below it in portrait.
 */
export function fitTiles(n: number, w: number, h: number, gap = 6): { cols: number; tileW: number } {
  if (n <= 0 || w <= 0 || h <= 0) return { cols: 1, tileW: Math.max(0, w) };
  let best = { cols: 1, tileW: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const byW = (w - gap * (cols - 1)) / cols;
    const byH = ((h - gap * (rows - 1)) / rows) * (16 / 9);
    const tileW = Math.floor(Math.min(byW, byH));
    if (tileW > best.tileW) best = { cols, tileW };
  }
  return best;
}

export function liveSplit(n: number, w: number, h: number, opts: { bar?: number; gap?: number; stripMin?: number } = {}): { liveH: number; grid: { cols: number; tileW: number } } {
  const bar = opts.bar ?? 30;
  const gap = opts.gap ?? 8;
  const stripMin = n ? (opts.stripMin ?? Math.max(80, Math.min(160, h * 0.18))) : 0;
  const liveH = Math.max(120, Math.min((w * 9) / 16, h - bar - (n ? gap + stripMin : 0)));
  const rest = h - liveH - bar - gap;
  return { liveH: Math.floor(liveH), grid: fitTiles(n, w, Math.max(stripMin, rest)) };
}

/**
 * Portrait cam cards (16:9 picture over a vitals block `vitalsH` high): the column count that makes `n` cards as
 * wide as possible in `w` x `h`. A portrait window gets more columns of narrower cards, a landscape one rows.
 * `fixedW` (the size slider) wins when set: as many columns as fit, the rest scrolls.
 */
export function fitCards(n: number, w: number, h: number, vitalsH: number, gap = 8, fixedW = 0): { cols: number; cardW: number } {
  if (n <= 0 || w <= 0) return { cols: 1, cardW: Math.max(0, w) };
  if (fixedW > 0) {
    const cardW = Math.min(fixedW, w);
    return { cols: Math.max(1, Math.min(n, Math.floor((w + gap) / (cardW + gap)))), cardW };
  }
  let best = { cols: 1, cardW: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const byW = (w - gap * (cols - 1)) / cols;
    const byH = (((h - gap * (rows - 1)) / rows - vitalsH) * 16) / 9;
    const cardW = Math.floor(Math.min(byW, byH, 760));
    if (cardW > best.cardW) best = { cols, cardW };
  }
  // never so small that the card is unreadable: then scroll instead
  if (best.cardW < 150) return { cols: Math.max(1, Math.floor((w + gap) / (150 + gap))), cardW: 150 };
  return best;
}
