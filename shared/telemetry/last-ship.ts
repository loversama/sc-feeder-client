import { shipNames } from './live-model';
/** The ship you left, as it was then. Kept on this PC, for your own page only. */
export type LastShip = {
  /** The vehicle section of the last frame aboard (read with buildShip). */
  vehicle: Record<string, unknown>;
  /** The place you left it, '' = not known. */
  place: string;
  /** Epoch ms. */
  leftAt: number;
  /** Epoch ms the game reported it destroyed; null = not reported. */
  destroyedAt: number | null;
};

/** "Destroyed" is said this long, then the ship is gone from the page. */
export const DESTROYED_SHOWN_MS = 5 * 60_000;

/** The ship you left, as somebody still aboard sends it now. Only when the server says it is that very ship. */
export type LiveShip = {
  /** Their vehicle section (read with buildShip). */
  vehicle: Record<string, unknown>;
  /** Who is aboard and shares it; '' = seat or role not known. */
  crew: { name: string; seat: string; role: string }[];
  /** Whose telemetry a click opens; null = nobody's can be (party only). */
  person: { userId: string; username: string; org: string; ship: string; receivedAt: string } | null;
};

/** The ship another player got out of, as a board sends it (server: `lastShip`), made safe to show. */
export type BoardLastShip = {
  /** The same key as the board's players': somebody live with it = the ship still reports. */
  shipKey: string;
  name: string;
  className: string;
  /** 0..100, null = none. */
  hull: number | null;
  shields: number | null;
  faces: number[];
  /** Epoch ms; 0 = not known. */
  leftAt: number;
  lost: boolean;
  place: { id: string; name: string } | null;
};

const text = (v: unknown, max = 96) => (typeof v === 'string' ? v.slice(0, max) : '');
const pct = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null);

export function lastShipFromBoard(raw: unknown): BoardLastShip | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const name = text(s.name);
  if (!name) return null;
  const place = s.place as { id?: unknown; name?: unknown } | null | undefined;
  return {
    shipKey: text(s.shipKey),
    // the server may send the game's own name (DRAK_Cutlass_Black): in words, as everywhere else
    name: shipNames(text(s.className) || name, name).model,
    className: text(s.className),
    hull: pct(s.hull),
    shields: pct(s.shields),
    faces: Array.isArray(s.faces) ? s.faces.slice(0, 8).map((f) => pct(f) ?? 0) : [],
    leftAt: Date.parse(text(s.leftAt)) || 0,
    lost: s.lost === true,
    place: place && text(place.id) ? { id: text(place.id), name: text(place.name) } : null,
  };
}

/** "14m", "3h"; '' when the time is not known. */
export function shortAge(at: number, now: number): string {
  if (!at) return '';
  const min = Math.max(0, Math.floor((now - at) / 60_000));
  return min < 1 ? 'now' : min < 120 ? `${min}m` : `${Math.floor(min / 60)}h`;
}
