/**
 * What a display may do once the player has allowed that display to: the player's own route and own private markers.
 * Nothing here reaches other people or a marker that others see. A route makes the app ask the game for the position as
 * one from the Map page does, within the app's own limits (location/auto-ask.ts). No Electron import.
 */
import { isMarkerId, readMarker, type DisplayMarker } from '../../../shared/display/marker';
import type { Act } from '../../../shared/display/protocol';
import type { Answer } from './answers';

export type ActDeps = {
  isSignedIn: () => boolean;
  /** The route held now, or null; one to a person is not told. */
  route: () => { route: unknown; step: number; status: string } | null;
  /** As from the app's own Map page: 'bad' = refused by its rules, 'soon' = too quickly after the last, 'person' = one to a person is
   *  not a display's to end (it never sees it); a new one takes its place, as on the Map page. */
  setRoute: (route: unknown) => 'ok' | 'bad' | 'soon' | 'person';
  /** The account's own markers; null = the server did not answer. */
  markers: () => Promise<DisplayMarker[] | null>;
  /** `may` is asked again right before anything is sent. Answers a status as in HTTP. */
  change: (id: string, marker: DisplayMarker | null, may: () => boolean) => Promise<number>;
  now?: () => number;
};

/** Changes of markers, all displays together. The server takes 20 a minute, the app's own reading included. */
const CHANGES = 10;
/** New routes, all displays together: each one makes the app want a fresh position. */
const ROUTES = 10;
const PER_MS = 60_000;

export class DisplayActs {
  #d: ActDeps;
  #at: number[] = [];
  #routes: number[] = [];
  constructor(d: ActDeps) {
    this.#d = d;
  }

  async read(what: 'route' | 'markers'): Promise<Answer> {
    if (what === 'route') return { status: 200, body: this.#d.route() };
    if (!this.#d.isSignedIn()) return { status: 401 };
    const markers = await this.#d.markers();
    return markers ? { status: 200, body: { markers } } : { status: 502 };
  }

  #room(at: number[], most: number): boolean {
    const now = (this.#d.now ?? Date.now)();
    while (at.length && now - at[0] >= PER_MS) at.shift();
    return at.length < most && !!at.push(now);
  }

  async act(what: Act, value: unknown, may: () => boolean): Promise<Answer> {
    if (!may()) return { status: 403 };
    if (what === 'route') {
      if ((value as any)?.target?.kind === 'person') return { status: 400 };
      if (value !== null && !this.#room(this.#routes, ROUTES)) return { status: 429 };
      return { status: { ok: 200, bad: 400, person: 409, soon: 429 }[this.#d.setRoute(value)] };
    }
    if (!this.#d.isSignedIn()) return { status: 401 };
    const marker = what === 'marker' ? readMarker(value) : null;
    const id = what === 'marker' ? marker?.id : value;
    if (!isMarkerId(id)) return { status: 400 };
    if (!this.#room(this.#at, CHANGES)) return { status: 429 };
    return { status: await this.#d.change(id, marker, may) };
  }
}
