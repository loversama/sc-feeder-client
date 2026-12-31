/**
 * What a display may do once the player has allowed that display to: the player's own route and own private markers.
 * Nothing here reaches the game, other people, or a marker that others see. No Electron import.
 */
import { isMarkerId, readMarker, type DisplayMarker } from '../../../shared/display/marker';
import type { Act } from '../../../shared/display/protocol';
import type { Answer } from './answers';

export type ActDeps = {
  isSignedIn: () => boolean;
  /** The route held now, or null; one to a person is not told. */
  route: () => { route: unknown; step: number; status: string } | null;
  /** As from the app's own Map page: 'bad' = refused by its rules, 'soon' = too quickly after the last. */
  setRoute: (route: unknown) => 'ok' | 'bad' | 'soon';
  /** The account's own markers; null = the server did not answer. */
  markers: () => Promise<DisplayMarker[] | null>;
  /** `may` is asked again right before anything is sent. Answers a status as in HTTP. */
  change: (id: string, marker: DisplayMarker | null, may: () => boolean) => Promise<number>;
  now?: () => number;
};

/** Changes of markers, all displays together. The server takes 20 a minute, the app's own reading included. */
const CHANGES = 10;
const PER_MS = 60_000;

export class DisplayActs {
  #d: ActDeps;
  #at: number[] = [];
  constructor(d: ActDeps) {
    this.#d = d;
  }

  async read(what: 'route' | 'markers'): Promise<Answer> {
    if (what === 'route') return { status: 200, body: this.#d.route() };
    if (!this.#d.isSignedIn()) return { status: 401 };
    const markers = await this.#d.markers();
    return markers ? { status: 200, body: { markers } } : { status: 502 };
  }

  async act(what: Act, value: unknown, may: () => boolean): Promise<Answer> {
    if (!may()) return { status: 403 };
    if (what === 'route') {
      if ((value as any)?.target?.kind === 'person') return { status: 400 };
      return { status: { ok: 200, bad: 400, soon: 429 }[this.#d.setRoute(value)] };
    }
    if (!this.#d.isSignedIn()) return { status: 401 };
    const marker = what === 'marker' ? readMarker(value) : null;
    const id = what === 'marker' ? marker?.id : value;
    if (!isMarkerId(id)) return { status: 400 };
    const now = (this.#d.now ?? Date.now)();
    this.#at = this.#at.filter((t) => now - t < PER_MS);
    if (this.#at.length >= CHANGES) return { status: 429 };
    this.#at.push(now);
    return { status: await this.#d.change(id, marker, may) };
  }
}
