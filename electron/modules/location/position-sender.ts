/**
 * The position for the server (LIVE-LOCATION format): at most once a second, only when it changed, again every 10 s
 * while it does not, cleared when it ends. Only while telemetry is shared. No Electron import.
 */
import type { LivePosition } from '../../../shared/location/carry';

export const MIN_EVERY_MS = 1000;
export const KEEP_EVERY_MS = 10_000;
/** After a refusal (old server, not shared, map telemetry off). */
export const REFUSED_MS = 60_000;
/** The server refuses a bigger ± as a whole, and so would hide somebody who has been in open space for long. */
export const MAX_SENT_ERROR = 100_000;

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
  error: number;
  place?: string;
  mode?: 'ship' | 'foot';
};

export type Source = {
  position: LivePosition;
  /** The point itself, for a reading in open space. */
  point: { x: number; y: number; z: number };
  heading: number | null;
  speed: number | null;
  aboard: boolean;
} | null;

const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

export function positionOf(s: NonNullable<Source>, now: number): Position | null {
  const p = s.position;
  if (!['stanton', 'pyro', 'nyx'].includes(p.system)) return null;
  return {
    at: new Date(now).toISOString(),
    fixAt: new Date(p.fixAt).toISOString(),
    estimate: p.estimate,
    system: p.system,
    ...(p.bodyId
      ? { body: p.bodyId, lat: round(p.lat, 6), lon: round(p.lon, 6), alt: Math.round(p.height) }
      : { space: { x: Math.round(s.point.x), y: Math.round(s.point.y), z: Math.round(s.point.z) } }),
    ...(s.heading !== null ? { heading: round(s.heading, 1) } : {}),
    ...(s.speed !== null ? { speed: Math.round(s.speed) } : {}),
    error: Math.min(p.error, MAX_SENT_ERROR),
    ...(p.near ? { place: p.near.id } : {}),
    mode: s.aboard ? 'ship' : 'foot',
  };
}

export class PositionSender {
  /** What the server holds from us: its content without the time, and when it went. */
  #sent: { body: string; at: number } | null = null;
  #quietUntil = 0;

  constructor(private send: (position: Position | null, onRefused: () => void) => boolean) {}

  tick(source: Source, shared: boolean, now: number): void {
    if (now < this.#quietUntil) return;
    const position = shared && source ? positionOf(source, now) : null;
    const refused = () => {
      this.#quietUntil = now + REFUSED_MS;
      this.#sent = null;
    };
    if (!position) {
      // clear once; if it cannot go now, try again
      if (this.#sent && this.send(null, refused)) this.#sent = null;
      return;
    }
    if (this.#sent && now - this.#sent.at < MIN_EVERY_MS) return;
    const { at: _at, ...content } = position;
    const body = JSON.stringify(content);
    if (this.#sent && body === this.#sent.body && now - this.#sent.at < KEEP_EVERY_MS) return;
    if (this.send(position, refused)) this.#sent = { body, at: now };
  }
}
