/** What the main process sends to the native Telemetry page (pure types, shared with the renderer). */
import type { LiveKit } from '../../electron/modules/kit-store';
import type { Obj } from './live-model';
import type { BoardLastShip, LastShip } from './last-ship';
import type { Trip, TripPlace } from './trip';

export type TelemetryPageStatus = 'disabled' | 'waiting_for_game' | 'passphrase_needed' | 'connected' | 'streaming';

export type PageEvent = {
  id: string;
  type: string;
  at: string;
  severity?: string;
  summary: string;
  data?: Obj;
  context?: Obj;
  vehicle?: { name?: string; className?: string };
  category?: string;
};

/** One sample per second while the game streams: [epoch s, speed, hull %, shields %, health %, heart rate, altitude]. */
export type TrendSample = [number, number | null, number | null, number | null, number | null, number | null, number | null];

/** Said while a refused passphrase may only be a new one the game has not saved yet. */
export const PASSPHRASE_WAITING = "Waiting for the game's passphrase.";

/** Why there is nothing to show, in the order the player can fix it. */
export type PageSetup = {
  gameRunning: boolean;
  /** Telemetry switched on for the channel being played (user.cfg or the game's own switch); null = not known yet. */
  cfgEnabled: boolean | null;
  /** The game has saved a passphrase (or user.cfg names one); null = not known yet. Never the passphrase itself. */
  passphrase?: boolean | null;
  /** False: Star Citizen's folder is nowhere we look, so nothing of the game can be read. */
  folderFound?: boolean;
  error: string | null;
};

/** New in 5.0.205. Shown on this PC only (electron/modules/telemetry/local-telemetry.ts). */
export type LocalPageData = {
  quantum: {
    phase: 'unknown' | 'off' | 'idle' | 'aligning' | 'travelling' | 'cooldown';
    /** 0..100 */
    spool: number;
    calibration: number;
  } | null;
  trip: Trip | null;
  /** Widest place first (system, star, planet, city). */
  where: { path: TripPlace[]; law: string; armistice: boolean } | null;
  operator: string;
  /** null = not known. */
  crime: number | null;
  /** Title '' = a contract is tracked but its details were sent before the client was listening. */
  contract: { title: string; from: string; step: string; done: number; total: number; endsAt: number | null } | null;
  game: { stage: string; menu: boolean; mode: string } | null;
  /** The ship you got out of; null while aboard or with none to show. */
  lastShip?: LastShip | null;
};

export type TelemetryPageFrame = {
  /** PC clock, epoch ms */
  at: number;
  status: TelemetryPageStatus;
  channel: string;
  fps: number;
  /** Fresh sections only (actor / vehicle / weapons). */
  snapshot: Obj;
  /** Only on your own page; another player's telemetry never has it. */
  local: LocalPageData | null;
  /** Epoch ms of the last game frame; 0 = none this session. */
  lastFrameAt: number;
  setup: PageSetup;
  /** Present only when they changed since the last frame sent to this window. */
  events?: PageEvent[];
  trend?: TrendSample[];
};

/** Another player whose telemetry the server already lets this user see (org live board). */
/** `org` '' = from your party: `userId` is then the party board's id for them. */
export type TelemetryPerson = { userId: string; username: string; org: string; ship: string; receivedAt: string };

/** Your own gear as last seen, and when (epoch ms). Kept on this PC only. */
export type LastWorn = { at: number; kit: LiveKit };

export type PersonFrame =
  | { ok: true; person: TelemetryPerson; live: { userId: string; username?: string; clientId: string; snapshot: Obj; capturedAt: string; receivedAt: string; fps?: number; channel?: string; gear?: unknown }; events: PageEvent[]; /** Their gear, when they share it. */ kit?: LiveKit;
      /** Their place and jump, when they share their location with this viewer (person-trip.ts). */
      place?: TripPlace & { near?: true };
      trip?: Trip;
      /** The ship they got out of, while on foot; `live` = somebody aboard still reports. */
      lastShip?: BoardLastShip & { live: boolean } }
  /** offline = no answer at all; server-error = it answered with an HTTP error (`status`). */
  | { ok: false; reason: 'offline' | 'server-error' | 'signed-out' | 'no-access' | 'not-live'; status?: number; person: TelemetryPerson | null };
