/**
 * The position for the server (LIVE-LOCATION format): at most once a second, only when it changed, again every 10 s
 * while it does not, cleared when it ends. Only while telemetry is shared. No Electron import.
 */
import type { PlaceKind } from '../../../shared/location/after-jump';
import type { LivePosition } from '../../../shared/location/carry';

export const MIN_EVERY_MS = 1000;
export const KEEP_EVERY_MS = 10_000;
/** After a refusal (old server, not shared, map telemetry off). */
export const REFUSED_MS = 60_000;
/** Beyond this nothing is sent: a smaller number than the truth would be a false ±. */
export const MAX_SENT_ERROR = 1_000_000;
/**
 * Why there is no position. 'off' (a switch), 'closed' (the game or the app) and 'jump' mean what the server holds is
 * to go at once; 'none' is only nothing new, and it may carry on for a while.
 */
export type Gone = 'off' | 'closed' | 'jump' | 'none';

export type Position = {
  at: string;
  fixAt: string;
  estimate: boolean;
  system: string;
  body?: string;
  lat?: number;
  lon?: number;
  alt?: number;
  space?: { x: number; y: number; z: number };
  heading?: number;
  speed?: number;
  /** m/s upwards, whole. */
  climb?: number;
  /** See shared/location/advance.ts: where the point moves along (absent = held) and how fast the ± grows. */
  course?: number;
  drift?: number;
  /** Open space: m/s in the frame of `space`, from two readings. */
  vx?: number;
  vy?: number;
  vz?: number;
  error: number;
  place?: string;
  mode?: 'ship' | 'foot';
  /** Absent: from a reading. Else where the player could last be (shared/location/after-jump.ts). */
  kind?: PlaceKind;
};

export type Source = {
  kind?: PlaceKind;
  near?: string[];
  position: LivePosition;
  /** The point itself, for a reading in open space. */
  point: { x: number; y: number; z: number };
  heading: number | null;
  speed: number | null;
  aboard: boolean;
  climb?: number;
  course?: number;
  drift?: number;
  velocity?: { x: number; y: number; z: number };
} | null;

const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

export function positionOf(s: NonNullable<Source>, now: number): Position | null {
  const p = s.position;
  if (!['stanton', 'pyro', 'nyx'].includes(p.system) || p.error > MAX_SENT_ERROR) return null;
  return {
    at: new Date(now).toISOString(),
    fixAt: new Date(p.fixAt).toISOString(),
    estimate: p.estimate,
    system: p.system,
    ...(p.bodyId
      ? { body: p.bodyId, lat: round(p.lat, 6), lon: round(p.lon, 6), alt: Math.round(p.height) }
      : { space: { x: Math.round(s.point.x), y: Math.round(s.point.y), z: Math.round(s.point.z) } }),
    ...(s.velocity && !p.bodyId ? { vx: Math.round(s.velocity.x), vy: Math.round(s.velocity.y), vz: Math.round(s.velocity.z) } : {}),
    ...(s.heading !== null ? { heading: round(s.heading, 1) } : {}),
    ...(s.speed !== null ? { speed: Math.round(s.speed) } : {}),
    ...(s.climb !== undefined && s.aboard ? { climb: Math.max(-2500, Math.min(2500, Math.round(s.climb))) } : {}),
    ...(s.course !== undefined && p.bodyId ? { course: round(s.course, 1), drift: s.drift } : {}),
    error: p.error,
    ...(p.near ? { place: p.near.id } : {}),
    mode: s.aboard ? 'ship' : 'foot',
    ...(s.kind ? { kind: s.kind } : {}),
  };
}

export class PositionSender {
  /** What the server holds from us: its content without the time, and when it went. */
  #sent: { body: string; at: number } | null = null;
  /** The server was told "nothing new" and may still hold us. */
  #held = false;
  #quietUntil = 0;

  constructor(private send: (position: Position | null, onRefused: () => void, reason?: Gone) => boolean) {}

  tick(source: Source, shared: boolean, now: number, gone: Gone = 'none'): void {
    if (now < this.#quietUntil) return;
    const position = shared && source ? positionOf(source, now) : null;
    const refused = () => {
      this.#quietUntil = now + REFUSED_MS;
      this.#sent = null;
    };
    if (!position) {
      // told once, and again when "nothing new" turns into something that ends it; if it cannot go now, try again
      if ((this.#sent || (this.#held && gone !== 'none')) && this.send(null, refused, gone)) {
        this.#held = gone === 'none';
        this.#sent = null;
      }
      return;
    }
    if (this.#sent && now - this.#sent.at < MIN_EVERY_MS) return;
    const { at: _at, ...content } = position;
    const body = JSON.stringify(content);
    if (this.#sent && body === this.#sent.body && now - this.#sent.at < KEEP_EVERY_MS) return;
    if (this.send(position, refused)) this.#sent = { body, at: now };
  }
}
