/**
 * What happened while VOIDLOG was closed or offline: asked from the server after every sign-in on the connection, and
 * put into the feed silently, each event at its own time. The app remembers per account up to when it has everything.
 */
export interface CatchUpDeps {
  userId(): string | null;
  /** The server's answer, or undefined (offline, or a server that does not know the question). */
  ask(since: string | undefined): Promise<{ ok?: boolean; now?: string; events?: unknown[] } | undefined>;
  caughtUp(userId: string): string | undefined;
  setCaughtUp(userId: string, at: string): void;
  /** Put one event into the history without a sound, a notification or a message to the feed. */
  take(event: unknown): Promise<void>;
  /** Hold the feed's single updates back while many come in. */
  hold(on: boolean): void;
  /** The feed shows its newest rows again. */
  reload(): void;
  wait?(ms: number): Promise<void>;
}

/** Asked again from a little earlier: an event can be saved just after the last one was sent. Doubles fold by id. */
const OVERLAP_MS = 2 * 60_000;
const NOTE_EVERY_MS = 60_000;

export class FeedCatchUp {
  #d: CatchUpDeps;
  #run = 0;
  /** The account whose feed has no gap on this connection. */
  #complete: string | null = null;
  #noted = 0;

  constructor(deps: CatchUpDeps) {
    this.#d = deps;
  }

  /** The connection is up and signed in. */
  async connected(): Promise<number> {
    const run = ++this.#run;
    this.#complete = null;
    const user = this.#d.userId();
    if (!user) return 0;
    const wait = this.#d.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const last = Date.parse(this.#d.caughtUp(user) ?? '');
    const since = Number.isNaN(last) ? undefined : new Date(last - OVERLAP_MS).toISOString();
    for (const pause of [0, 15_000, 60_000]) {
      if (pause) await wait(pause);
      if (run !== this.#run || this.#d.userId() !== user) return 0;
      const answer = await this.#d.ask(since);
      if (run !== this.#run || this.#d.userId() !== user) return 0;
      if (!answer?.ok || !Array.isArray(answer.events) || !answer.now) continue;
      if (answer.events.length) {
        this.#d.hold(true);
        try {
          for (const event of answer.events) {
            if (run !== this.#run || this.#d.userId() !== user) return 0;
            await this.#d.take(event).catch(() => undefined); // one bad event must not cost the others
          }
        } finally {
          this.#d.hold(false);
          this.#d.reload();
        }
      }
      this.#d.setCaughtUp(user, answer.now);
      this.#complete = user;
      this.#noted = Date.now();
      return answer.events.length;
    }
    return 0;
  }

  disconnected(): void {
    this.#run++;
    this.#complete = null;
  }

  /** A live event arrived: without a gap before it, the feed has everything up to now. */
  live(now = Date.now()): void {
    const user = this.#d.userId();
    if (!user || this.#complete !== user || now - this.#noted < NOTE_EVERY_MS) return;
    this.#noted = now;
    this.#d.setCaughtUp(user, new Date(now).toISOString());
  }
}
