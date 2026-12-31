/**
 * What a display may ask for, answered with what the server lets this player see (the same routes the Telemetry page
 * reads). The sign-in stays here. Several widgets on one screen ask the same things: the server is asked once.
 */
import { cleanBoard, cleanCams, cleanOrg, cleanOrgs, type KeyOf } from '../../../shared/display/clean';
import type { Ask } from '../../../shared/display/protocol';
import type { DisplayFigure } from './figure';
import { PARTY_BOARD } from '../telemetry/page-party-board';

export type Answer = { status: number; body?: unknown; bytes?: Uint8Array };
export type AnswerDeps = {
  isSignedIn: () => boolean;
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  getBytes: (path: string) => Promise<{ status: number; bytes: Uint8Array | null } | null>;
  key: KeyOf;
  /** The player's own figure; from this PC, so it needs no sign-in. */
  figure?: Pick<DisplayFigure, 'state' | 'file'>;
  now?: () => number;
};

/** How long an answer is good for everybody who asks. */
type Asked = Exclude<Ask, 'figure' | 'gear'>;
const KEEP_MS: Record<Asked, number> = { orgs: 60_000, 'cams-on': 60_000, org: 5000, board: 4500, party: 4500, cams: 10_000, cam: 10_000 };
const REFUSED_MS = 5000;
const BACKOFF_MS = 60_000;
export const STILL_MAX = 96 * 1024;
const KEPT = 64;

export class DisplayAnswers {
  #d: AnswerDeps;
  #now: () => number;
  #kept = new Map<string, { until: number; answer: Promise<Answer> }>();
  /** Whose still a key means, from the last lists of cams: only those can be asked for. */
  #cams = new Map<string, { tag: string; userId: string }>();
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
  }

  async ask(what: Ask, tag: string, who: string, file = ''): Promise<Answer> {
    if (what === 'figure' || what === 'gear') return this.#figure(what, file);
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

  async #figure(what: 'figure' | 'gear', file: string): Promise<Answer> {
    try {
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
        const r = await this.#d.getBytes(`/telemetry/bodycam/org/${encodeURIComponent(cam.tag)}/${encodeURIComponent(cam.userId)}/frame`);
        if (r?.status !== 200) return { status: r?.status ?? 0 };
        const b = r.bytes;
        return b && b.length <= STILL_MAX && b[0] === 0xff && b[1] === 0xd8 ? { status: 200, bytes: b } : { status: 415 };
      }
      if ((what === 'org' || what === 'board' || what === 'cams') && !tag) return { status: 400 };
      const path = { orgs: '/overlay/my-orgs', 'cams-on': '/telemetry/bodycam/status', org: `/overlay/org/${org}`, board: `/telemetry/board/org/${org}`, party: PARTY_BOARD, cams: `/telemetry/bodycam/org/${org}` }[what];
      const round = this.#round;
      const r = await this.#d.get(path);
      if (r?.status !== 200) return { status: r?.status ?? 0 };
      if (what === 'cams' && round === this.#round) this.#note(tag, r.body);
      const body = {
        orgs: () => cleanOrgs(r.body), 'cams-on': () => ({ enabled: r.body?.enabled === true }), org: () => cleanOrg(r.body, key), board: () => cleanBoard(r.body, key),
        party: () => cleanBoard(r.body, key, true), cams: () => cleanCams(r.body, key),
      }[what]();
      return { status: 200, body };
    } catch {
      return { status: 502 }; // an answer we cannot read
    }
  }

  #note(tag: string, body: any): void {
    for (const [k, v] of this.#cams) if (v.tag === tag) this.#cams.delete(k);
    for (const f of Array.isArray(body?.frames) ? body.frames.slice(0, 100) : []) if (typeof f?.userId === 'string') this.#cams.set(this.#d.key.person(f.userId), { tag, userId: f.userId });
  }
}
