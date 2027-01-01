/**
 * The admin map list (everybody playing now) for a display that belongs to an admin. Read only.
 *
 * Three things have to be so, each looked up again: the server says that the signed-in account is an admin
 * (GET /starmap/options), the player has switched it on for that very display in Settings (link.ts), and the server lets
 * the list out, where it checks the role on every request and writes down who looked. This app decides nothing about who
 * is an admin: without a yes from the server the question does not exist. No Electron import.
 */
import { cleanEveryone, type KeyOf } from '../../../shared/display/clean';
import type { Answer } from './answers';

export type EveryoneDeps = {
  /** The signed-in account's id, null = nobody is signed in. */
  account: () => string | null;
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  key: KeyOf;
  /** `admin` is another than before. */
  changed?: () => void;
  now?: () => number;
};

export const OPTIONS_PATH = '/starmap/options';
export const EVERYONE_PATH = '/starmap/people?scope=admin&all=1';
/** How long the server's word on the role is good for. */
export const ROLE_MS = 60_000;
/** Several widgets on one screen ask the same: the server is asked once. */
export const LIST_MS = 3000;
const BACKOFF_MS = 30_000;
/** 400 is what the server says to anybody else who asks for the admin list. */
const REFUSED = [400, 401, 403];

export class DisplayEveryone {
  #d: EveryoneDeps;
  #admin = false;
  /** Whose role that is. */
  #who: string | null = null;
  #askAt = 0;
  /** Another number = another account: what was asked before is thrown away. */
  #round = 0;
  #list: { until: number; answer: Promise<Answer> } | null = null;

  constructor(d: EveryoneDeps) {
    this.#d = d;
  }
  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  get admin(): boolean {
    return this.#admin && this.#who !== null && this.#who === this.account;
  }
  get account(): string | null {
    return this.#d.account();
  }
  #set(admin: boolean): void {
    if (!admin) this.#list = null;
    this.#who = admin ? this.account : null;
    if (admin === this.#admin) return;
    this.#admin = admin;
    this.#d.changed?.();
  }

  /** Another account, or signed out. */
  forget(): void {
    this.#round++;
    this.#askAt = 0;
    this.#set(false);
  }

  /** Asks the server for the role when its last word is old. */
  async look(): Promise<void> {
    if (!this.account) return this.#set(false);
    if (this.#now() < this.#askAt) return;
    this.#askAt = this.#now() + ROLE_MS;
    const round = this.#round;
    const r = await this.#d.get(OPTIONS_PATH).catch(() => null);
    if (round !== this.#round) return;
    if (r?.status === 200) this.#set(r.body?.admin === true);
    else if (r && REFUSED.includes(r.status)) this.#set(false);
  }

  async read(): Promise<Answer> {
    if (!this.account) return { status: 401 };
    void this.look();
    if (!this.admin) return { status: 403 };
    const round = this.#round;
    if (!this.#list || this.#list.until <= this.#now()) this.#list = { until: this.#now() + LIST_MS, answer: this.#ask() };
    const held = this.#list;
    const answer = await held.answer;
    if (round !== this.#round) return { status: 401 };
    if (REFUSED.includes(answer.status)) {
      this.#set(false);
      return { status: 403 };
    }
    if (answer.status !== 200) held.until = this.#now() + BACKOFF_MS;
    return this.admin ? answer : { status: 403 };
  }

  async #ask(): Promise<Answer> {
    try {
      const r = await this.#d.get(EVERYONE_PATH);
      return r?.status === 200 ? { status: 200, body: cleanEveryone(r.body, this.#d.key) } : { status: r?.status ?? 0 };
    } catch {
      return { status: 502 };
    }
  }
}
