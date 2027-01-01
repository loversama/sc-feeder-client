/**
 * What a display may ask for, answered with what the server lets this player see (the same routes the Telemetry page
 * reads). The sign-in stays here. Several widgets on one screen ask the same things: the server is asked once.
 */
import { cleanBoard, cleanGear, cleanCams, cleanOrg, cleanOrgs, cleanPeople, type KeyOf } from '../../../shared/display/clean';
import type { Ask, GatedAsk } from '../../../shared/display/protocol';
import type { DisplayFigure } from './figure';
import { PARTY_BOARD } from '../telemetry/page-party-board';

export type Answer = { status: number; body?: unknown; bytes?: Uint8Array };
export type AnswerDeps = {
  isSignedIn: () => boolean;
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  getBytes: (path: string) => Promise<{ status: number; bytes: Uint8Array | null } | null>;
  key: KeyOf;
  /** A class in the game's words. */
  name?: (cls: string) => string;
  /** The player's own figure needs no sign-in: it is from this PC. */
  figure?: Pick<DisplayFigure, 'state' | 'mate' | 'file' | 'forget'>;
  now?: () => number;
};

/** How long an answer is good for everybody who asks. */
type Asked = Exclude<Ask, 'figure' | 'gear' | GatedAsk>;
const KEEP_MS: Record<Asked, number> = { orgs: 60_000, 'cams-on': 60_000, org: 5000, board: 4500, party: 4500, cams: 4500, cam: 4500, people: 4500 };
const REFUSED_MS = 5000;
const BACKOFF_MS = 60_000;
export const STILL_MAX = 96 * 1024;
const KEPT = 64;
/** '' = the party's. */
const camsOf = (tag: string): string => (tag ? `/telemetry/bodycam/org/${encodeURIComponent(tag)}` : '/telemetry/bodycam/party');

export class DisplayAnswers {
  #d: AnswerDeps;
  #now: () => number;
  #kept = new Map<string, { until: number; answer: Promise<Answer> }>();
  /** Whose still a key means, from the last lists of cams: only those can be asked for. */
  #cams = new Map<string, { tag: string; userId: string }>();
  /** The gear people share, by the board that said it: only of those can a figure be asked for. */
  #gear = new Map<string, Map<string, unknown>>();
  #round = 0;

  constructor(d: AnswerDeps) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
  }

  /** Another account, or signed out: nothing of the old one is kept. */
  forget(): void {
    this.#round++;
    this.#kept.clear();
    this.#cams.clear();
    this.#gear.clear();
    this.#d.figure?.forget();
  }

  async ask(what: Exclude<Ask, GatedAsk>, tag: string, who: string, file = ''): Promise<Answer> {
    if (what === 'figure' || what === 'gear') return this.#figure(what, who, file);
    if (!this.#d.isSignedIn()) return { status: 401 };
    const at = this.#now();
    const id = `${what} ${tag.toUpperCase()} ${who}`;
    const had = this.#kept.get(id);
    if (had && had.until > at) return had.answer;
    const round = this.#round;
    const entry = { until: at + KEEP_MS[what], answer: this.#read(what, tag, who) };
    this.#kept.delete(id);
    this.#kept.set(id, entry);
    for (const [k, v] of this.#kept) if (v.until <= at || this.#kept.size > KEPT) this.#kept.delete(k);
    const answer = await entry.answer;
    if (round !== this.#round) return { status: 401 };
    if (answer.status !== 200) entry.until = this.#now() + (answer.status === 429 ? BACKOFF_MS : REFUSED_MS);
    return answer;
  }

  async #figure(what: 'figure' | 'gear', who: string, file: string): Promise<Answer> {
    try {
      if (what === 'figure' && who) {
        const gear = this.#d.isSignedIn() && [...this.#gear.values()].map((b) => b.get(who)).find((g) => g);
        const round = this.#round;
        const body = gear && (await this.#d.figure?.mate(who, gear));
        return body && round === this.#round ? { status: 200, body } : { status: 404 };
      }
      if (what === 'figure') return this.#d.figure ? { status: 200, body: await this.#d.figure.state() } : { status: 404 };
      const bytes = await this.#d.figure?.file(file);
      return bytes ? { status: 200, bytes } : { status: 404 };
    } catch {
      return { status: 502 };
    }
  }

  async #read(what: Asked, tag: string, who: string): Promise<Answer> {
    const { key } = this.#d;
    const org = encodeURIComponent(tag);
    try {
      if (what === 'cam') {
        const cam = this.#cams.get(who);
        if (!cam) return { status: 404 };
        const r = await this.#d.getBytes(`${camsOf(cam.tag)}/${encodeURIComponent(cam.userId)}/frame`);
        if (r?.status !== 200) return { status: r?.status ?? 0 };
        const b = r.bytes;
        return b && b.length <= STILL_MAX && b[0] === 0xff && b[1] === 0xd8 ? { status: 200, bytes: b } : { status: 415 };
      }
      if ((what === 'org' || what === 'board') && !tag) return { status: 400 };
      const path = { orgs: '/overlay/my-orgs', 'cams-on': '/telemetry/bodycam/status', org: `/overlay/org/${org}`, board: `/telemetry/board/org/${org}`, party: PARTY_BOARD, cams: camsOf(tag), people: '/starmap/people?scope=shared' }[what];
      const round = this.#round;
      const r = await this.#d.get(path);
      if (r?.status !== 200) return { status: r?.status ?? 0 };
      if (what === 'cams' && round === this.#round) this.#note(tag, r.body);
      if ((what === 'board' || what === 'party') && round === this.#round) this.#wear(what === 'party' ? '' : tag.toUpperCase(), r.body);
      const body = {
        orgs: () => cleanOrgs(r.body), 'cams-on': () => ({ enabled: r.body?.enabled === true }), org: () => cleanOrg(r.body, key), board: () => cleanBoard(r.body, key, false, this.#d.name),
        party: () => cleanBoard(r.body, key, true, this.#d.name), cams: () => cleanCams(r.body, key), people: () => cleanPeople(r.body, key),
      }[what]();
      return { status: 200, body };
    } catch {
      return { status: 502 }; // an answer we cannot read
    }
  }

  #wear(board: string, body: any): void {
    const people = Array.isArray(body?.players) ? body.players.slice(0, 200) : [];
    this.#gear.set(board, new Map(people.flatMap((p: any) => (typeof p?.userId === 'string' && p.gear ? [[this.#d.key.person(p.userId), cleanGear(p.gear)]] : []))));
  }

  #note(tag: string, body: any): void {
    for (const [k, v] of this.#cams) if (v.tag === tag) this.#cams.delete(k);
    for (const f of Array.isArray(body?.frames) ? body.frames.slice(0, 100) : []) if (typeof f?.userId === 'string') this.#cams.set(this.#d.key.person(f.userId), { tag, userId: f.userId });
  }
}
