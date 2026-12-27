/**
 * The server is told the newest body-cam settings until it has confirmed them, and while something that was switched
 * off is not confirmed, no picture leaves this PC. Electron-free core; wiring: bodycam-manager.ts.
 */

/** `ok`: everything asked for stands. `retryInMs` / 'disabled': what was taken away is applied, only adding was refused. */
export type SyncAck = { ok?: boolean; error?: string; retryInMs?: number } | undefined;

export const SYNC_RETRY_MS = [1000, 2000, 5000, 10_000];
/** After this long without a confirmation the pages say so. */
export const SYNC_SLOW_MS = 5000;

/**
 * The server's answer about "my party" to a choice the app sent by itself. Only `turned-off` (the player did that) may
 * remove the choice kept on this PC. `not-shared`: the server does not share with the party and cannot say why, so the
 * choice stays and the settings say so.
 */
export function partyAnswer(explicit: boolean, mine: boolean | undefined, ack: { party?: boolean; partyOff?: boolean }): 'stands' | 'turned-off' | 'not-shared' {
  if (explicit || !mine || ack.party !== false) return 'stands';
  return ack.partyOff === true ? 'turned-off' : 'not-shared';
}

type Shared = { enabled: boolean; orgs: string[]; allowLive: boolean; party?: boolean; partyLive?: boolean };

/** Does `after` take anything from anybody who had it `before`? */
export function takesAway(before: Shared, after: Shared): boolean {
  const reach = (s: Shared) => {
    if (!s.enabled) return [];
    const party = s.party === true;
    return [...s.orgs, ...(s.allowLive ? s.orgs.map((o) => `live ${o}`) : []), ...(party ? ['party'] : []), ...(party && s.partyLive ? ['live party'] : [])];
  };
  const now = new Set(reach(after));
  return reach(before).some((r) => !now.has(r));
}

export type SyncDeps = {
  isOnline: () => boolean;
  /** Sends the newest settings. `newest()` is false once something was changed after this send: ignore the answer then. */
  send: (newest: () => boolean) => Promise<SyncAck>;
  /** Kept across restarts: something was switched off and the server has not said so yet. */
  pending: { get: () => boolean; set: (v: boolean) => void };
  /** `slow()` changed. */
  onSlow: (slow: boolean) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

export class BodycamSync {
  #d: SyncDeps;
  #change = 0;
  #tries = 0;
  #retry: unknown = null;
  #slowTimer: unknown = null;
  #slow = false;

  constructor(deps: SyncDeps) {
    this.#d = deps;
    if (deps.pending.get()) this.#watch();
  }

  /** True: send no picture to anybody. */
  get held(): boolean {
    return this.#d.pending.get();
  }

  /** Switched off more than SYNC_SLOW_MS ago and still not confirmed. */
  get slow(): boolean {
    return this.#slow;
  }

  /** The settings changed. `removes`: somebody loses something (takesAway). Resolves after the first answer. */
  changed(removes: boolean): Promise<void> {
    this.#change++;
    if (removes) {
      this.#d.pending.set(true);
      this.#watch();
    }
    return this.sync();
  }

  /** Send now (a change, a reconnect, a retry). Offline: the reconnect calls this again. */
  async sync(): Promise<void> {
    this.#clear(this.#retry);
    this.#retry = null;
    if (!this.#d.isOnline()) return;
    const change = this.#change;
    const newest = () => change === this.#change;
    const ack = await this.#d.send(newest);
    if (!newest()) return;
    if (ack?.ok || typeof ack?.retryInMs === 'number' || ack?.error === 'disabled') this.#confirmed();
    if (ack?.ok) {
      this.#tries = 0;
      return;
    }
    // the server will not do it however often it is asked
    if (ack?.error === 'disabled' || ack?.error === 'user session required') return;
    const ms = ack?.retryInMs ?? SYNC_RETRY_MS[Math.min(this.#tries, SYNC_RETRY_MS.length - 1)];
    this.#tries++;
    this.#clear(this.#retry);
    this.#retry = this.#timer(() => void this.sync(), ms);
  }

  stop(): void {
    this.#clear(this.#retry);
    this.#clear(this.#slowTimer);
    this.#retry = this.#slowTimer = null;
  }

  #watch(): void {
    this.#tries = 0;
    if (this.#slow || this.#slowTimer != null) return;
    this.#slowTimer = this.#timer(() => {
      this.#slowTimer = null;
      this.#setSlow(true);
    }, SYNC_SLOW_MS);
  }

  #confirmed(): void {
    this.#clear(this.#slowTimer);
    this.#slowTimer = null;
    if (this.#d.pending.get()) this.#d.pending.set(false);
    this.#setSlow(false);
  }

  #setSlow(v: boolean): void {
    if (v === this.#slow) return;
    this.#slow = v;
    this.#d.onSlow(v);
  }

  #timer(fn: () => void, ms: number): unknown {
    return (this.#d.setTimer ?? setTimeout)(fn, ms);
  }

  #clear(t: unknown): void {
    if (t != null) (this.#d.clearTimer ?? clearTimeout)(t as any);
  }
}
