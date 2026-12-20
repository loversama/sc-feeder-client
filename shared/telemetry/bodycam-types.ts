/**
 * Body cams on the Telemetry page (electron/modules/telemetry/page-bodycams.ts -> BodycamsWidget.vue).
 * Pictures travel as data URLs: the access token never leaves the main process.
 */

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
  /** The server could not be reached; the last people stay listed (see `stale`). */
  | 'offline';

/** The player's own camera, from this app. */
export type SelfCam = { sharing: boolean; live: boolean; viewers: number; stoppedOnWebsite: boolean };

export type CamWall = { status: CamWallStatus; people: CamPerson[]; self: SelfCam | null; stale: boolean };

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
